import { db, api, cache, tasks } from 'sdk';
import { eq, and } from 'sdk/db';
import { captchas } from '../schema.js';
import { nowSec, formatUser, escapeHtml, CHANNEL_USERNAME } from './config.js';
import {
  getChatSettings,
  getMember,
  getDefaultChatPermissions,
  logModAction,
  safeDeleteMessage,
  sendTempMessage,
  sendPrivateInChat,
  upsertMember,
} from './settings.js';
import { checkExternalBanlists } from './antispam.js';
import { notifyOwner } from './notify.js';
import { detectLang, getT } from './i18n.js';

async function sendWelcomeNotice(chatId, user, settings) {
  const custom = String(settings?.welcomeText || '').trim();
  if (custom.toLowerCase() === 'off') return;

  const lang = detectLang(user, '', settings?.autoLangEnabled);
  const t = getT(lang);
  const msgText = custom
    ? custom.replace(/\{user\}/gi, formatUser(user))
    : t.welcomeDefault(formatUser(user));

  const extra = CHANNEL_USERNAME
    ? {
        reply_markup: {
          inline_keyboard: [[
            { text: t.subNudgeBtn(CHANNEL_USERNAME), url: `https://t.me/${CHANNEL_USERNAME}` },
          ]],
        },
      }
    : {};

  await sendPrivateInChat(chatId, user.id, msgText, 45, extra);
}

const EMOJI_POOL = [
  { emoji: '🍎', ru: 'яблоко', en: 'apple' },
  { emoji: '🚀', ru: 'ракету', en: 'rocket' },
  { emoji: '🐱', ru: 'кота', en: 'cat' },
  { emoji: '⚡', ru: 'молнию', en: 'lightning' },
  { emoji: '🍀', ru: 'клевер', en: 'clover' },
  { emoji: '🔥', ru: 'огонь', en: 'fire' },
  { emoji: '💎', ru: 'алмаз', en: 'gem' },
  { emoji: '🎸', ru: 'гитару', en: 'guitar' },
  { emoji: '🌻', ru: 'подсолнух', en: 'sunflower' },
  { emoji: '🐳', ru: 'кита', en: 'whale' },
  { emoji: '🍕', ru: 'пиццу', en: 'pizza' },
  { emoji: '🎯', ru: 'мишень', en: 'target' },
];

function pickChallenge() {
  const pool = [...EMOJI_POOL];
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  const options = pool.slice(0, 6);
  const answerIdx = Math.floor(Math.random() * options.length);
  return { options, answerIdx, target: options[answerIdx] };
}

function makeToken() {
  return Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
}

function buildCaptchaKeyboard(token, options) {
  const row1 = options.slice(0, 3).map((opt, idx) => ({
    text: opt.emoji,
    callback_data: `cap:${token}:${idx}`,
  }));
  const row2 = options.slice(3, 6).map((opt, idx) => ({
    text: opt.emoji,
    callback_data: `cap:${token}:${idx + 3}`,
  }));
  return { inline_keyboard: [row1, row2] };
}

