import { api } from 'sdk';
import { DEFAULT_SETTINGS, MINI_APP_URL, escapeHtml, nowSec } from './config.js';
import { getChatSettings, updateChatSettings, getStats7d } from './settings.js';
import { isChatAdmin } from './permissions.js';
import { getAiKey, providerNeedsKey } from './aiSpam.js';

const TOGGLE_MAP = {
  cap: 'captchaEnabled',
  cas: 'casEnabled',
  srv: 'deleteService',
  lnk: 'blockLinksNewbies',
  fwd: 'blockForwardsNewbies',
  med: 'mediaQuarantineNewbies',
  chn: 'blockChannels',
  fld: 'antifloodEnabled',
  vtb: 'votebanEnabled',
  log: 'dmLogsEnabled',
  bio: 'profileCheckEnabled',
  lng: 'autoLangEnabled',
  ais: 'aiSpamEnabled',
  sub: 'subNudgeEnabled',
  dig: 'dailyDigestEnabled',
};

const TIMEOUT_CYCLE = [60, 120, 300];
const TRUST_CYCLE = [3, 5, 10];
const WARNS_CYCLE = [3, 5];

function cycleValue(list, current) {
  const idx = list.indexOf(current);
  return list[(idx + 1) % list.length];
}

function onOff(v) {
  return v ? '✅' : '❌';
}

export async function buildSettingsView(chatId) {
  const s = await getChatSettings(chatId);
  const stats = await getStats7d(chatId);
  const hasAiKey = Boolean(await getAiKey(chatId, s.aiProvider));

  const bans = (stats.ban || 0) + (stats.cas_ban || 0) + (stats.voteban || 0) + (stats.ban_spam || 0);
  const dels = (stats.delete || 0) + (stats.delete_hint || 0) + (stats.delete_warn || 0);
  const capPass = stats.captcha_pass || 0;
  const capFail = stats.captcha_fail || 0;
  const wordsCount = Array.isArray(s.stopWords) ? s.stopWords.length : 0;
  const raidLeftMin = s.raidModeUntil > nowSec() ? Math.ceil((s.raidModeUntil - nowSec()) / 60) : 0;

  let chatTitle = `ID ${chatId}`;
  try {
    const info = await api.getChat({ chat_id: chatId });
    if (info?.title) chatTitle = escapeHtml(info.title);
  } catch (_) {}

  const raidBanner = raidLeftMin > 0
    ? `\n🚨 <b>ANTI-RAID ACTIVE</b> (~${raidLeftMin}m remaining)\n`
    : '';

  const aiLabel = !providerNeedsKey(s.aiProvider)
    ? `Kilo $0 (${s.aiSpamEnabled ? 'on' : 'off'})`
    : (hasAiKey ? `${s.aiProvider} (${s.aiSpamEnabled ? 'on' : 'off'})` : 'no key');

  const text =
    `⚙️ <b>Chat Protection Settings</b>\n` +
    `💬 Chat: <b>${chatTitle}</b> (<code>${chatId}</code>)` +
    raidBanner +
    `\n📊 <b>Last 7 days:</b>\n` +
    `• Bans / CAS / spam: <b>${bans}</b>\n` +
    `• Deleted violations: <b>${dels}</b>\n` +
    `• CAPTCHA: <b>${capPass}</b> ✅ / <b>${capFail}</b> ❌\n` +
    `• Stop-words: <b>${wordsCount}</b> | AI: <b>${aiLabel}</b>\n\n` +
    `Open the <b>Mini App Dashboard</b> below or toggle rules directly:`;

  const kb = [
    ...(MINI_APP_URL ? [[{ text: '📱 Open Admin Dashboard (Mini App)', web_app: { url: MINI_APP_URL } }]] : []),
    [
      {
        text: raidLeftMin > 0 ? `🟢 Stop Anti-Raid (${raidLeftMin}m)` : '🚨 Anti-Raid (30m)',
        callback_data: `st:rad:${chatId}`,
      },
      { text: `${onOff(s.dmLogsEnabled)} DM Logs`, callback_data: `st:log:${chatId}` },
    ],
    [
      { text: `${onOff(s.captchaEnabled)} CAPTCHA`, callback_data: `st:cap:${chatId}` },
      { text: `⏳ Timeout: ${s.captchaTimeoutSec}s`, callback_data: `st:cto:${chatId}` },
    ],
    [
      { text: `${onOff(s.casEnabled)} CAS + LoLs`, callback_data: `st:cas:${chatId}` },
      { text: `${onOff(s.profileCheckEnabled)} Bio Check`, callback_data: `st:bio:${chatId}` },
    ],
    [
      { text: `${onOff(s.blockLinksNewbies)} Newbie Links`, callback_data: `st:lnk:${chatId}` },
      { text: `${onOff(s.mediaQuarantineNewbies)} Newbie Media`, callback_data: `st:med:${chatId}` },
    ],
    [
      { text: `${onOff(s.blockForwardsNewbies)} Forwards`, callback_data: `st:fwd:${chatId}` },
      { text: `${onOff(s.blockChannels)} Foreign Channels`, callback_data: `st:chn:${chatId}` },
    ],
    [
      { text: `${onOff(s.antifloodEnabled)} Anti-Flood`, callback_data: `st:fld:${chatId}` },
      { text: `${onOff(s.deleteService)} Clean Join/Leave`, callback_data: `st:srv:${chatId}` },
    ],
    [
      { text: `${onOff(s.autoLangEnabled)} Auto-Lang EN/RU`, callback_data: `st:lng:${chatId}` },
      { text: `${onOff(s.aiSpamEnabled)} AI Filter`, callback_data: `st:ais:${chatId}` },
    ],
    [
      { text: `${onOff(s.subNudgeEnabled)} Sub Nudge`, callback_data: `st:sub:${chatId}` },
      { text: `${onOff(s.dailyDigestEnabled)} Daily Digest`, callback_data: `st:dig:${chatId}` },
    ],
    [
      { text: `${onOff(s.votebanEnabled)} /voteban (${s.votebanThreshold})`, callback_data: `st:vtb:${chatId}` },
      { text: `🤝 Trust: ${s.trustMessages} msgs`, callback_data: `st:trs:${chatId}` },
    ],
    [
      { text: `⚠️ Max Warns: ${s.maxWarns}`, callback_data: `st:wrn:${chatId}` },
      { text: '🛡️ Recommended', callback_data: `st:rec:${chatId}` },
    ],
    [
      { text: '🔄 Refresh', callback_data: `st:ref:${chatId}` },
    ],
  ];

  return { text, reply_markup: { inline_keyboard: kb } };
}

