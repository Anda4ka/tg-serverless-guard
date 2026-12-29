import { db } from 'sdk';
import { eq } from 'sdk/db';
import { votebans } from '../schema.js';
import { safeDeleteMessage } from '../lib/settings.js';

export default async function (input) {
  const vbId = Number(input?.vbId);
  if (!vbId) return;

  const row = await db.select().from(votebans).where(eq(votebans.id, vbId)).get();
  if (!row || row.status !== 'open') return;

  await db.update(votebans).set({ status: 'expired' }).where(eq(votebans.id, vbId)).run();
  if (row.pollMessageId) {
    await safeDeleteMessage(row.chatId, row.pollMessageId);
  }
}
