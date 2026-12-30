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
    throw new EndpointError('Admin access required.', { code: 'FORBIDDEN' });
  }

  const action = String(input?.action || '');
  const targetUid = Number(input?.userId);
  if (!targetUid || Number.isNaN(targetUid)) {
    throw new EndpointError('Enter a valid numeric user_id.', { code: 'INVALID' });
  }

  if (action !== 'unban' && action !== 'unmute' && (await isChatAdmin(chatId, targetUid))) {
    throw new EndpointError('Cannot moderate a chat administrator.', { code: 'FORBIDDEN' });
  }

  const s = await getChatSettings(chatId);

  try {
    if (action === 'ban') {
      await api.banChatMember({ chat_id: chatId, user_id: targetUid });
      await upsertMember(chatId, targetUid, { trusted: false, warns: 0 });
      await logModAction(chatId, targetUid, 'ban', 'Mini App', user.id);
      return { ok: true, message: `User ${targetUid} banned.` };
    }

    if (action === 'unban') {
      try {
        await api.unbanChatMember({ chat_id: chatId, user_id: targetUid, only_if_banned: true });
      } catch (e) {
        const desc = String(e?.description || e?.message || '');
        if (!/not banned|user not found|USER_NOT_PARTICIPANT/i.test(desc)) throw e;
      }
      await upsertMember(chatId, targetUid, { trusted: true, safeCount: s.trustMessages, warns: 0 });
      await logModAction(chatId, targetUid, 'unban', 'Mini App', user.id);
      return { ok: true, message: `User ${targetUid} unbanned and marked trusted.` };
    }

    if (action === 'trust') {
      await upsertMember(chatId, targetUid, { trusted: true, safeCount: s.trustMessages, warns: 0 });
      return { ok: true, message: `User ${targetUid} marked trusted.` };
    }

    if (action === 'untrust') {
      await upsertMember(chatId, targetUid, { trusted: false, safeCount: 0 });
      return { ok: true, message: `Trust removed from ${targetUid}.` };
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
      await logModAction(chatId, targetUid, 'mute', `Mini App (${minutes}m)`, user.id);
      return { ok: true, message: `User ${targetUid} muted for ${minutes}m.` };
    }
  } catch (e) {
    throw new EndpointError(e?.description || e?.message || 'Telegram API error', { code: 'TG_API' });
  }

  throw new EndpointError('Unknown action.', { code: 'BAD_REQUEST' });
}
