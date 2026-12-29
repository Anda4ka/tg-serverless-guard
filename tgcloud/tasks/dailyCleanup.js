import { db } from 'sdk';
import { lt, and, ne } from 'sdk/db';
import { modLogs, captchas, votebans } from '../schema.js';
import { nowSec } from '../lib/config.js';

export default async function () {
  const now = nowSec();
  const logsCutoff = now - 30 * 86400; // keep 30 days of logs
  const captchaCutoff = now - 3600; // expired over 1h ago
  const votebanCutoff = now - 7 * 86400; // closed over 7d ago

  const [delLogs, delCaptchas, delVotebans] = await Promise.all([
    db.delete(modLogs).where(lt(modLogs.createdAt, logsCutoff)).run(),
    db.delete(captchas).where(lt(captchas.expiresAt, captchaCutoff)).run(),
    db.delete(votebans).where(and(ne(votebans.status, 'open'), lt(votebans.createdAt, votebanCutoff))).run(),
  ]);

  console.info('dailyCleanup complete', {
    logsRemoved: delLogs?.rowsAffected || 0,
    captchasRemoved: delCaptchas?.rowsAffected || 0,
    votebansRemoved: delVotebans?.rowsAffected || 0,
  });
}
