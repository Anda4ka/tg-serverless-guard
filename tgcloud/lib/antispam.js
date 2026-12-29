import { fetch, cache, kv } from 'sdk';
import { isAllowedDomain } from './allowedDomains.js';
import { PRIMARY_CHAT_ID, CHANNEL_ID, CHANNEL_USERNAME, EXTRA_ALLOWED_TG_USERNAMES } from './config.js';

const HOMOGLYPHS = {
  'а': 'a', 'е': 'e', 'ё': 'e', 'о': 'o', 'р': 'p', 'с': 'c', 'у': 'y',
  'х': 'x', 'к': 'k', 'м': 'm', 'т': 't', 'в': 'b', 'н': 'h',
  '0': 'o', '1': 'i', '3': 'e', '@': 'a', '$': 's',
};

export function normalizeText(raw) {
  if (!raw) return '';
  return String(raw)
    .toLowerCase()
    .replace(/[\u200B-\u200F\u202A-\u202E\uFEFF\u00AD]/g, '')
    .replace(/[аеёорсухкмтвн013@$]/g, (ch) => HOMOGLYPHS[ch] || ch)
    .replace(/\s+/g, ' ')
    .trim();
}

export async function getCasKey() {
  try {
    return (await kv.get('cas_key')) || '';
  } catch (_) {
    return '';
  }
}

export async function setCasKey(apiKey) {
  const clean = String(apiKey || '').trim();
  if (clean) await kv.set('cas_key', clean);
  else await kv.delete('cas_key');
}

export async function queryCas(userId, apiKey) {
  const res = await fetch(`https://api.cas.chat/check?user_id=${userId}`, {
    headers: { Authorization: `Bearer ${apiKey}` },
  });
  const unauthorized = res.status === 401;
  const data = res.ok ? await res.json() : null;
  return { banned: data?.ok === true, unauthorized, status: res.status };
}

export async function checkExternalBanlists(userId) {
  if (!userId) return { banned: false, source: '' };

  const key = `banlist:${userId}`;
  const cached = await cache.get(key);
  if (cached !== null) return cached;

  let result = { banned: false, source: '' };

  try {
    const casKey = await getCasKey();
    if (casKey) {
      const cas = await queryCas(userId, casKey);
      if (cas.banned) {
        result = { banned: true, source: 'CAS' };
      } else if (cas.unauthorized) {
        console.warn('CAS rejected the API key, set a new one with /setcas');
      }
    }
  } catch (e) {
    console.warn('CAS check error', e?.message);
  }

  if (!result.banned) {
    try {
      const res = await fetch(`https://api.lols.bot/account?id=${userId}`);
      if (res.ok) {
        const data = await res.json();
        if (data?.banned === true) {
          result = { banned: true, source: 'LoLs' };
        }
      }
    } catch (e) {
      console.warn('LoLs check error', e?.message);
    }
  }

  await cache.set(key, result, { ttl: result.banned ? 3600 : 1800 });
  return result;
}

export async function checkFlood(chatId, userId) {
  const key = `flood:${chatId}:${userId}`;
  const count = await cache.incr(key, 1, { ttl: 10 });
  return count > 5;
}

const ALLOWED_TG_USERNAMES = new Set(
  [CHANNEL_USERNAME, ...(EXTRA_ALLOWED_TG_USERNAMES || [])]
    .map((u) => String(u || '').trim().toLowerCase().replace(/^@/, ''))
    .filter(Boolean)
);

const ALLOWED_TG_INTERNAL_CHAT_IDS = new Set(
  [PRIMARY_CHAT_ID, CHANNEL_ID]
    .filter(Boolean)
    .map((id) => String(id).replace(/^-100/, '').replace(/^-/, ''))
    .filter(Boolean)
);

