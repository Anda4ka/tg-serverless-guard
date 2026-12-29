import { db, api } from 'sdk';
import { eq } from 'sdk/db';
import { captchas } from '../schema.js';
import { nowSec } from '../lib/config.js';
import { logModAction, safeDeleteMessage } from '../lib/settings.js';

export default async function (input) {
  const { token } = input || {};
  if (!token) return;

  const row = await db.select().from(captchas).where(eq(captchas.token, token)).get();
  if (!row) return;

  await db.delete(captchas).where(eq(captchas.id, row.id)).run();
  await logModAction(row.chatId, row.userId, 'captcha_fail', 'CAPTCHA timeout');

  if (row.kind === 'join_request') {
    try {
      await api.declineChatJoinRequest({ chat_id: row.chatId, user_id: row.userId });
    } catch (_) {}
    if (row.dmChatId && row.messageId) {
      try {
        await api.editMessageText({
          chat_id: row.dmChatId,
          message_id: row.messageId,
          text: '⏳ Verification timed out. Please request to join again.',
        });
      } catch (_) {}
    }
    return;
  }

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
