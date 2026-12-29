import { isAllowedChat } from '../lib/config.js';
import { moderateMessage } from '../lib/moderate.js';

export default async function (message) {
  if (!message || !message.chat) return;
  if (message.chat.type !== 'group' && message.chat.type !== 'supergroup') return;
  if (!(await isAllowedChat(message.chat.id))) return;

  await moderateMessage(message, { isEdit: true });
}
