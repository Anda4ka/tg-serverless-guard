const RU_LANGS = new Set(['ru', 'uk', 'be', 'kk', 'ky', 'uz', 'tg', 'az', 'hy', 'ka']);

export function detectLang(user, text = '', autoLangEnabled = true) {
  if (!autoLangEnabled) return 'en';

  const clean = String(text || '').trim();
  if (clean.length >= 4) {
    const cyr = (clean.match(/[а-яё]/gi) || []).length;
    const lat = (clean.match(/[a-z]/gi) || []).length;
    if (cyr > 0 && cyr >= lat) return 'ru';
    if (lat >= 4 && cyr === 0) return 'en';
  }

  const code = String(user?.language_code || '').toLowerCase().split('-')[0];
  if (!code) return 'en';
  return RU_LANGS.has(code) ? 'ru' : 'en';
}

export const TEXTS = {
  ru: {
    captchaWelcome: (userHtml, targetName, emoji, timeout) =>
      `👋 ${userHtml}, добро пожаловать!\n\n` +
      `Чтобы писать в чат, нажми на <b>${targetName}</b> (${emoji}) ниже.\n` +
      `⏳ На проверку есть <b>${timeout} сек.</b>`,
    captchaJoinReq: (chatTitle, targetName, emoji) =>
      `🛡️ Проверка заявки в <b>${chatTitle}</b>.\n\n` +
      `Нажми на <b>${targetName}</b> (${emoji}), чтобы подтвердить, что ты человек:`,
    captchaExpiredBtn: 'Эта проверка уже неактуальна.',
    captchaNotForYou: 'Эта кнопка не для тебя 🙂',
    captchaPassedDm: '✅ Проверка пройдена! Заявка одобрена.',
    captchaPassedDmEdit: '✅ Проверка пройдена! Добро пожаловать в чат.',
    captchaPassedGroup: '✅ Проверка пройдена! Теперь можно писать.',
    captchaRetry: '❌ Не тот значок! Осталась последняя попытка.',
    captchaFailed: '❌ Проверка не пройдена.',
    captchaFailedDmEdit: '❌ Проверка не пройдена. Попробуй подать заявку позже.',
    floodMuted: (userHtml) => `🌊 ${userHtml} получил мут на 10 мин. за флуд.`,
    bannedSpam: (userHtml, reason) => `🚫 ${userHtml} забанен (${reason}).`,
    warnDeleted: (userHtml, reason, warns, max) =>
      `⚠️ ${userHtml}, сообщение удалено (${reason}). Варн: <b>${warns}/${max}</b>.`,
    warnBanned: (userHtml, warns, max) =>
      `🔨 ${userHtml} забанен за повторные нарушения (${warns}/${max}).`,
    newbieHint: (userHtml, reason, trustN) =>
      `🧹 ${userHtml}, ${reason}. Ограничение снимется после ${trustN} обычных сообщений.`,
    raidBlocked: (userHtml) =>
      `🚨 ${userHtml}, в чате временно включён режим анти-рейда. Сообщения от новых участников на паузе.`,
    subNudge: (userHtml, channelUsername) =>
      `🌿 ${userHtml}, загляни и подпишись на наш канал <b>@${channelUsername}</b> — там все главные посты, гайды и обновления!`,
    subNudgeBtn: (channelUsername) => `📢 Подписаться на @${channelUsername}`,
    welcomeDefault: (userHtml) =>
      `👋 Добро пожаловать в чат, ${userHtml}!\n\nОбщайся, задавай вопросы и делись опытом. Правила чата — по команде /rules.`,
    reasons: {
      links: 'сторонние ссылки запрещены для новых участников',
      forwards: 'пересылки запрещены для новых участников',
      externalReply: 'цитаты из чужих каналов запрещены для новых участников',
      inlineBot: 'инлайн-боты и кнопки запрещены для новых участников',
      media: 'фото, видео, файлы, опросы и сторис запрещены для новых участников',
      spam: 'обнаружен спам-шаблон',
      aiSpam: 'обнаружен спам (ИИ-фильтр)',
      profileSpam: 'подозрительный спам-профиль / био',
      stopWord: (w) => `стоп-слово «${w}»`,
    },
  },
  en: {
    captchaWelcome: (userHtml, targetName, emoji, timeout) =>
      `👋 Welcome, ${userHtml}!\n\n` +
      `To chat here, tap the <b>${targetName}</b> (${emoji}) button below.\n` +
      `⏳ Time limit: <b>${timeout} sec.</b>`,
    captchaJoinReq: (chatTitle, targetName, emoji) =>
      `🛡️ Join verification for <b>${chatTitle}</b>.\n\n` +
      `Tap <b>${targetName}</b> (${emoji}) to prove you are human:`,
    captchaExpiredBtn: 'This verification has expired.',
    captchaNotForYou: 'This button is not for you 🙂',
    captchaPassedDm: '✅ Verified! Join request approved.',
    captchaPassedDmEdit: '✅ Verified! Welcome to the chat.',
    captchaPassedGroup: '✅ Verified! You can chat now.',
    captchaRetry: '❌ Wrong icon! One last attempt left.',
    captchaFailed: '❌ Verification failed.',
    captchaFailedDmEdit: '❌ Verification failed. Please try joining again later.',
    floodMuted: (userHtml) => `🌊 ${userHtml} was muted for 10 min for flooding.`,
    bannedSpam: (userHtml, reason) => `🚫 ${userHtml} was banned (${reason}).`,
    warnDeleted: (userHtml, reason, warns, max) =>
      `⚠️ ${userHtml}, message removed (${reason}). Warn: <b>${warns}/${max}</b>.`,
    warnBanned: (userHtml, warns, max) =>
      `🔨 ${userHtml} was banned for repeated violations (${warns}/${max}).`,
    newbieHint: (userHtml, reason, trustN) =>
      `🧹 ${userHtml}, ${reason}. This lifts after ${trustN} normal messages.`,
    raidBlocked: (userHtml) =>
      `🚨 ${userHtml}, anti-raid mode is temporarily active. Messages from new members are paused.`,
    subNudge: (userHtml, channelUsername) =>
      `🌿 ${userHtml}, consider subscribing to our channel <b>@${channelUsername}</b> for all updates, guides & posts!`,
    subNudgeBtn: (channelUsername) => `📢 Subscribe to @${channelUsername}`,
    welcomeDefault: (userHtml) =>
      `👋 Welcome to the chat, ${userHtml}!\n\nFeel free to chat, ask questions, and share ideas. Type /rules to view chat rules.`,
    reasons: {
      links: 'external links are restricted for new members',
      forwards: 'forwarded messages are restricted for new members',
      externalReply: 'external channel quotes are restricted for new members',
      inlineBot: 'inline bots and buttons are restricted for new members',
      media: 'photos, videos, files, polls & stories are restricted for new members',
      spam: 'spam pattern detected',
      aiSpam: 'spam detected (AI filter)',
      profileSpam: 'suspicious spam bio/profile',
      stopWord: (w) => `blocked phrase "${w}"`,
    },
  },
};

export function getT(lang) {
  return lang === 'en' ? TEXTS.en : TEXTS.ru;
}
