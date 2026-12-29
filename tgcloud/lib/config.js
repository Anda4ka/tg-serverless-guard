import { api, kv, cache } from 'sdk';

// ============================================================================
// BOT CONFIGURATION (edit these OR set via GitHub Actions repo variables)
// ============================================================================
export const PRIMARY_CHAT_ID = 0;       // Supergroup ID, e.g. -1001234567890 (0 = auto-detect on /settings or /bind)
export const CHANNEL_ID = 0;            // Linked public channel ID, e.g. -1009876543210 (0 = auto-detect from group)
export const CHANNEL_USERNAME = '';     // Channel username without @ (used for soft subscribe nudge)
export const MINI_APP_URL = '';         // https://app<YOUR_BOT_ID>.tgcloud.ai/ (auto-filled by GitHub Actions)

// Numeric Telegram user IDs of bot owners (e.g. [123456789]).
// If left empty, any group administrator of the bound chat can manage the bot.
export const OWNER_IDS = new Set([
  // 123456789,
]);

// Optional extra Telegram usernames always allowed in newcomer links (lowercase, without @)
export const EXTRA_ALLOWED_TG_USERNAMES = [];
// ============================================================================

export function isOwner(userId) {
  return OWNER_IDS.has(Number(userId));
}

function buildAllowedChatSet() {
  const set = new Set();
  if (PRIMARY_CHAT_ID) {
    set.add(PRIMARY_CHAT_ID);
    const raw = String(PRIMARY_CHAT_ID).replace(/^-100/, '').replace(/^-/, '');
    if (/^\d+$/.test(raw)) {
      set.add(Number(raw));
      set.add(Number('-' + raw));
      set.add(Number('-100' + raw));
    }
  }
  return set;
}

export const ALLOWED_CHAT_IDS = buildAllowedChatSet();

export const DEFAULT_STOP_WORDS = [
  'подробности в профиле',
  'ссылка в профиле',
  'ссылка в био',
  'переходи в профиль',
  'переходи в био',
  'смотри в профиле',
  'фулл в профиле',
  'фулл в био',
  'слив фулл',
  'интим в профиле',
  'интим в био',
  'заработок без вложений',
  'доход без вложений',
  'пассивный доход',
  'удаленный заработок',
  'ищу людей на удаленку',
  'арбитраж крипты',
  'p2p связка',
  'связки p2p',
  'крипто связка',
  'быстрый заработок',
  'легкие деньги',
  'выплаты каждый день',
  'промокод на фрибет',
  'бонус за регистрацию',
  'казино онлайн',
  'накрутка подписчиков',
  'пробив по номеру',
  'обнал карт',
];

export const DEFAULT_RULES_TEXT =
  '📜 <b>Правила чата / Chat Rules</b>\n\n' +
  '1. Без спама, рекламы, инвайтов и скама.\n' +
  '2. Уважительное общение без флуда.\n' +
  '3. Новым участникам доступны ссылки на популярные сайты и @ботов; медиа и пересылки открываются после 3 обычных сообщений.\n\n' +
  '<i>EN: No spam, ads, invite links or scams. Media & forwards unlock after 3 normal messages.</i>';

export const DEFAULT_SETTINGS = {
  captchaEnabled: true,
  captchaTimeoutSec: 120,
  casEnabled: true,
  deleteService: true,
  blockLinksNewbies: true,
  blockForwardsNewbies: true,
  blockChannels: true,
  antifloodEnabled: true,
  trustMessages: 3,
  maxWarns: 3,
  votebanEnabled: true,
  votebanThreshold: 3,
  welcomeText: '',
  stopWords: DEFAULT_STOP_WORDS,
  dmLogsEnabled: true,
  profileCheckEnabled: true,
  autoLangEnabled: true,
  mediaQuarantineNewbies: true,
  raidModeUntil: 0,
  aiSpamEnabled: true,
  aiProvider: 'kilo',
  aiModel: 'upstage/solar-mini-4-5-free',
  allowedDomainsExtra: [],
  blockedDomainsExtra: [],
  rulesText: DEFAULT_RULES_TEXT,
  subNudgeEnabled: Boolean(CHANNEL_USERNAME),
  dailyDigestEnabled: true,
};

export async function isAllowedChat(chatId) {
  if (!chatId) return false;
  // Open mode if user has not pinned a specific PRIMARY_CHAT_ID yet
  if (ALLOWED_CHAT_IDS.size === 0) {
    try {
      const stored = await kv.get('primary_group_id');
      if (!stored) {
        await kv.set('primary_group_id', chatId);
        return true;
      }
      if (Number(stored) === Number(chatId)) return true;
    } catch (_) {
      return true;
    }
  }

  if (ALLOWED_CHAT_IDS.has(chatId)) return true;

  const cacheKey = `allow:${chatId}`;
  const cached = await cache.get(cacheKey);
  if (cached !== null) return cached === 1;

  try {
    const extra = await kv.get('allowed_chats');
    if (Array.isArray(extra) && extra.includes(chatId)) {
      await cache.set(cacheKey, 1, { ttl: 300 });
      return true;
    }
  } catch (_) {}

  try {
    const info = await api.getChat({ chat_id: chatId });
    if (info?.linked_chat_id && ALLOWED_CHAT_IDS.has(info.linked_chat_id)) {
      await kv.set('primary_group_id', chatId);
      await cache.set(cacheKey, 1, { ttl: 3600 });
      return true;
    }
  } catch (_) {}

  await cache.set(cacheKey, 0, { ttl: 300 });
  return false;
}

export async function getPrimaryGroupId() {
  try {
    const stored = await kv.get('primary_group_id');
    if (stored) return Number(stored);
  } catch (_) {}
  if (PRIMARY_CHAT_ID) {
    try {
      const info = await api.getChat({ chat_id: PRIMARY_CHAT_ID });
      if (info?.type === 'channel' && info?.linked_chat_id) {
        await kv.set('primary_group_id', info.linked_chat_id);
        return Number(info.linked_chat_id);
      }
    } catch (_) {}
  }
  return PRIMARY_CHAT_ID;
}

export async function allowExtraChat(chatId) {
  const extra = (await kv.get('allowed_chats')) || [];
  if (!extra.includes(chatId)) {
    extra.push(chatId);
    await kv.set('allowed_chats', extra);
  }
  await cache.set(`allow:${chatId}`, 1, { ttl: 300 });
}

export function nowSec() {
  return Math.floor(Date.now() / 1000);
}

export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export function formatUser(user) {
  if (!user) return 'user';
  const name = [user.first_name, user.last_name].filter(Boolean).join(' ').trim() || `ID ${user.id}`;
  return `<a href="tg://user?id=${user.id}">${escapeHtml(name)}</a>`;
}
