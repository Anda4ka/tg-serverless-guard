import { fetch, kv, cache } from 'sdk';

export const KILO_ENDPOINT = 'https://api.kilo.ai/api/gateway/chat/completions';
export const KILO_FALLBACK_MODELS = [
  'upstage/solar-mini-4-5-free',
  'particle-ai/particle-1:free',
  'kilo-auto/free',
];

export function providerNeedsKey(provider) {
  return String(provider || 'kilo') !== 'kilo';
}

// Keys are stored per provider so a key is never sent to a provider it was not saved for.
function aiKeyName(chatId, provider) {
  return `ai_key:${chatId}:${provider}`;
}

// Before per-provider storage there was one `ai_key:<chatId>` entry with no provider recorded.
// It is only reused for the provider its format identifies.
export function legacyKeyProvider(apiKey) {
  const key = String(apiKey || '');
  if (key.startsWith('sk-or-')) return 'openrouter';
  if (key.startsWith('AIza')) return 'gemini';
  if (key.startsWith('sk-')) return 'openai';
  return '';
}

export async function getAiKey(chatId, provider) {
  if (!providerNeedsKey(provider)) return '';
  try {
    const own = await kv.get(aiKeyName(chatId, provider));
    if (own) return own;
    const legacy = await kv.get(`ai_key:${chatId}`);
    return legacy && legacyKeyProvider(legacy) === provider ? legacy : '';
  } catch (_) {
    return '';
  }
}

export async function setAiKey(chatId, provider, apiKey) {
  if (!providerNeedsKey(provider)) return false;
  const legacy = await kv.get(`ai_key:${chatId}`);
  if (legacy && legacyKeyProvider(legacy) === provider) {
    await kv.delete(`ai_key:${chatId}`);
  }
  const clean = String(apiKey || '').trim();
  if (!clean) {
    await kv.delete(aiKeyName(chatId, provider));
    return false;
  }
  await kv.set(aiKeyName(chatId, provider), clean);
  return true;
}

const SYSTEM_PROMPT = `You are a strict Telegram group anti-spam classifier for a tech & AI public channel chat (Russian & English).
You receive the author's display name and message text.
Classify whether this is unsolicited SPAM / SCAM.
SPAM includes: crypto/investment/p2p/arbitrage shilling, "DM me for work/income", adult/18+/OnlyFans/profile-bio bait (including bait in the author's display name), unsolicited promotion of channels/courses/services/bots/casinos, phishing/airdrops/wallet drainers.
NOT SPAM: normal discussion, questions, jokes, criticism, tech/AI talk, mentioning Telegram bots, sharing docs/code/GitHub/YouTube, short greetings ("привет", "круто", "thanks").
Respond ONLY with raw JSON without markdown: {"spam": true|false, "confidence": 0.0-1.0, "reason": "short reason in English"}`;

function parseVerdict(rawText) {
  if (!rawText) return null;
  const cleaned = String(rawText).trim().replace(/^```(?:json)?/i, '').replace(/```$/, '').trim();
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start === -1 || end === -1 || end <= start) return null;
  try {
    const obj = JSON.parse(cleaned.slice(start, end + 1));
    if (typeof obj.spam !== 'boolean') return null;
    const confidence = Number(obj.confidence ?? 0);
    return {
      spam: obj.spam,
      confidence: Number.isFinite(confidence) ? confidence : 0,
      reason: String(obj.reason || 'AI spam filter').slice(0, 120),
    };
  } catch (_) {
    return null;
  }
}

async function checkAiRateLimit(chatId, provider) {
  try {
    const minCount = await cache.incr(`airl:m:${chatId}`, 1, { ttl: 60 });
    if (minCount > 20) return false;
    if (provider === 'kilo') {
      const hrCount = await cache.incr(`airl:h:${chatId}`, 1, { ttl: 3600 });
      if (hrCount > 160) return false;
    }
  } catch (_) {}
  return true;
}

async function callOpenAiCompat(endpoint, model, payloadText, apiKey = '', extraHeaders = {}) {
  const headers = {
    'Content-Type': 'application/json',
    ...extraHeaders,
  };
  if (apiKey) {
    headers.Authorization = `Bearer ${apiKey}`;
  }

  const res = await fetch(endpoint, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      model,
      temperature: 0,
      max_tokens: 512,
      messages: [
        { role: 'system', content: SYSTEM_PROMPT },
        { role: 'user', content: payloadText.slice(0, 1600) },
      ],
    }),
  });
  if (!res.ok) return null;
  const data = await res.json();
  const out = data?.choices?.[0]?.message?.content || '';
  return parseVerdict(out);
}

export async function classifyWithAI(chatId, text, settings, { userName = '' } = {}) {
  if (!settings?.aiSpamEnabled) return { spam: false };
  const cleanText = String(text || '').trim();
  const cleanName = String(userName || '').trim();
  if (cleanText.length < 12 && cleanName.length < 12) return { spam: false };

  const provider = settings.aiProvider || 'kilo';
  const apiKey = await getAiKey(chatId, provider);

  if (providerNeedsKey(provider) && !apiKey) {
    return { spam: false };
  }

  // Protect Kilo free quota during traffic bursts
  if (!(await checkAiRateLimit(chatId, provider))) {
    console.warn('AI rate limit reached, skipping AI check', { chatId, provider });
    return { spam: false };
  }

  const payloadText = cleanName
    ? `Author name: ${cleanName}\nMessage: ${cleanText}`
    : cleanText;

  try {
    if (provider === 'kilo') {
      const preferred = settings.aiModel || KILO_FALLBACK_MODELS[0];
      const chain = [preferred, ...KILO_FALLBACK_MODELS.filter((m) => m !== preferred)];
      for (const m of chain) {
        try {
          const verdict = await callOpenAiCompat(KILO_ENDPOINT, m, payloadText);
          if (verdict) {
            if (verdict.spam && verdict.confidence >= 0.85) {
              return { ...verdict, model: m };
            }
            return { spam: false, model: m };
          }
        } catch (e) {
          console.warn('Kilo model failed, trying fallback', { m, err: e?.message });
        }
      }
      return { spam: false };
    }

    const model = settings.aiModel || (
      provider === 'gemini'
        ? 'gemini-2.5-flash-lite'
        : provider === 'openai'
          ? 'gpt-4o-mini'
          : 'google/gemini-2.5-flash-lite'
    );

    if (provider === 'gemini') {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
          contents: [{ role: 'user', parts: [{ text: payloadText.slice(0, 1600) }] }],
          generationConfig: {
            temperature: 0,
            maxOutputTokens: 200,
            responseMimeType: 'application/json',
          },
        }),
      });
      if (!res.ok) return { spam: false };
      const data = await res.json();
      const out = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
      const verdict = parseVerdict(out);
      if (verdict && verdict.spam && verdict.confidence >= 0.85) {
        return { ...verdict, model };
      }
      return { spam: false };
    }

    const endpoint = provider === 'openai'
      ? 'https://api.openai.com/v1/chat/completions'
      : 'https://openrouter.ai/api/v1/chat/completions';

    const extraHeaders = provider === 'openrouter'
      ? { 'HTTP-Referer': 'https://github.com/Anda4ka/tg-serverless-guard', 'X-Title': 'TG Serverless Guard' }
      : {};

    const verdict = await callOpenAiCompat(endpoint, model, payloadText, apiKey, extraHeaders);
    if (verdict && verdict.spam && verdict.confidence >= 0.85) {
      return { ...verdict, model };
    }
    return { spam: false };
  } catch (e) {
    console.warn('classifyWithAI failed', e?.message);
    return { spam: false };
  }
}
