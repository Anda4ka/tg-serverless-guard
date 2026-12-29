import { db, api, cache, tasks } from 'sdk';
import { eq, and, gte, desc, sql } from 'sdk/db';
import { chatSettings, members, modLogs } from '../schema.js';
import { DEFAULT_SETTINGS, nowSec } from './config.js';

export async function getChatSettings(chatId) {
  let row = await db.select().from(chatSettings).where(eq(chatSettings.chatId, chatId)).get();
  if (!row) {
    await db
      .insert(chatSettings)
      .values({ chatId, ...DEFAULT_SETTINGS, updatedAt: nowSec() })
      .onConflictDoNothing({ target: chatSettings.chatId })
      .run();
    row = await db.select().from(chatSettings).where(eq(chatSettings.chatId, chatId)).get();
  }
  return {
    ...DEFAULT_SETTINGS,
    ...(row || {}),
    stopWords: Array.isArray(row?.stopWords) ? row.stopWords : DEFAULT_SETTINGS.stopWords,
    allowedDomainsExtra: Array.isArray(row?.allowedDomainsExtra) ? row.allowedDomainsExtra : [],
    blockedDomainsExtra: Array.isArray(row?.blockedDomainsExtra) ? row.blockedDomainsExtra : [],
    raidModeUntil: Number(row?.raidModeUntil || 0),
    rulesText: row?.rulesText || DEFAULT_SETTINGS.rulesText,
  };
}

export async function updateChatSettings(chatId, patch) {
  await getChatSettings(chatId);
  await db
    .update(chatSettings)
    .set({ ...patch, updatedAt: nowSec() })
    .where(eq(chatSettings.chatId, chatId))
    .run();
  return getChatSettings(chatId);
}

export async function getMember(chatId, userId) {
  const row = await db
    .select()
    .from(members)
    .where(and(eq(members.chatId, chatId), eq(members.userId, userId)))
    .get();
  if (!row) {
    return { chatId, userId, safeCount: 0, trusted: false, warns: 0 };
  }
  return row;
}

export async function upsertMember(chatId, userId, patch) {
  const existing = await db
    .select()
    .from(members)
    .where(and(eq(members.chatId, chatId), eq(members.userId, userId)))
    .get();
  if (!existing) {
    await db
      .insert(members)
      .values({
        chatId,
        userId,
        safeCount: patch.safeCount ?? 0,
        trusted: patch.trusted ?? false,
        warns: patch.warns ?? 0,
        updatedAt: nowSec(),
      })
      .onConflictDoUpdate({
        target: [members.chatId, members.userId],
        set: { ...patch, updatedAt: nowSec() },
      })
      .run();
  } else {
    await db
      .update(members)
      .set({ ...patch, updatedAt: nowSec() })
      .where(and(eq(members.chatId, chatId), eq(members.userId, userId)))
      .run();
  }
  return getMember(chatId, userId);
}

export async function recordSafeMessage(chatId, userId, trustThreshold) {
  const m = await getMember(chatId, userId);
  if (m.trusted) return m;
  const nextCount = (m.safeCount || 0) + 1;
  const trusted = nextCount >= Math.max(1, trustThreshold || 3);
  return upsertMember(chatId, userId, { safeCount: nextCount, trusted });
}

export async function logModAction(chatId, userId, action, reason = '', actorId = 0) {
  try {
    await db
      .insert(modLogs)
      .values({
        chatId,
        userId: userId || 0,
        action,
        reason: String(reason || '').slice(0, 200),
        actorId: actorId || 0,
        createdAt: nowSec(),
      })
      .run();
  } catch (e) {
    console.warn('logModAction failed', e?.message);
  }
}

export async function getStats7d(chatId) {
  const since = nowSec() - 7 * 86400;
  const rows = await db
    .select({ action: modLogs.action, n: sql`count(*)` })
    .from(modLogs)
    .where(and(eq(modLogs.chatId, chatId), gte(modLogs.createdAt, since)))
    .groupBy(modLogs.action)
    .all();
  const map = {};
  for (const r of rows) {
    map[r.action] = Number(r.n || 0);
  }
  return map;
}

export async function getRecentLogs(chatId, limit = 40) {
  return db
    .select()
    .from(modLogs)
    .where(eq(modLogs.chatId, chatId))
    .orderBy(desc(modLogs.id))
    .limit(Math.max(1, Math.min(100, limit)))
    .all();
}

export async function safeDeleteMessage(chatId, messageId) {
  if (!chatId || !messageId) return false;
  try {
    await api.deleteMessage({ chat_id: chatId, message_id: messageId });
    return true;
  } catch (_) {
    return false;
  }
}

export async function scheduleDeleteMessage(chatId, messageId, delaySec = 20) {
  if (!chatId || !messageId) return;
  try {
    await tasks.enqueue('deleteMessage', { chatId, messageId }, { delay: Math.max(1, delaySec) });
  } catch (e) {
    console.warn('scheduleDeleteMessage failed', e?.message);
  }
}

export async function sendTempMessage(chatId, text, delaySec = 20, extra = {}) {
  try {
    const sent = await api.sendMessage({
      chat_id: chatId,
      text,
      parse_mode: 'HTML',
      disable_web_page_preview: true,
      ...extra,
    });
    if (sent?.message_id && delaySec > 0) {
      await scheduleDeleteMessage(chatId, sent.message_id, delaySec);
    }
    return sent;
  } catch (e) {
    console.warn('sendTempMessage failed', e?.message);
    return null;
  }
}

export async function sendPrivateInChat(chatId, userId, text, fallbackDelaySec = 18, extra = {}) {
  if (chatId && userId) {
    try {
      const sent = await api.sendMessage({
        chat_id: chatId,
        text,
        parse_mode: 'HTML',
        disable_web_page_preview: true,
        ephemeral_message_parameters: { receiver_user_id: userId },
        ...extra,
      });
      if (sent) return sent;
    } catch (e) {
      console.warn('ephemeral sendMessage failed', e?.description || e?.message);
    }
  }
  if (fallbackDelaySec < 0) return null;
  return sendTempMessage(chatId, text, fallbackDelaySec, extra);
}

export async function getDefaultChatPermissions(chatId) {
  const key = `perms:${chatId}`;
  const cached = await cache.get(key);
  if (cached) return cached;
  const fallback = {
    can_send_messages: true,
    can_send_audios: true,
    can_send_documents: true,
    can_send_photos: true,
    can_send_videos: true,
    can_send_video_notes: true,
    can_send_voice_notes: true,
    can_send_polls: true,
    can_send_other_messages: true,
    can_add_web_page_previews: true,
  };
  try {
    const chat = await api.getChat({ chat_id: chatId });
    const perms = chat?.permissions ? { ...fallback, ...chat.permissions } : fallback;
    await cache.set(key, perms, { ttl: 300 });
    return perms;
  } catch (_) {
    return fallback;
  }
}