function parseUrlParts(rawUrl) {
  let s = String(rawUrl || '').trim();
  if (!s) return null;
  if (/^tg:\/\//i.test(s)) {
    return { protocol: 'tg', host: 'tg', path: s.slice(5) };
  }
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(s)) {
    s = 'https://' + s;
  }
  const m = /^[a-z][a-z0-9+.-]*:\/\/([^\/?#\s]+)([^?#\s]*)/i.exec(s);
  if (!m) return null;
  const host = m[1].replace(/^.*@/, '').replace(/:\d+$/, '').toLowerCase();
  const path = m[2] || '';
  return { protocol: 'http', host, path };
}

function matchesDomainList(host, list) {
  if (!host || !Array.isArray(list) || !list.length) return false;
  const clean = host.replace(/^www\./, '').replace(/\.$/, '').toLowerCase();
  for (const item of list) {
    const d = String(item || '').replace(/^www\./, '').replace(/\.$/, '').toLowerCase();
    if (!d) continue;
    if (clean === d || clean.endsWith('.' + d)) return true;
  }
  return false;
}

function isAllowedTelegramLink(host, path) {
  const segs = String(path || '').split('/').filter(Boolean);
  if (segs.length === 0) return false;
  const first = segs[0].toLowerCase();

  if (first.startsWith('+') || first === 'joinchat' || first === 'addlist') {
    return false;
  }
  if (first === 'c' && segs[1] && ALLOWED_TG_INTERNAL_CHAT_IDS.has(segs[1])) {
    return true;
  }
  if (ALLOWED_TG_USERNAMES.has(first)) return true;
  if (/^[a-z0-9_]{4,}bot$/i.test(first)) return true;

  return false;
}

export function isAllowedUrl(rawUrl, settings = null) {
  const parsed = parseUrlParts(rawUrl);
  if (!parsed) return false;

  if (parsed.protocol === 'tg') {
    const dm = /domain=([a-z0-9_]+)/i.exec(parsed.path);
    if (dm) {
      const uname = dm[1].toLowerCase();
      if (ALLOWED_TG_USERNAMES.has(uname) || uname.endsWith('bot')) return true;
    }
    return false;
  }

  const host = parsed.host.replace(/^www\./, '');
  if (host === 't.me' || host === 'telegram.me' || host === 'telegram.dog') {
    return isAllowedTelegramLink(host, parsed.path);
  }

  if (settings && matchesDomainList(host, settings.blockedDomainsExtra)) {
    return false;
  }
  if (settings && matchesDomainList(host, settings.allowedDomainsExtra)) {
    return true;
  }

  return isAllowedDomain(host);
}

function extractMessageText(msg) {
  const parts = [];
  if (msg.text) parts.push(msg.text);
  if (msg.caption) parts.push(msg.caption);
  if (msg.poll?.question) {
    parts.push(msg.poll.question);
    if (Array.isArray(msg.poll.options)) {
      for (const opt of msg.poll.options) {
        if (opt?.text) parts.push(opt.text);
      }
    }
  }
  return parts.join(' ').trim();
}

function hasDisallowedLink(msg, text, settings) {
  const urls = [];
  const entities = [...(msg.entities || []), ...(msg.caption_entities || [])];

  for (const ent of entities) {
    if (ent.type === 'text_link' && ent.url) {
      urls.push(ent.url);
    } else if (ent.type === 'url') {
      const raw = text.slice(ent.offset, ent.offset + ent.length);
      if (raw) urls.push(raw);
    }
  }

  const regex = /(?:https?:\/\/|tg:\/\/|t\.me\/|telegram\.me\/|wa\.me\/)[^\s<>()]+/gi;
  let m;
  while ((m = regex.exec(text)) !== null) {
    urls.push(m[0].replace(/[.,!?;:)\]]+$/, ''));
  }

  for (const u of urls) {
    if (!isAllowedUrl(u, settings)) {
      return true;
    }
  }
  return false;
}

function hasForward(msg) {
  return Boolean(
    msg.forward_origin ||
    msg.forward_from ||
    msg.forward_from_chat ||
    msg.forward_sender_name
  );
}

function hasForeignExternalReply(msg) {
  const ext = msg.external_reply;
  if (!ext) return false;
  const extChatId = ext.chat?.id || ext.origin?.chat?.id || ext.origin?.sender_chat?.id || 0;
  if (!extChatId) return true; // hidden/external chat quote
  if (extChatId === msg.chat?.id || extChatId === CHANNEL_ID) return false;
  return true;
}

function hasInlineBotPromo(msg) {
  if (msg.via_bot) return true;
  const kb = msg.reply_markup?.inline_keyboard;
  if (Array.isArray(kb) && kb.length > 0) return true;
  return false;
}

function hasRestrictedMedia(msg) {
  return Boolean(
    (Array.isArray(msg.photo) && msg.photo.length > 0) ||
    msg.video ||
    msg.animation ||
    msg.sticker ||
    msg.voice ||
    msg.video_note ||
    msg.document ||
    msg.audio ||
    msg.story ||
    msg.poll ||
    msg.contact ||
    msg.paid_media
  );
}

const BUILTIN_SPAM_PATTERNS = [
  /(?:пиш[иу]|отпиш[иу]|стуч[иу]|обращ|связ).{0,25}(?:в\s*л[сc]|личк|директ|dm|био|профил)/i,
  /(?:ищу|требу[ею]т|набор|набира[ею]).{0,35}(?:людей|сотрудник|удален|заработ|доход|подработ|партнер)/i,
  /(?:пассивн\w*\s+доход|быстр\w*\s+заработ|темк[аиу]|арбитраж\s+крипт|связк[аи]\s+p2p|профит\s+от\s+\d)/i,
  /(?:заработ\w*\s+от\s+\d|доход\s+от\s+\d|выплат\w*\s+каждый\s+день|без\s+опыта\s+и\s+вложен)/i,
  /(?:заход[иу]|переход[иу]|смотри|чекн[иу]).{0,25}(?:в\s+профил|в\s+био|по\s+ссылк\w*\s+в\s+профил)/i,
  /(?:слив\w*\s+фулл|интим\w*\s+в\s+био|18\+\s+в\s+профил|порн\w*\s+в\s+био)/i,
  /(?:guaranteed\s+profit|crypto\s+signals|dm\s+me\s+for\s+(?:work|profit|crypto)|claim\s+free\s+airdrop)/i,
];