export async function handleSettingsCallback(cb, action, rawChatId) {
  const chatId = Number(rawChatId);
  if (!chatId || Number.isNaN(chatId)) {
    await api.answerCallbackQuery({ callback_query_id: cb.id, text: 'Invalid chat.' });
    return;
  }

  const admin = await isChatAdmin(chatId, cb.from.id);
  if (!admin) {
    await api.answerCallbackQuery({
      callback_query_id: cb.id,
      text: '⛔ Only chat administrators can change settings.',
      show_alert: true,
    });
    return;
  }

  const s = await getChatSettings(chatId);
  let toast = 'Updated';

  if (action === 'rad') {
    const active = s.raidModeUntil > nowSec();
    if (active) {
      await updateChatSettings(chatId, { raidModeUntil: 0 });
      toast = '🟢 Anti-raid disabled';
    } else {
      await updateChatSettings(chatId, { raidModeUntil: nowSec() + 1800 });
      toast = '🚨 Anti-raid enabled for 30 minutes!';
    }
  } else if (action === 'ais') {
    const hasKey = Boolean(await getAiKey(chatId, s.aiProvider));
    if (!s.aiSpamEnabled && providerNeedsKey(s.aiProvider) && !hasKey) {
      await api.answerCallbackQuery({
        callback_query_id: cb.id,
        text: 'Add an API key in Mini App (AI tab) or switch to keyless Kilo Gateway ($0).',
        show_alert: true,
      });
      return;
    }
    const next = !s.aiSpamEnabled;
    await updateChatSettings(chatId, { aiSpamEnabled: next });
    toast = next ? '🤖 AI filter enabled' : '❌ AI filter disabled';
  } else if (TOGGLE_MAP[action]) {
    const field = TOGGLE_MAP[action];
    const next = !s[field];
    await updateChatSettings(chatId, { [field]: next });
    toast = next ? '✅ Enabled' : '❌ Disabled';
  } else if (action === 'cto') {
    const next = cycleValue(TIMEOUT_CYCLE, s.captchaTimeoutSec);
    await updateChatSettings(chatId, { captchaTimeoutSec: next });
    toast = `⏳ CAPTCHA timeout: ${next}s`;
  } else if (action === 'trs') {
    const next = cycleValue(TRUST_CYCLE, s.trustMessages);
    await updateChatSettings(chatId, { trustMessages: next });
    toast = `🤝 Trust threshold: ${next} msgs`;
  } else if (action === 'wrn') {
    const next = cycleValue(WARNS_CYCLE, s.maxWarns);
    await updateChatSettings(chatId, { maxWarns: next });
    toast = `⚠️ Max warns: ${next}`;
  } else if (action === 'rec') {
    await updateChatSettings(chatId, {
      ...DEFAULT_SETTINGS,
      stopWords: s.stopWords,
      welcomeText: s.welcomeText,
      rulesText: s.rulesText,
      allowedDomainsExtra: s.allowedDomainsExtra,
      blockedDomainsExtra: s.blockedDomainsExtra,
      aiSpamEnabled: s.aiSpamEnabled,
      aiProvider: s.aiProvider,
      aiModel: s.aiModel,
      raidModeUntil: 0,
    });
    toast = '🛡️ Recommended protection applied';
  }

  await api.answerCallbackQuery({ callback_query_id: cb.id, text: toast });

  const view = await buildSettingsView(chatId);
  try {
    await api.editMessageText({
      chat_id: cb.message.chat.id,
      message_id: cb.message.message_id,
      text: view.text,
      parse_mode: 'HTML',
      reply_markup: view.reply_markup,
    });
  } catch (e) {
    if (e?.code !== 400) console.warn('editMessageText settings failed', e?.message);
  }
}
