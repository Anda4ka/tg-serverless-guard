import { api } from 'sdk';
import { OWNER_IDS, escapeHtml, formatUser } from './config.js';
import {
  getChatSettings,
  getDefaultChatPermissions,
  upsertMember,
  logModAction,
} from './settings.js';
import { isChatAdmin } from './permissions.js';

export async function notifyOwner(chatId, {
  title,
  user,
  userId,
  reason,
  snippet = '',
  mode = 'banned', // 'banned' | 'deleted' | 'review'
}) {
  const settings = await getChatSettings(chatId);
  if (!settings.dmLogsEnabled) return;

  const uid = userId || user?.id || 0;
  const userLabel = user
    ? `${formatUser(user)} (<code>${uid}</code>${user.username ? `, @${escapeHtml(user.username)}` : ''})`
    : `<code>${uid}</code>`;

  const cleanSnippet = String(snippet || '').trim().slice(0, 260);
  const text =
    `${title}\n` +
    `👤 ${userLabel}\n` +
    `📌 Причина: <b>${escapeHtml(reason)}</b>` +
    (cleanSnippet ? `\n💬 <i>${escapeHtml(cleanSnippet)}</i>` : '');

  const buttons = [];
  if (uid > 0) {
    if (mode === 'banned') {
      buttons.push([
        { text: '↩️ Разбанить', callback_data: `mod:unban:${chatId}:${uid}` },
        { text: '🤝 Разбан + доверие', callback_data: `mod:unbantrust:${chatId}:${uid}` },
      ]);
    } else if (mode === 'review') {
      buttons.push([
        { text: '🔨 Забанить', callback_data: `mod:ban:${chatId}:${uid}` },
        { text: '🤝 В доверенные', callback_data: `mod:trust:${chatId}:${uid}` },
      ]);
    } else {
      buttons.push([
        { text: '🔨 Забанить', callback_data: `mod:ban:${chatId}:${uid}` },
        { text: '🤝 В доверенные', callback_data: `mod:trust:${chatId}:${uid}` },
      ]);
    }
  }

  for (const ownerId of OWNER_IDS) {
    try {
      await api.sendMessage({
        chat_id: ownerId,
        text,
        parse_mode: 'HTML',
        disable_web_page_preview: true,
        ...(buttons.length ? { reply_markup: { inline_keyboard: buttons } } : {}),
      });
    } catch (e) {
      console.warn('notifyOwner failed', { ownerId, err: e?.message });
    }
  }
}

export async function handleModCallback(cb, action, rawChatId, rawUserId) {
  const chatId = Number(rawChatId);
  const targetUid = Number(rawUserId);

  if (!chatId || !targetUid || !(await isChatAdmin(chatId, cb.from.id))) {
    await api.answerCallbackQuery({
      callback_query_id: cb.id,
      text: '⛔ Нет прав.',
      show_alert: true,
    });
    return;
  }

  const s = await getChatSettings(chatId);
  let statusLine = '';

  if (action === 'unban' || action === 'unbantrust') {
    try {
      await api.unbanChatMember({ chat_id: chatId, user_id: targetUid, only_if_banned: true });
      const perms = await getDefaultChatPermissions(chatId);
      await api.restrictChatMember({ chat_id: chatId, user_id: targetUid, permissions: perms }).catch(() => {});
    } catch (e) {
      await api.answerCallbackQuery({
        callback_query_id: cb.id,
        text: `Ошибка: ${e?.description || e?.message}`,
        show_alert: true,
      });
      return;
    }
    if (action === 'unbantrust') {
      await upsertMember(chatId, targetUid, { trusted: true, safeCount: s.trustMessages, warns: 0 });
      statusLine = '\n\n✅ <b>Разбанен и добавлен в доверенные</b>';
    } else {
      await upsertMember(chatId, targetUid, { warns: 0 });
      statusLine = '\n\n✅ <b>Разбанен</b>';
    }
    await logModAction(chatId, targetUid, 'unban', 'кнопка из ЛС', cb.from.id);
    await api.answerCallbackQuery({ callback_query_id: cb.id, text: '✅ Готово!' });
  } else if (action === 'trust') {
    await upsertMember(chatId, targetUid, { trusted: true, safeCount: s.trustMessages, warns: 0 });
    statusLine = '\n\n🤝 <b>Добавлен в доверенные</b>';
    await api.answerCallbackQuery({ callback_query_id: cb.id, text: '🤝 В доверенных!' });
  } else if (action === 'ban') {
    try {
      await api.banChatMember({ chat_id: chatId, user_id: targetUid });
    } catch (e) {
      await api.answerCallbackQuery({
        callback_query_id: cb.id,
        text: `Ошибка: ${e?.description || e?.message}`,
        show_alert: true,
      });
      return;
    }
    await upsertMember(chatId, targetUid, { trusted: false, warns: 0 });
    await logModAction(chatId, targetUid, 'ban', 'кнопка из ЛС', cb.from.id);
    statusLine = '\n\n🔨 <b>Забанен</b>';
    await api.answerCallbackQuery({ callback_query_id: cb.id, text: '🔨 Забанен!' });
  }

  if (statusLine && cb.message) {
    try {
      const orig = cb.message.text || '';
      await api.editMessageText({
        chat_id: cb.message.chat.id,
        message_id: cb.message.message_id,
        text: escapeHtml(orig) + statusLine,
        parse_mode: 'HTML',
        disable_web_page_preview: true,
      });
    } catch (_) {}
  }
}
