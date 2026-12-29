import { db, api } from 'sdk';
import { eq, and, gte, sql } from 'sdk/db';
import { modLogs } from '../schema.js';
import { getPrimaryGroupId, OWNER_IDS, MINI_APP_URL, nowSec, escapeHtml } from '../lib/config.js';
import { getChatSettings } from '../lib/settings.js';

export default async function (input) {
  const force = Boolean(input?.force);
  const chatId = await getPrimaryGroupId();
  if (!chatId) return;
  const settings = await getChatSettings(chatId);

  if (!force && !settings.dailyDigestEnabled) return;

  const since = nowSec() - 86400;
  const rows = await db
    .select({ action: modLogs.action, n: sql`count(*)` })
    .from(modLogs)
    .where(and(eq(modLogs.chatId, chatId), gte(modLogs.createdAt, since)))
    .groupBy(modLogs.action)
    .all();

  const stats = {};
  let total = 0;
  for (const r of rows) {
    const cnt = Number(r.n || 0);
    stats[r.action] = cnt;
    total += cnt;
  }

  if (!force && total === 0) return;

  const bans = (stats.ban || 0) + (stats.cas_ban || 0) + (stats.voteban || 0) + (stats.ban_spam || 0);
  const dels = (stats.delete || 0) + (stats.delete_hint || 0) + (stats.delete_warn || 0);
  const mutes = stats.mute || 0;
  const warns = stats.warn || 0;
  const capPass = stats.captcha_pass || 0;
  const capFail = stats.captcha_fail || 0;

  let chatTitle = `ID ${chatId}`;
  try {
    const info = await api.getChat({ chat_id: chatId });
    if (info?.title) chatTitle = escapeHtml(info.title);
  } catch (_) {}

  const text =
    `📊 <b>Daily Moderation Summary (24h)</b>\n` +
    `💬 Chat: <b>${chatTitle}</b>\n\n` +
    `• Bans (total): <b>${bans}</b> (CAS/LoLs: ${stats.cas_ban || 0}, spam/AI: ${stats.ban_spam || 0})\n` +
    `• Deleted violations: <b>${dels}</b>\n` +
    `• Mutes: <b>${mutes}</b> | Warns: <b>${warns}</b>\n` +
    `• CAPTCHA: <b>${capPass}</b> ✅ / <b>${capFail}</b> ❌`;

  for (const ownerId of OWNER_IDS) {
    try {
      await api.sendMessage({
        chat_id: ownerId,
        text,
        parse_mode: 'HTML',
        ...(MINI_APP_URL
          ? { reply_markup: { inline_keyboard: [[{ text: '📱 Open Admin Dashboard', web_app: { url: MINI_APP_URL } }]] } }
          : {}),
      });
    } catch (e) {
      console.warn('dailyDigest send failed', { ownerId, err: e?.message });
    }
  }
}
