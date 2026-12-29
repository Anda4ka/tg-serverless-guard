import { db, cache } from 'sdk';
import { eq, and, asc } from 'sdk/db';
import { triggers } from '../schema.js';
import { sendPrivateInChat } from './settings.js';
import { detectLang } from './i18n.js';

export async function listTriggers(chatId) {
  return db
    .select()
    .from(triggers)
    .where(eq(triggers.chatId, chatId))
    .orderBy(asc(triggers.id))
    .all();
}

export async function addTrigger(chatId, keyword, replyRu, replyEn = '') {
  const kw = String(keyword || '').trim().toLowerCase();
  const ru = String(replyRu || '').trim();
  const en = String(replyEn || '').trim();
  if (!kw || !ru) return null;

  const rows = await db
    .insert(triggers)
    .values({
      chatId,
      keyword: kw,
      replyRu: ru,
      replyEn: en,
      enabled: true,
    })
    .returning();
  return rows[0] || null;
}

export async function deleteTrigger(chatId, id) {
  await db
    .delete(triggers)
    .where(and(eq(triggers.chatId, chatId), eq(triggers.id, Number(id))))
    .run();
}

export async function toggleTrigger(chatId, id, enabled) {
  await db
    .update(triggers)
    .set({ enabled: Boolean(enabled) })
    .where(and(eq(triggers.chatId, chatId), eq(triggers.id, Number(id))))
    .run();
}

export async function checkAndRunTriggers(msg, settings) {
  const text = (msg.text || '').trim();
  if (!text || text.startsWith('/')) return false;

  const chatId = msg.chat.id;
  const userId = msg.from?.id || 0;
  const list = await listTriggers(chatId);
  if (!list.length) return false;

  const lower = text.toLowerCase();
  for (const trig of list) {
    if (!trig.enabled) continue;
    const kw = String(trig.keyword || '').trim().toLowerCase();
    if (!kw) continue;

    const aliases = kw.split(',').map((s) => s.trim()).filter(Boolean);
    const matched = aliases.some((a) => lower.includes(a));
    if (!matched) continue;

    const cdKey = `trigcd:${chatId}:${trig.id}:${userId}`;
    const ok = await cache.add(cdKey, 1, { ttl: 45 });
    if (!ok) return false;

    const lang = detectLang(msg.from, text, settings.autoLangEnabled);
    const replyText = lang === 'en' && trig.replyEn ? trig.replyEn : trig.replyRu;

    await sendPrivateInChat(chatId, userId, replyText, 60);
    return true;
  }
  return false;
}
