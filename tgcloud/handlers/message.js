import { isAllowedChat } from '../lib/config.js';
import { getChatSettings, safeDeleteMessage } from '../lib/settings.js';
import { isChatAdmin } from '../lib/permissions.js';
import { handleNewMember } from '../lib/captcha.js';
import { handlePrivateCommand, handleGroupCommand } from '../lib/commands.js';
import { moderateMessage } from '../lib/moderate.js';

export default async function (message) {
  if (!message || !message.chat) return;

  const chatType = message.chat.type;
  const chatId = message.chat.id;

  // Private DM with the bot
  if (chatType === 'private') {
    await handlePrivateCommand(message);
    return;
  }

  // Only moderate allowed group(s)
  if (chatType !== 'group' && chatType !== 'supergroup') return;
  if (!(await isAllowedChat(chatId))) return;

  const settings = await getChatSettings(chatId);

  // 1. Handle join/leave service messages
  const isJoinMsg = Array.isArray(message.new_chat_members) && message.new_chat_members.length > 0;
  const isLeaveMsg = Boolean(message.left_chat_member);

  if (isJoinMsg || isLeaveMsg) {
    if (settings.deleteService) {
      await safeDeleteMessage(chatId, message.message_id);
    }
    if (isJoinMsg) {
      const actorId = message.from?.id;
      for (const user of message.new_chat_members) {
        if (!user || user.is_bot) continue;
        const addedByOther = actorId && actorId !== user.id;
        const addedByAdmin = addedByOther ? await isChatAdmin(chatId, actorId) : false;
        await handleNewMember(chatId, user, addedByAdmin);
      }
    }
    return;
  }

  // 2. Handle bot commands (/ban, /mute, /warn, /settings, /voteban, etc.)
  if (message.text && message.text.startsWith('/')) {
    const handled = await handleGroupCommand(message);
    if (handled) return;
  }

  // 3. Moderate regular messages
  await moderateMessage(message, { isEdit: false });
}