const DISPLAY_NAME_SPAM_PATTERNS = [
  /(?:слив|интим|18\+|onlyfans|онлифанс|порно|нюдс|эскорт|вирт)/i,
  /(?:заработ|доход\s+от|арбитраж\s+крипт|p2p\s+связк|казино|фрибет|обнал|дропы)/i,
  /(?:ссылк\w*\s+в\s+(?:био|профил)|смотри\s+био|чек\s+био|check\s+bio|link\s+in\s+bio)/i,
];

export function isSuspiciousDisplayName(user, settings = null) {
  if (!user) return { suspicious: false };
  const fullName = [user.first_name, user.last_name].filter(Boolean).join(' ').trim();
  if (!fullName) return { suspicious: false };

  const norm = normalizeText(fullName);
  if (settings && Array.isArray(settings.stopWords)) {
    for (const w of settings.stopWords) {
      const nw = normalizeText(w);
      if (nw && norm.includes(nw)) {
        return { suspicious: true, reason: `spam display name ("${fullName.slice(0, 40)}")` };
      }
    }
  }
  for (const re of DISPLAY_NAME_SPAM_PATTERNS) {
    if (re.test(fullName)) {
      return { suspicious: true, reason: `spam display name ("${fullName.slice(0, 40)}")` };
    }
  }
  return { suspicious: false };
}

function matchesBuiltinSpam(rawText) {
  if (!rawText || rawText.length < 12) return false;
  const clean = rawText
    .toLowerCase()
    .replace(/[\u200B-\u200F\u202A-\u202E\uFEFF\u00AD]/g, '')
    .replace(/\s+/g, ' ');
  for (const re of BUILTIN_SPAM_PATTERNS) {
    if (re.test(clean)) return true;
  }
  return false;
}

export function inspectMessage(msg, settings, member) {
  // 1. Messages sent on behalf of another channel
  if (
    settings.blockChannels &&
    msg.sender_chat &&
    msg.sender_chat.id !== msg.chat.id &&
    !msg.is_automatic_forward
  ) {
    return {
      violation: true,
      action: 'ban_channel',
      reasonKey: 'channel',
      reason: 'message sent on behalf of another channel',
    };
  }

  const rawText = extractMessageText(msg);
  const normText = normalizeText(rawText);

  // 2. Custom stop-words (checked for all non-admins, including poll text)
  if (normText && Array.isArray(settings.stopWords) && settings.stopWords.length > 0) {
    for (const w of settings.stopWords) {
      const nw = normalizeText(w);
      if (nw && normText.includes(nw)) {
        return {
          violation: true,
          action: 'delete_warn',
          reasonKey: 'stopWord',
          stopWord: w,
          reason: `stop-word "${w}"`,
        };
      }
    }
  }

  const isTrusted = Boolean(member?.trusted);

  // 3. Untrusted newcomer checks
  if (!isTrusted) {
    // Display name spam check (e.g. "🔥 LINK IN BIO" commenting "Nice!")
    const nameCheck = isSuspiciousDisplayName(msg.from, settings);
    if (nameCheck.suspicious) {
      return {
        violation: true,
        action: 'ban_spam',
        reasonKey: 'profileSpam',
        reason: nameCheck.reason,
      };
    }

    // Foreign external_reply (quoting a spam channel post!)
    if (settings.blockForwardsNewbies && hasForeignExternalReply(msg)) {
      return {
        violation: true,
        action: 'delete_hint',
        reasonKey: 'externalReply',
        reason: 'quotes from external channels are not allowed for new members',
      };
    }

    // Inline bot / promo buttons from untrusted newcomer
    if (settings.blockLinksNewbies && hasInlineBotPromo(msg)) {
      return {
        violation: true,
        action: 'delete_hint',
        reasonKey: 'inlineBot',
        reason: 'inline bots and promo buttons are not allowed for new members',
      };
    }

    if (settings.blockForwardsNewbies && hasForward(msg)) {
      return {
        violation: true,
        action: 'delete_hint',
        reasonKey: 'forwards',
        reason: 'forwards are not allowed for new members',
      };
    }

    if (settings.mediaQuarantineNewbies && hasRestrictedMedia(msg)) {
      return {
        violation: true,
        action: 'delete_hint',
        reasonKey: 'media',
        reason: 'media, stickers, polls, and stories are restricted for new members',
      };
    }

    if (settings.blockLinksNewbies && hasDisallowedLink(msg, rawText, settings)) {
      return {
        violation: true,
        action: 'delete_hint',
        reasonKey: 'links',
        reason: 'external links are not allowed for new members',
      };
    }

    if (matchesBuiltinSpam(rawText)) {
      return {
        violation: true,
        action: 'ban_spam',
        reasonKey: 'spam',
        reason: 'spam pattern detected',
      };
    }
  }

  return { violation: false };
}
