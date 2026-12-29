import { safeDeleteMessage } from '../lib/settings.js';

export default async function (input) {
  if (!input?.chatId || !input?.messageId) return;
  await safeDeleteMessage(input.chatId, input.messageId);
}
