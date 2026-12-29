import { isAllowedChat } from '../lib/config.js';
import { handleJoinRequest } from '../lib/captcha.js';

export default async function (req) {
  if (!req || !req.chat) return;
  if (!(await isAllowedChat(req.chat.id))) return;

  await handleJoinRequest(req);
}
