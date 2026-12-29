import { api, EndpointError } from 'sdk';
import { getPrimaryGroupId, nowSec } from '../lib/config.js';
import { isChatAdmin } from '../lib/permissions.js';
import {
  getChatSettings,
  getDefaultChatPermissions,
  upsertMember,
  logModAction,
} from '../lib/settings.js';

export default async function (input, ctx) {
  const user = ctx?.initData?.user;
  if (!user?.id) throw new EndpointError('Unauthorized', { code: 'UNAUTHORIZED' });

  const chatId = await getPrimaryGroupId();
  if (!(await isChatAdmin(chatId, user.id))) {
    throw new EndpointError('Только для администраторов.', { code: 'FORBIDDEN' });
  }

  const action = String(input?.action || '');
  const targetUid = Number(input?.userId);
  if (!targetUid || Number.isNaN(targetUid)) {
    throw new EndpointError('Укажи корректный числовой user_id.', { code: 'INVALID' });
  }

  if (action !== 'unban' && action !== 'unmute' && (await isChatAdmin(chatId, targetUid))) {
    throw new EndpointError('Нельзя применить к администратору.', { code: 'FORBIDDEN' });
  }

  const s = await getChatSettings(chatId);

  try {
    if (action === 'ban') {
      await api.banChatMember({ chat_id: chatId, user_id: targetUid });
      await upsertMember(chatId, targetUid, { trusted: false, warns: 0 });
      await logModAction(chatId, targetUid, 'ban', 'Mini App', user.id);
      return { ok: true, message: `Пользователь ${targetUid} забанен.` };
    }

    if (action === 'unban') {
      await api.unbanChatMember({ chat_id: chatId, user_id: targetUid, only_if_banned: true });
      const perms = await getDefaultChatPermissions(chatId);
      await api.restrictChatMember({ chat_id: chatId, user_id: targetUid, permissions: perms }).catch(() => {});
      await upsertMember(chatId, targetUid, { warns: 0 });
      await logModAction(chatId, targetUid, 'unban', 'Mini App', user.id);
      return { ok: true, message: `Пользователь ${targetUid} разбанен.` };
    }

    if (action === 'trust') {
      await upsertMember(chatId, targetUid, { trusted: true, safeCount: s.trustMessages, warns: 0 });
      return { ok: true, message: `Пользователь ${targetUid} добавлен в доверенные.` };
    }

    if (action === 'untrust') {
      await upsertMember(chatId, targetUid, { trusted: false, safeCount: 0 });
      return { ok: true, message: `Доверие снято с ${targetUid}.` };
    }

    if (action === 'mute') {
      const minutes = Math.max(1, Math.min(43200, Number(input?.minutes || 60)));
      await api.restrictChatMember({
        chat_id: chatId,
        user_id: targetUid,
        until_date: nowSec() + minutes * 60,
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
      await logModAction(chatId, targetUid, 'mute', `Mini App (${minutes}м)`, user.id);
      return { ok: true, message: `Пользователь ${targetUid} в муте на ${minutes} мин.` };
    }
  } catch (e) {
    throw new EndpointError(e?.description || e?.message || 'Ошибка Telegram API', { code: 'TG_API' });
  }

  throw new EndpointError('Неизвестное действие.', { code: 'BAD_REQUEST' });
}