export async function handleNewMember(chatId, user, addedByAdmin = false) {
  if (!user || user.is_bot) return;

  const dedupKey = `join:${chatId}:${user.id}`;
  const acquired = await cache.add(dedupKey, 1, { ttl: 30 });
  if (!acquired) return;

  const settings = await getChatSettings(chatId);

  if (addedByAdmin) {
    await upsertMember(chatId, user.id, { trusted: true, safeCount: settings.trustMessages });
    return;
  }

  // Skip CAPTCHA for already-trusted returning members (still greet privately)
  const existingMember = await getMember(chatId, user.id);
  if (existingMember?.trusted) {
    await sendWelcomeNotice(chatId, user, settings);
    return;
  }

  // 0. Anti-raid active: kick fresh joins immediately (60s soft ban)
  if (settings.raidModeUntil > nowSec()) {
    try {
      await api.banChatMember({ chat_id: chatId, user_id: user.id, until_date: nowSec() + 120 });
    } catch (_) {}
    await logModAction(chatId, user.id, 'kick', 'anti-raid: joins locked');
    return;
  }

  // 1. Check CAS external spammer database (LoLs is review-only to avoid false positives)
  if (settings.casEnabled) {
    const check = await checkExternalBanlists(user.id);
    if (check.banned && check.source === 'CAS') {
      try {
        await api.banChatMember({ chat_id: chatId, user_id: user.id });
      } catch (e) {
        console.warn('banChatMember CAS failed', e?.message);
      }
      await logModAction(chatId, user.id, 'cas_ban', `Listed in ${check.source} banlist`);
      await notifyOwner(chatId, {
        title: `🛡️ <b>Auto-ban on join (${check.source})</b>`,
        user,
        reason: `Listed in ${check.source} spam database`,
        mode: 'banned',
      });
      return;
    }
  }

  if (!settings.captchaEnabled) {
    await sendWelcomeNotice(chatId, user, settings);
    return;
  }

  // 2. Restrict member (read-only until captcha solved)
  try {
    await api.restrictChatMember({
      chat_id: chatId,
      user_id: user.id,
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
  } catch (e) {
    console.warn('restrictChatMember failed', e?.message);
    return;
  }

  const prev = await db
    .select()
    .from(captchas)
    .where(and(eq(captchas.chatId, chatId), eq(captchas.userId, user.id)))
    .all();
  for (const row of prev) {
    if (row.messageId) await safeDeleteMessage(row.dmChatId || row.chatId, row.messageId);
  }
  await db
    .delete(captchas)
    .where(and(eq(captchas.chatId, chatId), eq(captchas.userId, user.id)))
    .run();

  const { options, answerIdx, target } = pickChallenge();
  const token = makeToken();
  const timeout = Math.max(30, Math.min(600, settings.captchaTimeoutSec || 120));
  const lang = detectLang(user, '', settings.autoLangEnabled);
  const t = getT(lang);
  const targetName = lang === 'en' ? target.en : target.ru;

  const text = t.captchaWelcome(formatUser(user), targetName, target.emoji, timeout);
  const kb = buildCaptchaKeyboard(token, options);

  // Send CAPTCHA in quiet ephemeral mode (visible ONLY to the newcomer), fallback to normal message
  let sent = null;
  try {
    sent = await api.sendMessage({
      chat_id: chatId,
      text,
      parse_mode: 'HTML',
      ephemeral_message_parameters: { receiver_user_id: user.id },
      reply_markup: kb,
    });
  } catch (e) {
    console.warn('ephemeral captcha failed, falling back to normal message', e?.description || e?.message);
  }

  if (!sent) {
    try {
      sent = await api.sendMessage({
        chat_id: chatId,
        text,
        parse_mode: 'HTML',
        reply_markup: kb,
      });
    } catch (e) {
      console.warn('sendMessage captcha failed', e?.message);
      return;
    }
  }

  await db
    .insert(captchas)
    .values({
      chatId,
      userId: user.id,
      kind: 'member',
      messageId: sent.message_id,
      dmChatId: 0,
      answer: String(answerIdx),
      attempts: 0,
      token,
      expiresAt: nowSec() + timeout,
    })
    .run();

  try {
    await tasks.enqueue(
      'captchaTimeout',
      { chatId, userId: user.id, token },
      { delay: timeout }
    );
  } catch (e) {
    console.warn('enqueue captchaTimeout failed', e?.message);
  }
}

export async function handleJoinRequest(req) {
  const chatId = req.chat?.id;
  const user = req.from;
  const userChatId = req.user_chat_id || user?.id;
  if (!chatId || !user || user.is_bot) return;

  const settings = await getChatSettings(chatId);

  if (settings.raidModeUntil > nowSec()) {
    try {
      await api.declineChatJoinRequest({ chat_id: chatId, user_id: user.id });
    } catch (_) {}
    await logModAction(chatId, user.id, 'kick', 'anti-raid: join request declined');
    return;
  }

  if (settings.casEnabled) {
    const check = await checkExternalBanlists(user.id);
    if (check.banned && check.source === 'CAS') {
      try {
        await api.declineChatJoinRequest({ chat_id: chatId, user_id: user.id });
      } catch (_) {}
      try {
        await api.banChatMember({ chat_id: chatId, user_id: user.id });
      } catch (_) {}
      await logModAction(chatId, user.id, 'cas_ban', `Join request declined (${check.source})`);
      await notifyOwner(chatId, {
        title: `🛡️ <b>Join request declined + banned (${check.source})</b>`,
        user,
        reason: `Listed in ${check.source} spam database`,
        mode: 'banned',
      });
      return;
    }
  }

  if (!settings.captchaEnabled) {
    try {
      await api.approveChatJoinRequest({ chat_id: chatId, user_id: user.id });
    } catch (_) {}
    return;
  }

  const { options, answerIdx, target } = pickChallenge();
  const token = makeToken();
  const timeout = Math.max(60, Math.min(600, settings.captchaTimeoutSec || 120));
  const chatTitle = escapeHtml(req.chat?.title || 'chat');
  const lang = detectLang(user, '', settings.autoLangEnabled);
  const t = getT(lang);
  const targetName = lang === 'en' ? target.en : target.ru;

  let sent;
  try {
    sent = await api.sendMessage({
      chat_id: userChatId,
      text: t.captchaJoinReq(chatTitle, targetName, target.emoji),
      parse_mode: 'HTML',
      reply_markup: buildCaptchaKeyboard(token, options),
    });
  } catch (e) {
    console.warn('DM captcha for join_request failed', e?.message);
    return;
  }

  await db
    .delete(captchas)
    .where(and(eq(captchas.chatId, chatId), eq(captchas.userId, user.id)))
    .run();

  await db
    .insert(captchas)
    .values({
      chatId,
      userId: user.id,
      kind: 'join_request',
      messageId: sent.message_id,
      dmChatId: userChatId,
      answer: String(answerIdx),
      attempts: 0,
      token,
      expiresAt: nowSec() + timeout,
    })
    .run();

  try {
    await tasks.enqueue(
      'captchaTimeout',
      { chatId, userId: user.id, token },
      { delay: timeout }
    );
  } catch (e) {
    console.warn('enqueue join_request captchaTimeout failed', e?.message);
  }
}

export async function handleCaptchaCallback(cb, token, chosenIdx) {
  const row = await db.select().from(captchas).where(eq(captchas.token, token)).get();
  const settings = row ? await getChatSettings(row.chatId) : { autoLangEnabled: true };
  const lang = detectLang(cb.from, '', settings.autoLangEnabled);
  const t = getT(lang);

  if (!row) {
    await api.answerCallbackQuery({
      callback_query_id: cb.id,
      text: t.captchaExpiredBtn,
      show_alert: false,
    });
    return;
  }

  if (cb.from.id !== row.userId) {
    await api.answerCallbackQuery({
      callback_query_id: cb.id,
      text: t.captchaNotForYou,
      show_alert: true,
    });
    return;
  }

  if (String(chosenIdx) === String(row.answer)) {
    await db.delete(captchas).where(eq(captchas.id, row.id)).run();
    await logModAction(row.chatId, row.userId, 'captcha_pass', row.kind);

    if (row.kind === 'join_request') {
      try {
        await api.approveChatJoinRequest({ chat_id: row.chatId, user_id: row.userId });
      } catch (e) {
        console.warn('approveChatJoinRequest failed', e?.message);
      }
      await api.answerCallbackQuery({
        callback_query_id: cb.id,
        text: t.captchaPassedDm,
      });
      try {
        await api.editMessageText({
          chat_id: row.dmChatId,
          message_id: row.messageId,
          text: t.captchaPassedDmEdit,
        });
      } catch (_) {}
      return;
    }

    const perms = await getDefaultChatPermissions(row.chatId);
    try {
      await api.restrictChatMember({
        chat_id: row.chatId,
        user_id: row.userId,
        permissions: perms,
      });
    } catch (e) {
      console.warn('unrestrict failed', e?.message);
    }

    await api.answerCallbackQuery({
      callback_query_id: cb.id,
      text: t.captchaPassedGroup,
    });
    await safeDeleteMessage(row.chatId, row.messageId);
    await sendWelcomeNotice(row.chatId, cb.from, settings);
    return;
  }

  const nextAttempts = (row.attempts || 0) + 1;
  if (nextAttempts < 2) {
    await db.update(captchas).set({ attempts: nextAttempts }).where(eq(captchas.id, row.id)).run();
    await api.answerCallbackQuery({
      callback_query_id: cb.id,
      text: t.captchaRetry,
      show_alert: true,
    });
    return;
  }

  await db.delete(captchas).where(eq(captchas.id, row.id)).run();
  await logModAction(row.chatId, row.userId, 'captcha_fail', 'wrong answer x2');

  await api.answerCallbackQuery({
    callback_query_id: cb.id,
    text: t.captchaFailed,
    show_alert: true,
  });

  if (row.kind === 'join_request') {
    try {
      await api.declineChatJoinRequest({ chat_id: row.chatId, user_id: row.userId });
    } catch (_) {}
    try {
      await api.editMessageText({
        chat_id: row.dmChatId,
        message_id: row.messageId,
        text: t.captchaFailedDmEdit,
      });
    } catch (_) {}
    return;
  }

  await safeDeleteMessage(row.chatId, row.messageId);
  try {
    await api.banChatMember({
      chat_id: row.chatId,
      user_id: row.userId,
      until_date: nowSec() + 60,
    });
  } catch (e) {
    console.warn('kick on captcha fail error', e?.message);
  }
}
