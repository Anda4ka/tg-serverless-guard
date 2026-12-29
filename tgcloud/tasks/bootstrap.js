import { api } from 'sdk';
import { MINI_APP_URL, OWNER_IDS } from '../lib/config.js';

export default async function () {
  const result = { commands: null, menuButtons: [] };

  const cmds = [
    { command: 'settings', description: 'Settings & Mini App Dashboard', is_ephemeral: true },
    { command: 'raid', description: 'Anti-raid mode (/raid 30m | off)', is_ephemeral: true },
    { command: 'stats', description: '7-day moderation stats', is_ephemeral: true },
    { command: 'rules', description: 'Chat rules (private reply)', is_ephemeral: true },
    { command: 'ban', description: 'Ban user (reply or user_id)' },
    { command: 'mute', description: 'Mute user (e.g. /mute 1h)' },
    { command: 'warn', description: 'Warn user' },
    { command: 'voteban', description: 'Community spammer voteban' },
    { command: 'words', description: 'Stop-words list', is_ephemeral: true },
    { command: 'domains', description: 'Custom domain whitelist/blocklist', is_ephemeral: true },
    { command: 'triggers', description: 'FAQ triggers', is_ephemeral: true },
    { command: 'help', description: 'All moderator commands', is_ephemeral: true },
  ];

  try {
    await api.setMyCommands({ commands: cmds });
    result.commands = 'ok (ephemeral)';
  } catch (_) {
    await api.setMyCommands({
      commands: cmds.map(({ command, description }) => ({ command, description })),
    });
    result.commands = 'ok (standard)';
  }

  if (MINI_APP_URL) {
    for (const ownerId of OWNER_IDS) {
      try {
        await api.setChatMenuButton({
          chat_id: ownerId,
          menu_button: {
            type: 'web_app',
            text: '🛡️ Admin',
            web_app: { url: MINI_APP_URL },
          },
        });
        result.menuButtons.push({ ownerId, ok: true });
      } catch (e) {
        result.menuButtons.push({ ownerId, ok: false, error: e?.description || e?.message });
      }
    }
  }

  return result;
}
