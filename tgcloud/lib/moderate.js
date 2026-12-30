import { api, cache } from 'sdk';
import { formatUser, nowSec, CHANNEL_ID, CHANNEL_USERNAME } from './config.js';
import {
  getChatSettings,
  getMember,
  upsertMember,
  recordSafeMessage,
  logModAction,
  safeDeleteMessage,
  sendPrivateInChat,
} from './settings.js';
import { isExemptFromModeration } from './permissions.js';
import { checkFlood, inspectMessage, checkExternalBanlists } from './antispam.js';
import { inspectUserProfile } from './profileCheck.js';
import { classifyWithAI } from './aiSpam.js';
import { notifyOwner } from './notify.js';
import { detectLang, getT } from './i18n.js';
import { checkAndRunTriggers } from './triggers.js';

const SUBSCRIBED_STATUSES = new Set(['member', 'administrator', 'creator', 'restricted']);

async function maybeSendSubNudge(chatId, user, settings, t) {
  if (!settings?.subNudgeEnabled || !CHANNEL_ID || !CHANNEL_USERNAME || !user?.id || user.is_bot) return;

  // Check cached subscription state first (6h TTL)
  const subKey = `sub:${CHANNEL_ID}:${user.id}`;
  let subState = await cache.get(subKey);

  if (subState === null) {
    try {
      const m = await api.getChatMember({ chat_id: CHANNEL_ID, user_id: user.id });
      subState = SUBSCRIBED_STATUSES.has(m?.status) ? 1 : 0;
      await cache.set(subKey, subState, { ttl: subState === 1 ? 21600 : 1800 });
    } catch (e) {
      // Bot might not be an admin in the channel yet — cache skip for 10 min & stay silent
      await cache.set(subKey, -1, { ttl: 600 });
      console.warn('channel getChatMember failed (add bot to channel to enable sub nudge)', e?.description || e?.message);
      return;
    }
  }

  if (subState !== 0) return;

  // Nudge softly at most once every 24 hours per user (never deletes their message!)
  const nudgeKey = `subnudge:${chatId}:${user.id}`;
  const shouldNudge = await cache.add(nudgeKey, 1, { ttl: 86400 });
  if (!shouldNudge) return;

  await sendPrivateInChat(
    chatId,
    user.id,
    t.subNudge(formatUser(user), CHANNEL_USERNAME),
    -1, // ephemeral-only: never clutter public chat if ephemeral fails
    {
      reply_markup: {
        inline_keyboard: [[
          { text: t.subNudgeBtn(CHANNEL_USERNAME), url: `https://t.me/${CHANNEL_USERNAME}` },
        ]],
      },
    }
  );
}

