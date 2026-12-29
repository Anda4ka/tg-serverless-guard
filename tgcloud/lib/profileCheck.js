import { api, cache } from 'sdk';
import { normalizeText, isAllowedUrl } from './antispam.js';

const BIO_SPAM_PATTERNS = [
  /(?:18\+|onlyfans|онлифанс|слив\w*|интим\w*|порно|эскорт|вирт\b|нюдс|nudes|nsfw)/i,
  /(?:арбитраж\s+крипт|p2p\s+связк|пассивн\w*\s+доход|быстр\w*\s+заработ|заработ\w*\s+от\s+\d|доход\s+от\s+\d|удален\w*\s+заработ|без\s+вложен)/i,
  /(?:казино|фрибет|слоты|ставк\w*\s+на\s+спорт|промокод\s+на\s+бонус)/i,
  /(?:обнал|дропы|пробив\s+по|накрутк\w*\s+подписчик)/i,
  /(?:crypto\s+signals|guaranteed\s+profit|dm\s+for\s+promo|earn\s+\$\d+|free\s+airdrop)/i,
];

function extractUrls(text) {
  const out = [];
  const re = /(?:https?:\/\/|t\.me\/|telegram\.me\/)[^\s<>()]+/gi;
  let m;
  while ((m = re.exec(text || '')) !== null) {
    out.push(m[0].replace(/[.,!?;:)\]]+$/, ''));
  }
  return out;
}

export async function inspectUserProfile(userId, settings) {
  if (!userId || !settings?.profileCheckEnabled) {
    return { suspicious: false };
  }

  const cacheKey = `prof:${userId}`;
  const cached = await cache.get(cacheKey);
  if (cached !== null) return cached;

  let result = { suspicious: false, severity: 'none', reason: '', details: '' };

  try {
    const info = await api.getChat({ chat_id: userId });
    const bio = String(info?.bio || '').trim();
    const pChat = info?.personal_chat || null;
    const pTitle = String(pChat?.title || '').trim();
    const pUsername = String(pChat?.username || '').trim();

    let pDesc = '';
    if (pChat?.id) {
      try {
        const ch = await api.getChat({ chat_id: pChat.id });
        pDesc = String(ch?.description || '').trim();
      } catch (_) {}
    }

    const combinedRaw = [bio, pTitle, pDesc].filter(Boolean).join(' | ');
    const combinedNorm = normalizeText(combinedRaw);

    if (combinedRaw) {
      // 1. Check stop-words in bio / personal channel
      if (Array.isArray(settings.stopWords)) {
        for (const w of settings.stopWords) {
          const nw = normalizeText(w);
          if (nw && combinedNorm.includes(nw)) {
            result = {
              suspicious: true,
              severity: 'high',
              reason: `stop-word "${w}" in profile bio/channel`,
              details: combinedRaw.slice(0, 220),
            };
            break;
          }
        }
      }

      // 2. Check high-confidence bio/channel spam patterns
      if (!result.suspicious) {
        for (const re of BIO_SPAM_PATTERNS) {
          if (re.test(combinedRaw)) {
            result = {
              suspicious: true,
              severity: 'high',
              reason: 'spam/NSFW/scam in profile bio or personal channel',
              details: combinedRaw.slice(0, 220),
            };
            break;
          }
        }
      }

      // 3. Check sketchy invite/unknown links inside bio or personal channel description
      if (!result.suspicious) {
        const urls = extractUrls(combinedRaw);
        for (const u of urls) {
          if (!isAllowedUrl(u, settings)) {
            result = {
              suspicious: true,
              severity: 'review',
              reason: `suspicious link in profile (${u.slice(0, 50)})`,
              details: combinedRaw.slice(0, 220),
            };
            break;
          }
        }
      }

      // 4. Flag if bio has personal channel with obvious promo wording
      if (!result.suspicious && pUsername && /(?:casino|bet|porn|xxx|sex|crypto_pump|airdrop|earn)/i.test(pUsername)) {
        result = {
          suspicious: true,
          severity: 'high',
          reason: `spam personal channel (@${pUsername})`,
          details: combinedRaw.slice(0, 220),
        };
      }
    }
  } catch (e) {
    // getChat for user may fail if privacy/never interacted; fail-open safely
    console.warn('inspectUserProfile getChat skipped', { userId, err: e?.message });
  }

  await cache.set(cacheKey, result, { ttl: 43200 }); // 12h cache
  return result;
}
