import { api } from 'sdk';
import { handleCaptchaCallback } from '../lib/captcha.js';
import { handleSettingsCallback } from '../lib/ui.js';
import { handleVotebanCallback } from '../lib/commands.js';
import { handleModCallback } from '../lib/notify.js';

export default async function (cb) {
  if (!cb || !cb.data) return;

  const parts = String(cb.data).split(':');
  const prefix = parts[0];

  try {
    if (prefix === 'cap' && parts.length === 3) {
      await handleCaptchaCallback(cb, parts[1], parts[2]);
      return;
    }

    if (prefix === 'st' && parts.length === 3) {
      await handleSettingsCallback(cb, parts[1], parts[2]);
      return;
    }

    if (prefix === 'vb' && parts.length === 3) {
      await handleVotebanCallback(cb, parts[1], parts[2]);
      return;
    }

    if (prefix === 'mod' && parts.length === 4) {
      await handleModCallback(cb, parts[1], parts[2], parts[3]);
      return;
    }

    await api.answerCallbackQuery({ callback_query_id: cb.id });
  } catch (e) {
    console.error('callback_query error', e);
    try {
      await api.answerCallbackQuery({ callback_query_id: cb.id, text: 'An error occurred.' });
    } catch (_) {}
  }
}
