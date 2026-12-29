import { api, EndpointError } from 'sdk';
import { getPrimaryGroupId, nowSec } from '../lib/config.js';
import { isChatAdmin } from '../lib/permissions.js';
import { getChatSettings, getStats7d, getRecentLogs } from '../lib/settings.js';
import { listTriggers } from '../lib/triggers.js';
import { getAiKey } from '../lib/aiSpam.js';
import { ALLOWED_DOMAINS } from '../lib/allowedDomains.js';

export default async function (input, ctx) {
  const user = ctx?.initData?.user;
  if (!user?.id) {
    throw new EndpointError('Open the dashboard inside Telegram.', { code: 'UNAUTHORIZED' });
  }

  const chatId = await getPrimaryGroupId();
  if (!chatId) {
    throw new EndpointError('No group bound yet. Add the bot as admin in your group first.', { code: 'NO_CHAT' });
  }
  if (!(await isChatAdmin(chatId, user.id))) {
    throw new EndpointError('Admin access required.', { code: 'FORBIDDEN' });
  }

  const settings = await getChatSettings(chatId);
  const [stats, logs, triggers, aiKey] = await Promise.all([
    getStats7d(chatId),
    getRecentLogs(chatId, 40),
    listTriggers(chatId),
    getAiKey(chatId, settings.aiProvider),
  ]);

  let chatTitle = `Chat ${chatId}`;
  try {
    const info = await api.getChat({ chat_id: chatId });
    if (info?.title) chatTitle = info.title;
  } catch (_) {}

  return {
    chat: { id: chatId, title: chatTitle },
    admin: { id: user.id, name: user.first_name || 'Admin' },
    settings,
    stats,
    logs,
    triggers,
    hasAiKey: Boolean(aiKey),
    builtInDomainsCount: ALLOWED_DOMAINS.size,
    nowSec: nowSec(),
  };
}
