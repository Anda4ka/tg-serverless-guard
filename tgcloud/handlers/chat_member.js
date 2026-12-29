import { isAllowedChat } from '../lib/config.js';
import { isChatAdmin } from '../lib/permissions.js';
import { handleNewMember } from '../lib/captcha.js';

const JOINED_STATUSES = new Set(['member', 'restricted']);
const OUTSIDE_STATUSES = new Set(['left', 'kicked']);

export default async function (update) {
  if (!update || !update.chat) return;
  const chatId = update.chat.id;
  if (update.chat.type !== 'group' && update.chat.type !== 'supergroup') return;
  if (!(await isAllowedChat(chatId))) return;

  const oldStatus = update.old_chat_member?.status;
  const newStatus = update.new_chat_member?.status;
  const user = update.new_chat_member?.user;

  if (!user || user.is_bot) return;

  // Trigger only when user transitions from outside -> inside the chat
  const wasOutside =
    OUTSIDE_STATUSES.has(oldStatus) ||
    (oldStatus === 'restricted' && update.old_chat_member?.is_member === false);
  const isNowInside =
    JOINED_STATUSES.has(newStatus) &&
    (newStatus !== 'restricted' || update.new_chat_member?.is_member !== false);

  if (!wasOutside || !isNowInside) return;

  const actorId = update.from?.id;
  const addedByOther = actorId && actorId !== user.id;
  const addedByAdmin = addedByOther ? await isChatAdmin(chatId, actorId) : false;

  await handleNewMember(chatId, user, addedByAdmin);
}
