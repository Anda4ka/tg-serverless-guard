import { api, cache } from 'sdk';
import { isOwner } from './config.js';

const TELEGRAM_SYSTEM_IDS = new Set([777000, 1087968824]);

export function isLinkedChannelPost(msg) {
  if (!msg) return false;
  if (msg.is_automatic_forward) return true;
  if (msg.from?.id === 777000) return true;
  return false;
}

export function isAnonymousGroupAdmin(msg) {
  if (!msg) return false;
  if (msg.from?.id === 1087968824) return true;
  if (msg.sender_chat && msg.chat && msg.sender_chat.id === msg.chat.id) return true;
  return false;
}

export async function getLinkedChatId(chatId) {
  if (!chatId) return 0;
  const key = `linked:${chatId}`;
  const cached = await cache.get(key);
  if (cached !== null) return Number(cached);
  try {
    const info = await api.getChat({ chat_id: chatId });
    const linkedId = Number(info?.linked_chat_id || 0);
    await cache.set(key, linkedId, { ttl: 3600 });
    return linkedId;
  } catch (_) {
    return 0;
  }
}

export async function isChatAdmin(chatId, userId) {
  if (!chatId || !userId) return false;
  if (isOwner(userId)) return true;
  if (TELEGRAM_SYSTEM_IDS.has(userId)) return true;

  const key = `adm:${chatId}:${userId}`;
  const cached = await cache.get(key);
  if (cached !== null) return cached === 1;

  try {
    const member = await api.getChatMember({ chat_id: chatId, user_id: userId });
    const admin = member?.status === 'creator' || member?.status === 'administrator';
    await cache.set(key, admin ? 1 : 0, { ttl: 60 });
    return admin;
  } catch (e) {
    console.warn('getChatMember failed', { chatId, userId, err: e?.message });
    return false;
  }
}

export async function isMessageFromAdmin(msg) {
  if (!msg) return false;
  if (isAnonymousGroupAdmin(msg)) return true;
  if (msg.sender_chat && msg.chat?.id) {
    const linkedId = await getLinkedChatId(msg.chat.id);
    if (linkedId && msg.sender_chat.id === linkedId) return true;
  }
  if (!msg.from?.id || !msg.chat?.id) return false;
  return isChatAdmin(msg.chat.id, msg.from.id);
}

export async function isExemptFromModeration(msg) {
  if (!msg) return true;
  if (isLinkedChannelPost(msg)) return true;
  if (isAnonymousGroupAdmin(msg)) return true;
  if (msg.sender_chat && msg.chat?.id) {
    const linkedId = await getLinkedChatId(msg.chat.id);
    if (linkedId && msg.sender_chat.id === linkedId) return true;
  }
  if (msg.from?.is_bot) return true;
  if (!msg.from?.id) return false;
  if (TELEGRAM_SYSTEM_IDS.has(msg.from.id)) return true;
  return isChatAdmin(msg.chat.id, msg.from.id);
}

export async function getBotUsername() {
  const cached = await cache.get('bot:username');
  if (cached) return cached;
  try {
    const me = await api.getMe();
    if (me?.username) {
      await cache.set('bot:username', me.username, { ttl: 3600 });
      return me.username;
    }
  } catch (_) {}
  return '';
}
