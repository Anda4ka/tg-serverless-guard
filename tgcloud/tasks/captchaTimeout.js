import { db, api } from 'sdk';
import { eq } from 'sdk/db';
import { captchas } from '../schema.js';
import { nowSec } from '../lib/config.js';
import { logModAction, safeDeleteMessage } from '../lib/settings.js';

export default async function (input) {
  const { token } = input || {};
  if (!token) return;

  const row = await db.select().from(captchas).where(eq(captchas.token, token)).get();
  if (!row) return; // Already passed or rejected

  await db.delete(captchas).where(eq(captchas.id, row.id)).run();
  await logModAction(row.chatId, row.userId, 'captcha_fail', 'таймаут капчи');

  if (row.kind === 'join_request') {
    try {
      await api.declineChatJoinRequest({ chat_id: row.chatId, user_id: row.userId });
    } catch (_) {}
    if (row.dmChatId && row.messageId) {
      try {
        await api.editMessageText({
          chat_id: row.dmChatId,
          message_id: row.messageId,
          text: '⏳ Время проверки вышло. Подай заявку в чат ещё раз.',
        });
      } catch (_) {}
    }
    return;
  }

  // Group member captcha timeout -> clean message and soft-kick (60s ban)
  if (row.messageId) {
    await safeDeleteMessage(row.chatId, row.messageId);
  }
  try {
    await api.banChatMember({
      chat_id: row.chatId,
      user_id: row.userId,
      until_date: nowSec() + 60,
    });
  } catch (e) {
    console.warn('captchaTimeout ban failed', e?.message);
  }
}