export async function moderateMessage(msg, { isEdit = false } = {}) {
  if (!msg || !msg.chat) return;
  const chatId = msg.chat.id;
  const settings = await getChatSettings(chatId);

  if (await isExemptFromModeration(msg)) {
    if (!isEdit) await checkAndRunTriggers(msg, settings);
    return;
  }

  const userId = msg.from?.id || 0;
  const rawText = msg.text || msg.caption || '';
  const lang = detectLang(msg.from, rawText, settings.autoLangEnabled);
  const t = getT(lang);

  const member = userId ? await getMember(chatId, userId) : { trusted: false };

  // 0. Anti-Raid mode: silently remove untrusted messages & tell only that user
  if (settings.raidModeUntil > nowSec() && !member.trusted) {
    await safeDeleteMessage(chatId, msg.message_id);
    await logModAction(chatId, userId, 'delete', 'anti-raid mode');
    await sendPrivateInChat(chatId, userId, t.raidBlocked(formatUser(msg.from)), 12);
    return;
  }

  // 1. Antiflood (only on new messages, not edits)
  if (!isEdit && settings.antifloodEnabled && userId) {
    const flooded = await checkFlood(chatId, userId);
    if (flooded) {
      await safeDeleteMessage(chatId, msg.message_id);
      try {
        await api.restrictChatMember({
          chat_id: chatId,
          user_id: userId,
          until_date: nowSec() + 600,
          permissions: {
            can_send_messages: false,
            can_send_audios: false,
            can_send_documents: false,
            can_send_photos: false,
            can_send_videos: false,
            can_send_video_notes: false,
            can_send_voice_notes: false,
            can_send_polls: false,
            can_send_other_messages: false,
            can_add_web_page_previews: false,
          },
        });
      } catch (_) {}
      await logModAction(chatId, userId, 'mute', 'antiflood (10m)');
      await sendPrivateInChat(chatId, userId, t.floodMuted(formatUser(msg.from)), 20);
      await notifyOwner(chatId, {
        title: '🌊 <b>Muted for flooding (10m)</b>',
        user: msg.from,
        reason: 'antiflood (>5 msgs / 10s)',
        snippet: rawText,
        mode: 'deleted',
      });
      return;
    }
  }

  // 2. CAS / LoLs external banlists for untrusted first-timers
  if (!isEdit && settings.casEnabled && userId && !member.trusted && (member.safeCount || 0) === 0) {
    const ext = await checkExternalBanlists(userId);
    if (ext.banned) {
      if (ext.source === 'CAS') {
        await safeDeleteMessage(chatId, msg.message_id);
        try {
          await api.banChatMember({ chat_id: chatId, user_id: userId });
        } catch (_) {}
        await logModAction(chatId, userId, 'cas_ban', `Listed in ${ext.source} banlist`);
        await notifyOwner(chatId, {
          title: `🛡️ <b>Auto-ban via ${ext.source}</b>`,
          user: msg.from,
          reason: `Listed in ${ext.source} spam database`,
          snippet: rawText,
          mode: 'banned',
        });
        return;
      }
      // LoLs has frequent false positives -> alert owner once for review instead of instant ban
      const shouldAlert = await cache.add(`lols_alert:${chatId}:${userId}`, 1, { ttl: 86400 });
      if (shouldAlert) {
        await notifyOwner(chatId, {
          title: `⚠️ <b>Flagged in ${ext.source} (no auto-ban)</b>`,
          user: msg.from,
          reason: `Listed in ${ext.source} — review manually`,
          snippet: rawText,
          mode: 'review',
        });
      }
    }
  }

  // 3. Newcomer bio & personal channel check
  if (!isEdit && settings.profileCheckEnabled && userId && !member.trusted) {
    const prof = await inspectUserProfile(userId, settings);
    if (prof.suspicious) {
      if (prof.severity === 'high') {
        await safeDeleteMessage(chatId, msg.message_id);
        try {
          await api.banChatMember({ chat_id: chatId, user_id: userId });
        } catch (_) {}
        await logModAction(chatId, userId, 'ban_spam', prof.reason);
        await notifyOwner(chatId, {
          title: '🕵️ <b>Auto-ban for spam profile / bio</b>',
          user: msg.from,
          reason: prof.reason,
          snippet: `Profile: ${prof.details}${rawText ? ` | Message: ${rawText}` : ''}`,
          mode: 'banned',
        });
        return;
      }
      const shouldAlert = await cache.add(`prof_alert:${chatId}:${userId}`, 1, { ttl: 86400 });
      if (shouldAlert) {
        await notifyOwner(chatId, {
          title: '🕵️ <b>Suspicious newcomer profile</b>',
          user: msg.from,
          reason: prof.reason,
          snippet: `Profile: ${prof.details}${rawText ? ` | Message: ${rawText}` : ''}`,
          mode: 'review',
        });
      }
    }
  }

  // 4. Content inspection (channels, stop-words, forwards, media quarantine, links, spam patterns)
  const verdict = inspectMessage(msg, settings, member);

  if (verdict.violation) {
    await safeDeleteMessage(chatId, msg.message_id);

    if (verdict.action === 'ban_channel' && msg.sender_chat?.id) {
      try {
        await api.banChatSenderChat({
          chat_id: chatId,
          sender_chat_id: msg.sender_chat.id,
        });
      } catch (e) {
        console.warn('banChatSenderChat failed', e?.message);
      }
      await logModAction(chatId, msg.sender_chat.id, 'ban', verdict.reason);
      await notifyOwner(chatId, {
        title: '📢 <b>Banned foreign channel</b>',
        userId: msg.sender_chat.id,
        reason: `${verdict.reason} (${msg.sender_chat.title || msg.sender_chat.username || msg.sender_chat.id})`,
        snippet: rawText,
        mode: 'deleted',
      });
      return;
    }

    if (verdict.action === 'ban_spam' && userId) {
      try {
        await api.banChatMember({ chat_id: chatId, user_id: userId });
      } catch (_) {}
      await logModAction(chatId, userId, 'ban_spam', verdict.reason);
      await notifyOwner(chatId, {
        title: '🚫 <b>Auto-ban for spam</b>',
        user: msg.from,
        reason: verdict.reason,
        snippet: rawText,
        mode: 'banned',
      });
      return;
    }

    if (verdict.action === 'delete_warn' && userId) {
      const nextWarns = (member.warns || 0) + 1;
      await upsertMember(chatId, userId, { warns: nextWarns });
      await logModAction(chatId, userId, 'delete_warn', verdict.reason);

      const localReason = verdict.reasonKey === 'stopWord'
        ? t.reasons.stopWord(verdict.stopWord)
        : verdict.reason;

      if (nextWarns >= settings.maxWarns) {
        try {
          await api.banChatMember({ chat_id: chatId, user_id: userId });
        } catch (_) {}
        await upsertMember(chatId, userId, { warns: 0, trusted: false });
        await logModAction(chatId, userId, 'ban', `warn limit (${verdict.reason})`);
        await notifyOwner(chatId, {
          title: '🔨 <b>Banned (warn limit reached)</b>',
          user: msg.from,
          reason: `${verdict.reason} (${nextWarns}/${settings.maxWarns})`,
          snippet: rawText,
          mode: 'banned',
        });
      } else {
        await sendPrivateInChat(
          chatId,
          userId,
          t.warnDeleted(formatUser(msg.from), localReason, nextWarns, settings.maxWarns),
          20
        );
        await notifyOwner(chatId, {
          title: `⚠️ <b>Deleted + warn (${nextWarns}/${settings.maxWarns})</b>`,
          user: msg.from,
          reason: verdict.reason,
          snippet: rawText,
          mode: 'deleted',
        });
      }
      return;
    }

    // delete_hint (links / forwards / media quarantine for newcomers) -> ephemeral private-to-user notice!
    const localReason = t.reasons[verdict.reasonKey] || verdict.reason;
    await logModAction(chatId, userId, 'delete_hint', verdict.reason);
    await sendPrivateInChat(
      chatId,
      userId,
      t.newbieHint(formatUser(msg.from), localReason, settings.trustMessages),
      18
    );
    await notifyOwner(chatId, {
      title: '🧹 <b>Removed newcomer message</b>',
      user: msg.from,
      reason: verdict.reason,
      snippet: rawText || '[media/forward]',
      mode: 'deleted',
    });
    return;
  }

  // 5. Optional AI spam classification for untrusted newcomers (with author display name context)
  const displayName = [msg.from?.first_name, msg.from?.last_name].filter(Boolean).join(' ').trim();
  if (
    settings.aiSpamEnabled &&
    userId &&
    !member.trusted &&
    (rawText.trim().length >= 12 || displayName.length >= 12)
  ) {
    const ai = await classifyWithAI(chatId, rawText, settings, { userName: displayName });
    if (ai.spam) {
      await safeDeleteMessage(chatId, msg.message_id);
      try {
        await api.banChatMember({ chat_id: chatId, user_id: userId });
      } catch (_) {}
      const reasonStr = `AI filter (${Math.round(ai.confidence * 100)}%): ${ai.reason}`;
      await logModAction(chatId, userId, 'ban_spam', reasonStr);
      await notifyOwner(chatId, {
        title: '🤖 <b>Auto-ban by AI filter</b>',
        user: msg.from,
        reason: reasonStr,
        snippet: rawText || `[name: ${displayName}]`,
        mode: 'banned',
      });
      return;
    }
  }

  // 6. Clean new message with meaningful text -> advance author trust
  const meaningfulText = rawText.trim();
  if (!isEdit && userId && !member.trusted && meaningfulText.length >= 4) {
    await recordSafeMessage(chatId, userId, settings.trustMessages);
  }

  // 7. Soft non-blocking ephemeral subscription nudge (once / 24h if not subscribed)
  if (!isEdit && userId) {
    await maybeSendSubNudge(chatId, msg.from, settings, t);
  }

  // 8. FAQ / Auto-responder triggers
  if (!isEdit) {
    await checkAndRunTriggers(msg, settings);
  }
}
