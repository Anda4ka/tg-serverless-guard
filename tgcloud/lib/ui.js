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
  const hasAiKey = Boolean(await getAiKey(chatId));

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
    ? `\n🚨 <b>АНТИ-РЕЙД АКТИВЕН</b> (осталось ~${raidLeftMin} мин.)\n`
    : '';

  const aiLabel = !providerNeedsKey(s.aiProvider)
    ? `Kilo $0 (${s.aiSpamEnabled ? 'вкл' : 'выкл'})`
    : (hasAiKey ? `${s.aiProvider} (${s.aiSpamEnabled ? 'вкл' : 'выкл'})` : 'нет ключа');

  const text =
    `⚙️ <b>Настройки защиты чата</b>\n` +
    `💬 Чат: <b>${chatTitle}</b> (<code>${chatId}</code>)` +
    raidBanner +
    `\n📊 <b>За последние 7 дней:</b>\n` +
    `• Баны / CAS / спам: <b>${bans}</b>\n` +
    `• Удалено нарушений: <b>${dels}</b>\n` +
    `• Капча: <b>${capPass}</b> ✅ / <b>${capFail}</b> ❌\n` +
    `• Стоп-слов: <b>${wordsCount}</b> | ИИ: <b>${aiLabel}</b>\n\n` +
    `Открой <b>Mini App Админку</b> ниже или переключай параметры кнопками:`;

  const kb = [
    ...(MINI_APP_URL ? [[{ text: '📱 Открыть Админку (Mini App)', web_app: { url: MINI_APP_URL } }]] : []),
    [
      {
        text: raidLeftMin > 0 ? `🟢 Выкл. Анти-рейд (${raidLeftMin}м)` : '🚨 Вкл. Анти-рейд (30м)',
        callback_data: `st:rad:${chatId}`,
      },
      { text: `${onOff(s.dmLogsEnabled)} Логи в ЛС`, callback_data: `st:log:${chatId}` },
    ],
    [
      { text: `${onOff(s.captchaEnabled)} Капча`, callback_data: `st:cap:${chatId}` },
      { text: `⏳ Таймаут: ${s.captchaTimeoutSec}с`, callback_data: `st:cto:${chatId}` },
    ],
    [
      { text: `${onOff(s.casEnabled)} CAS + LoLs`, callback_data: `st:cas:${chatId}` },
      { text: `${onOff(s.profileCheckEnabled)} Проверка био`, callback_data: `st:bio:${chatId}` },
    ],
    [
      { text: `${onOff(s.blockLinksNewbies)} Ссылки новичкам`, callback_data: `st:lnk:${chatId}` },
      { text: `${onOff(s.mediaQuarantineNewbies)} Медиа новичкам`, callback_data: `st:med:${chatId}` },
    ],
    [
      { text: `${onOff(s.blockForwardsNewbies)} Пересылки`, callback_data: `st:fwd:${chatId}` },
      { text: `${onOff(s.blockChannels)} Чужие каналы`, callback_data: `st:chn:${chatId}` },
    ],
    [
      { text: `${onOff(s.antifloodEnabled)} Антифлуд`, callback_data: `st:fld:${chatId}` },
      { text: `${onOff(s.deleteService)} Чистить вход/выход`, callback_data: `st:srv:${chatId}` },
    ],
    [
      { text: `${onOff(s.autoLangEnabled)} Авто-язык RU/EN`, callback_data: `st:lng:${chatId}` },
      { text: `${onOff(s.aiSpamEnabled)} ИИ-фильтр`, callback_data: `st:ais:${chatId}` },
    ],
    [
      { text: `${onOff(s.subNudgeEnabled)} Просить подписку`, callback_data: `st:sub:${chatId}` },
      { text: `${onOff(s.dailyDigestEnabled)} Сводка 21:00`, callback_data: `st:dig:${chatId}` },
    ],
    [
      { text: `${onOff(s.votebanEnabled)} /voteban (${s.votebanThreshold})`, callback_data: `st:vtb:${chatId}` },
      { text: `🤝 Доверие: ${s.trustMessages}`, callback_data: `st:trs:${chatId}` },
    ],
    [
      { text: `⚠️ Варнов: ${s.maxWarns}`, callback_data: `st:wrn:${chatId}` },
      { text: '🛡️ Рекоменд. защита', callback_data: `st:rec:${chatId}` },
    ],
    [
      { text: '🔄 Обновить', callback_data: `st:ref:${chatId}` },
    ],
  ];

  return { text, reply_markup: { inline_keyboard: kb } };
}

export async function handleSettingsCallback(cb, action, rawChatId) {
  const chatId = Number(rawChatId);
  if (!chatId || Number.isNaN(chatId)) {
    await api.answerCallbackQuery({ callback_query_id: cb.id, text: 'Некорректный чат.' });
    return;
  }

  const admin = await isChatAdmin(chatId, cb.from.id);
  if (!admin) {
    await api.answerCallbackQuery({
      callback_query_id: cb.id,
      text: '⛔ Только администраторы чата могут менять настройки.',
      show_alert: true,
    });
    return;
  }

  const s = await getChatSettings(chatId);
  let toast = 'Обновлено';

  if (action === 'rad') {
    const active = s.raidModeUntil > nowSec();
    if (active) {
      await updateChatSettings(chatId, { raidModeUntil: 0 });
      toast = '🟢 Анти-рейд выключен';
    } else {
      await updateChatSettings(chatId, { raidModeUntil: nowSec() + 1800 });
      toast = '🚨 Анти-рейд включён на 30 минут!';
    }
  } else if (action === 'ais') {
    const hasKey = Boolean(await getAiKey(chatId));
    if (!s.aiSpamEnabled && providerNeedsKey(s.aiProvider) && !hasKey) {
      await api.answerCallbackQuery({
        callback_query_id: cb.id,
        text: 'Сначала задай API-ключ в Mini App (вкладка ИИ) или переключись на Kilo ($0 без ключа)',
        show_alert: true,
      });
      return;
    }
    const next = !s.aiSpamEnabled;
    await updateChatSettings(chatId, { aiSpamEnabled: next });
    toast = next ? '🤖 ИИ-фильтр включён' : '❌ ИИ-фильтр выключен';
  } else if (TOGGLE_MAP[action]) {
    const field = TOGGLE_MAP[action];
    const next = !s[field];
    await updateChatSettings(chatId, { [field]: next });
    toast = next ? '✅ Включено' : '❌ Выключено';
  } else if (action === 'cto') {
    const next = cycleValue(TIMEOUT_CYCLE, s.captchaTimeoutSec);
    await updateChatSettings(chatId, { captchaTimeoutSec: next });
    toast = `⏳ Таймаут капчи: ${next} сек.`;
  } else if (action === 'trs') {
    const next = cycleValue(TRUST_CYCLE, s.trustMessages);
    await updateChatSettings(chatId, { trustMessages: next });
    toast = `🤝 Порог доверия: ${next} сообщ.`;
  } else if (action === 'wrn') {
    const next = cycleValue(WARNS_CYCLE, s.maxWarns);
    await updateChatSettings(chatId, { maxWarns: next });
    toast = `⚠️ Лимит варнов: ${next}`;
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
    toast = '🛡️ Применена рекомендуемая защита';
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
