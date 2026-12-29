import { db, api, tasks } from 'sdk';
import { eq } from 'sdk/db';
import { votebans } from '../schema.js';
import {
  getPrimaryGroupId,
  nowSec,
  formatUser,
  escapeHtml,
} from './config.js';
import {
  getChatSettings,
  updateChatSettings,
  getMember,
  upsertMember,
  logModAction,
  getStats7d,
  safeDeleteMessage,
  sendTempMessage,
  sendPrivateInChat,
  getDefaultChatPermissions,
} from './settings.js';
import { isChatAdmin, isMessageFromAdmin, getBotUsername } from './permissions.js';
import { buildSettingsView } from './ui.js';
import { listTriggers, addTrigger, deleteTrigger } from './triggers.js';
import { setAiKey, getAiKey } from './aiSpam.js';

function parseDurationSec(token) {
  if (!token) return null;
  const m = /^(\d+)([mhdмчд])?$/i.exec(token.trim());
  if (!m) return null;
  const n = Number(m[1]);
  const unit = (m[2] || 'm').toLowerCase();
  if (unit === 'm' || unit === 'м') return n * 60;
  if (unit === 'h' || unit === 'ч') return n * 3600;
  if (unit === 'd' || unit === 'д') return n * 86400;
  return n * 60;
}

function formatDuration(sec) {
  if (sec >= 86400 && sec % 86400 === 0) return `${sec / 86400} д.`;
  if (sec >= 3600 && sec % 3600 === 0) return `${sec / 3600} ч.`;
  return `${Math.max(1, Math.round(sec / 60))} мин.`;
}

function cleanDomain(raw) {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/^www\./, '')
    .replace(/\/.*$/, '')
    .replace(/:\d+$/, '')
    .replace(/\.$/, '');
}

function resolveTarget(msg, args) {
  if (msg.reply_to_message?.from) {
    return {
      user: msg.reply_to_message.from,
      userId: msg.reply_to_message.from.id,
      replyMsgId: msg.reply_to_message.message_id,
      restArgs: args,
    };
  }
  if (args[0] && /^\d{5,}$/.test(args[0])) {
    const id = Number(args[0]);
    return {
      user: { id, first_name: `ID ${id}` },
      userId: id,
      replyMsgId: 0,
      restArgs: args.slice(1),
    };
  }
  return null;
}

function buildHelpText() {
  return (
    `🛡️ <b>Команды модератора</b>\n\n` +
    `<b>Модерация (реплаем в чате или по ID из ЛС):</b>\n` +
    `• <code>/ban [причина]</code> | <code>/unban &lt;id&gt;</code>\n` +
    `• <code>/mute [10m|1h|1d]</code> | <code>/unmute</code>\n` +
    `• <code>/warn [причина]</code> | <code>/unwarn</code>\n` +
    `• <code>/trust</code> / <code>/untrust</code> — доверие\n` +
    `• <code>/del</code> — тихо удалить сообщение\n` +
    `• <code>/raid [30m|off]</code> — режим анти-рейда\n\n` +
    `<b>Списки, триггеры, ИИ (работают и в ЛС!):</b>\n` +
    `• <code>/settings</code> — настройки + Mini App Админка\n` +
    `• <code>/words</code>, <code>/addword</code>, <code>/delword</code> — стоп-слова\n` +
    `• <code>/domains</code>, <code>/allowdomain</code>, <code>/blockdomain</code> — свои домены\n` +
    `• <code>/triggers</code>, <code>/addtrigger ключ | RU | EN</code>, <code>/deltrigger id</code>\n` +
    `• <code>/rules</code>, <code>/setrules текст</code> — правила чата\n` +
    `• <code>/welcome текст</code> (<code>off</code> выкл.)\n` +
    `• <code>/setai openrouter|gemini|openai KEY [model]</code>\n` +
    `• <code>/stats</code> — сводка за 7 дней\n\n` +
    `<b>Участникам:</b> <code>/voteban</code> (реплаем), <code>/rules</code>`
  );
}

async function execSharedAdminConfig(cmd, args, targetChatId, replyFn) {
  if (cmd === '/stats') {
    const stats = await getStats7d(targetChatId);
    const bans = (stats.ban || 0) + (stats.cas_ban || 0) + (stats.voteban || 0) + (stats.ban_spam || 0);
    const dels = (stats.delete || 0) + (stats.delete_hint || 0) + (stats.delete_warn || 0);
    await replyFn(
      `📊 <b>Статистика модерации за 7 дней:</b>\n` +
      `• Банов: <b>${bans}</b> (CAS/LoLs: ${stats.cas_ban || 0}, спам: ${stats.ban_spam || 0})\n` +
      `• Мутов: <b>${stats.mute || 0}</b> | Варнов: <b>${stats.warn || 0}</b>\n` +
      `• Удалено нарушений: <b>${dels}</b>\n` +
      `• Капча: <b>${stats.captcha_pass || 0}</b> ✅ / <b>${stats.captcha_fail || 0}</b> ❌`
    );
    return true;
  }

  if (cmd === '/raid') {
    const arg = (args[0] || '').toLowerCase();
    if (arg === 'off' || arg === '0' || arg === 'выкл') {
      await updateChatSettings(targetChatId, { raidModeUntil: 0 });
      await replyFn('🟢 Режим анти-рейда выключен.');
      return true;
    }
    const dur = parseDurationSec(arg) || 1800;
    const clamped = Math.max(60, Math.min(86400, dur));
    await updateChatSettings(targetChatId, { raidModeUntil: nowSec() + clamped });
    await replyFn(`🚨 Режим анти-рейда включён на <b>${formatDuration(clamped)}</b> (новички на паузе, новые входы отклоняются).`);
    return true;
  }

  if (cmd === '/words') {
    const s = await getChatSettings(targetChatId);
    const list = s.stopWords || [];
    const txt = list.length
      ? `🚫 <b>Стоп-слова (${list.length}):</b>\n` + list.map((w) => `• <code>${escapeHtml(w)}</code>`).join('\n')
      : '🚫 Список стоп-слов пуст. Добавить: <code>/addword фраза</code>';
    await replyFn(txt);
    return true;
  }

  if (cmd === '/addword') {
    const phrase = args.join(' ').trim();
    if (!phrase) {
      await replyFn('Использование: <code>/addword фраза</code>');
      return true;
    }
    const s = await getChatSettings(targetChatId);
    const list = [...(s.stopWords || [])];
    if (!list.some((w) => w.toLowerCase() === phrase.toLowerCase())) {
      list.push(phrase);
      await updateChatSettings(targetChatId, { stopWords: list });
    }
    await replyFn(`✅ Добавлено стоп-слово: <code>${escapeHtml(phrase)}</code>`);
    return true;
  }

  if (cmd === '/delword') {
    const phrase = args.join(' ').trim();
    if (!phrase) {
      await replyFn('Использование: <code>/delword фраза</code>');
      return true;
    }
    const s = await getChatSettings(targetChatId);
    const list = (s.stopWords || []).filter((w) => w.toLowerCase() !== phrase.toLowerCase());
    await updateChatSettings(targetChatId, { stopWords: list });
    await replyFn(`🗑️ Удалено стоп-слово: <code>${escapeHtml(phrase)}</code>`);
    return true;
  }

  if (cmd === '/domains') {
    const s = await getChatSettings(targetChatId);
    const allow = s.allowedDomainsExtra || [];
    const block = s.blockedDomainsExtra || [];
    const txt =
      `🌐 <b>Свои домены</b> (плюс встроенный Топ-493):\n\n` +
      `✅ <b>Разрешённые (${allow.length}):</b>\n` +
      (allow.length ? allow.map((d) => `• <code>${escapeHtml(d)}</code>`).join('\n') : '<i>пусто</i>') +
      `\n\n🚫 <b>Заблокированные (${block.length}):</b>\n` +
      (block.length ? block.map((d) => `• <code>${escapeHtml(d)}</code>`).join('\n') : '<i>пусто</i>') +
      `\n\nКоманды: <code>/allowdomain site.com</code>, <code>/blockdomain bad.xyz</code>`;
    await replyFn(txt);
    return true;
  }

  if (cmd === '/allowdomain') {
    const d = cleanDomain(args[0]);
    if (!d || !d.includes('.')) {
      await replyFn('Использование: <code>/allowdomain example.com</code>');
      return true;
    }
    const s = await getChatSettings(targetChatId);
    const allow = [...(s.allowedDomainsExtra || [])];
    const block = (s.blockedDomainsExtra || []).filter((x) => x !== d);
    if (!allow.includes(d)) allow.push(d);
    await updateChatSettings(targetChatId, { allowedDomainsExtra: allow, blockedDomainsExtra: block });
    await replyFn(`✅ Домен <code>${escapeHtml(d)}</code> разрешён для новичков.`);
    return true;
  }

  if (cmd === '/blockdomain') {
    const d = cleanDomain(args[0]);
    if (!d || !d.includes('.')) {
      await replyFn('Использование: <code>/blockdomain badsite.xyz</code>');
      return true;
    }
    const s = await getChatSettings(targetChatId);
    const allow = (s.allowedDomainsExtra || []).filter((x) => x !== d);
    const block = [...(s.blockedDomainsExtra || [])];
    if (!block.includes(d)) block.push(d);
    await updateChatSettings(targetChatId, { allowedDomainsExtra: allow, blockedDomainsExtra: block });
    await replyFn(`🚫 Домен <code>${escapeHtml(d)}</code> заблокирован для новичков.`);
    return true;
  }

  if (cmd === '/triggers') {
    const list = await listTriggers(targetChatId);
    if (!list.length) {
      await replyFn('⚡ Триггеров пока нет.\nДобавить: <code>/addtrigger ключ1, ключ2 | Ответ RU | Reply EN</code>');
      return true;
    }
    const lines = list.map((tr) =>
      `• <b>#${tr.id}</b> ${tr.enabled ? '✅' : '❌'} <code>${escapeHtml(tr.keyword)}</code> → ${escapeHtml(tr.replyRu.slice(0, 60))}`
    );
    await replyFn(`⚡ <b>FAQ-триггеры (${list.length}):</b>\n` + lines.join('\n') + `\n\nУдалить: <code>/deltrigger ID</code>`);
    return true;
  }

  if (cmd === '/addtrigger') {
    const raw = args.join(' ');
    const parts = raw.split('|').map((p) => p.trim());
    if (parts.length < 2 || !parts[0] || !parts[1]) {
      await replyFn('Формат: <code>/addtrigger ключевое слово | Ответ на русском | Optional English reply</code>');
      return true;
    }
    const created = await addTrigger(targetChatId, parts[0], parts[1], parts[2] || '');
    await replyFn(`✅ Триггер <b>#${created?.id}</b> добавлен для: <code>${escapeHtml(parts[0])}</code>`);
    return true;
  }

  if (cmd === '/deltrigger') {
    const id = Number(args[0]);
    if (!id) {
      await replyFn('Использование: <code>/deltrigger ID</code> (посмотри ID в <code>/triggers</code>)');
      return true;
    }
    await deleteTrigger(targetChatId, id);
    await replyFn(`🗑️ Триггер <b>#${id}</b> удалён.`);
    return true;
  }

  if (cmd === '/welcome') {
    const val = args.join(' ').trim();
    if (!val || val.toLowerCase() === 'off' || val === '-') {
      await updateChatSettings(targetChatId, { welcomeText: '' });
      await replyFn('🔇 Приветствие после капчи выключено.');
    } else {
      await updateChatSettings(targetChatId, { welcomeText: val });
      await replyFn('✅ Приветствие обновлено. Используй <code>{user}</code> для упоминания.');
    }
    return true;
  }

  if (cmd === '/setrules') {
    const val = args.join(' ').trim();
    if (!val) {
      await replyFn('Использование: <code>/setrules текст правил</code>');
      return true;
    }
    await updateChatSettings(targetChatId, { rulesText: val });
    await replyFn('✅ Правила чата обновлены (проверь командой <code>/rules</code>).');
    return true;
  }

  if (cmd === '/setai') {
    const provider = (args[0] || '').toLowerCase();
    if (provider === 'off') {
      await updateChatSettings(targetChatId, { aiSpamEnabled: false });
      await replyFn('❌ ИИ-фильтр выключен.');
      return true;
    }
    if (provider === 'kilo') {
      const model = args[1] || 'upstage/solar-mini-4-5-free';
      await updateChatSettings(targetChatId, {
        aiProvider: 'kilo',
        aiModel: model,
        aiSpamEnabled: true,
      });
      await replyFn(`🤖 ИИ-антиспам на <b>Kilo Gateway ($0 без ключа)</b> включён!\nМодель: <code>${escapeHtml(model)}</code> (+ авто-фолбек).`);
      return true;
    }
    if (!['openrouter', 'gemini', 'openai'].includes(provider) || !args[1]) {
      const s = await getChatSettings(targetChatId);
      const hasKey = Boolean(await getAiKey(targetChatId));
      await replyFn(
        `🤖 <b>ИИ-антиспам</b> (${s.aiSpamEnabled ? '✅ вкл' : '❌ выкл'}, провайдер: <code>${s.aiProvider}</code>, модель: <code>${s.aiModel}</code>, ключ: ${s.aiProvider === 'kilo' ? 'не нужен ($0)' : (hasKey ? 'есть' : 'нет')})\n\n` +
        `Команды:\n<code>/setai kilo [модель]</code> — бесплатно без ключа\n<code>/setai openrouter ВАШ_КЛЮЧ [модель]</code>\n<code>/setai gemini ВАШ_КЛЮЧ [модель]</code>\n<code>/setai off</code>`
      );
      return true;
    }
    const key = args[1];
    const defaultModel = provider === 'gemini'
      ? 'gemini-2.5-flash-lite'
      : provider === 'openai'
        ? 'gpt-4o-mini'
        : 'google/gemini-2.5-flash-lite';
    const model = args[2] || defaultModel;
    await setAiKey(targetChatId, key);
    await updateChatSettings(targetChatId, {
      aiProvider: provider,
      aiModel: model,
      aiSpamEnabled: true,
    });
    await replyFn(`🤖 ИИ-антиспам включён!\nПровайдер: <code>${provider}</code>\nМодель: <code>${escapeHtml(model)}</code>`);
    return true;
  }

  return false;
}

export async function handlePrivateCommand(msg) {
  const text = (msg.text || '').trim();
  const [rawCmd, ...args] = text.split(/\s+/);
  const cmd = rawCmd.split('@')[0].toLowerCase();
  const userId = msg.from?.id;

  if (cmd === '/start') {
    const payload = args[0] || '';
    if (payload.startsWith('settings_')) {
      const targetChatId = Number(payload.slice('settings_'.length));
      if (targetChatId && await isChatAdmin(targetChatId, userId)) {
        const view = await buildSettingsView(targetChatId);
        await api.sendMessage({
          chat_id: msg.chat.id,
          text: view.text,
          parse_mode: 'HTML',
          reply_markup: view.reply_markup,
        });
        return true;
      }
      await api.sendMessage({
        chat_id: msg.chat.id,
        text: '⛔ Настройки доступны только администраторам этого чата.',
      });
      return true;
    }

    const primaryGroupId = await getPrimaryGroupId();
    const isAdmin = await isChatAdmin(primaryGroupId, userId);
    if (isAdmin) {
      const view = await buildSettingsView(primaryGroupId);
      await api.sendMessage({
        chat_id: msg.chat.id,
        text: view.text,
        parse_mode: 'HTML',
        reply_markup: view.reply_markup,
      });
      return true;
    }

    await api.sendMessage({
      chat_id: msg.chat.id,
      text: '🛡️ Это личный бот-модератор чата. Если ты администратор, открой /settings.',
    });
    return true;
  }

  if (cmd === '/settings') {
    const defaultGroupId = await getPrimaryGroupId();
    const targetChatId = args[0] && /^-?\d+$/.test(args[0]) ? Number(args[0]) : defaultGroupId;
    const isAdmin = await isChatAdmin(targetChatId, userId);
    if (!isAdmin) {
      await api.sendMessage({
        chat_id: msg.chat.id,
        text: '⛔ Нет прав администратора в целевом чате.',
      });
      return true;
    }
    const view = await buildSettingsView(targetChatId);
    await api.sendMessage({
      chat_id: msg.chat.id,
      text: view.text,
      parse_mode: 'HTML',
      reply_markup: view.reply_markup,
    });
    return true;
  }

  if (cmd === '/id') {
    await api.sendMessage({
      chat_id: msg.chat.id,
      text: `👤 Твой user_id: <code>${userId}</code>`,
      parse_mode: 'HTML',
    });
    return true;
  }

  if (cmd === '/help') {
    await api.sendMessage({
      chat_id: msg.chat.id,
      text: buildHelpText(),
      parse_mode: 'HTML',
    });
    return true;
  }

  if (cmd === '/rules') {
    const targetChatId = await getPrimaryGroupId();
    const s = await getChatSettings(targetChatId);
    await api.sendMessage({ chat_id: msg.chat.id, parse_mode: 'HTML', text: s.rulesText });
    return true;
  }

  const dmAdminCmds = new Set([
    '/stats', '/raid', '/words', '/addword', '/delword',
    '/domains', '/allowdomain', '/blockdomain',
    '/triggers', '/addtrigger', '/deltrigger',
    '/welcome', '/setrules', '/setai',
    '/ban', '/unban', '/mute', '/unmute',
  ]);

  if (dmAdminCmds.has(cmd)) {
    const targetChatId = await getPrimaryGroupId();
    if (!(await isChatAdmin(targetChatId, userId))) {
      await api.sendMessage({ chat_id: msg.chat.id, text: '⛔ Нет прав администратора.' });
      return true;
    }

    const handledShared = await execSharedAdminConfig(cmd, args, targetChatId, async (html) => {
      await api.sendMessage({
        chat_id: msg.chat.id,
        parse_mode: 'HTML',
        disable_web_page_preview: true,
        text: html,
      });
    });
    if (handledShared) return true;

    const targetUid = args[0] && /^\d{5,}$/.test(args[0]) ? Number(args[0]) : 0;
    if (!targetUid) {
      await api.sendMessage({ chat_id: msg.chat.id, parse_mode: 'HTML', text: `Укажи user_id, например: <code>${cmd} 123456789</code>` });
      return true;
    }

    if (cmd === '/ban') {
      const reason = args.slice(1).join(' ').trim();
      try {
        await api.banChatMember({ chat_id: targetChatId, user_id: targetUid });
        await logModAction(targetChatId, targetUid, 'ban', reason || 'бан из ЛС', userId);
        await api.sendMessage({ chat_id: msg.chat.id, parse_mode: 'HTML', text: `🔨 Пользователь <code>${targetUid}</code> забанен в чате.` });
      } catch (e) {
        await api.sendMessage({ chat_id: msg.chat.id, text: `⚠️ Ошибка: ${e?.description || e?.message}` });
      }
      return true;
    }

    if (cmd === '/unban') {
      try {
        await api.unbanChatMember({ chat_id: targetChatId, user_id: targetUid, only_if_banned: true });
        await api.sendMessage({ chat_id: msg.chat.id, parse_mode: 'HTML', text: `✅ Пользователь <code>${targetUid}</code> разбанен.` });
      } catch (e) {
        await api.sendMessage({ chat_id: msg.chat.id, text: `⚠️ Ошибка: ${e?.description || e?.message}` });
      }
      return true;
    }

    if (cmd === '/mute') {
      const dur = parseDurationSec(args[1]) || 3600;
      try {
        await api.restrictChatMember({
          chat_id: targetChatId,
          user_id: targetUid,
          until_date: nowSec() + dur,
          permissions: {
            can_send_messages: false,
            can_send_audios: false,
            can_send_documents: false,
            can_send_photos: false,
            can_send_videos: false,
            can_send_video_notes: false,
            can_send_voice_notes: false,
            can_send_polls: false,
            can_send_other_messages: false,
            can_add_web_page_previews: false,
          },
        });
        await logModAction(targetChatId, targetUid, 'mute', `${formatDuration(dur)} (из ЛС)`, userId);
        await api.sendMessage({ chat_id: msg.chat.id, parse_mode: 'HTML', text: `🔇 Пользователь <code>${targetUid}</code> в муте на ${formatDuration(dur)}.` });
      } catch (e) {
        await api.sendMessage({ chat_id: msg.chat.id, text: `⚠️ Ошибка: ${e?.description || e?.message}` });
      }
      return true;
    }

    if (cmd === '/unmute') {
      try {
        const perms = await getDefaultChatPermissions(targetChatId);
        await api.restrictChatMember({ chat_id: targetChatId, user_id: targetUid, permissions: perms });
        await api.sendMessage({ chat_id: msg.chat.id, parse_mode: 'HTML', text: `🔊 Мут снят с <code>${targetUid}</code>.` });
      } catch (e) {
        await api.sendMessage({ chat_id: msg.chat.id, text: `⚠️ Ошибка: ${e?.description || e?.message}` });
      }
      return true;
    }
  }

  return false;
}

export async function handleGroupCommand(msg) {
  const text = (msg.text || '').trim();
  if (!text.startsWith('/')) return false;

  const parts = text.split(/\s+/);
  const rawCmd = parts[0];
  const args = parts.slice(1);

  const botUsername = await getBotUsername();
  const [cmdName, mentionedBot] = rawCmd.split('@');
  if (mentionedBot && mentionedBot.toLowerCase() !== botUsername.toLowerCase()) {
    return false;
  }

  const cmd = cmdName.toLowerCase();
  const chatId = msg.chat.id;
  const actorId = msg.from?.id || 0;

  if (cmd === '/voteban' || cmd === '/spam') {
    await handleVotebanCommand(msg);
    return true;
  }

  if (cmd === '/rules') {
    const s = await getChatSettings(chatId);
    await safeDeleteMessage(chatId, msg.message_id);
    await sendPrivateInChat(chatId, actorId, s.rulesText, 60);
    return true;
  }

  if (cmd === '/id') {
    const targetId = msg.reply_to_message?.from?.id;
    const reply =
      `💬 Chat ID: <code>${chatId}</code>\n` +
      `👤 Твой ID: <code>${actorId}</code>` +
      (targetId ? `\n🎯 ID автора реплая: <code>${targetId}</code>` : '');
    await safeDeleteMessage(chatId, msg.message_id);
    await sendPrivateInChat(chatId, actorId, reply, 30);
    return true;
  }

  const adminCommands = new Set([
    '/ban', '/unban', '/mute', '/unmute', '/warn', '/unwarn',
    '/trust', '/untrust', '/del', '/settings', '/stats', '/raid',
    '/addword', '/delword', '/words',
    '/domains', '/allowdomain', '/blockdomain',
    '/triggers', '/addtrigger', '/deltrigger',
    '/welcome', '/setrules', '/setai', '/help',
  ]);

  if (!adminCommands.has(cmd)) return false;

  const isAdmin = await isMessageFromAdmin(msg);
  if (!isAdmin) {
    await safeDeleteMessage(chatId, msg.message_id);
    return true;
  }

  // Always delete admin command in public group (especially important for /setai!)
  await safeDeleteMessage(chatId, msg.message_id);

  if (cmd === '/help') {
    await sendPrivateInChat(chatId, actorId, buildHelpText(), 60);
    return true;
  }

  if (cmd === '/settings') {
    const deepLink = `https://t.me/${botUsername}?start=settings_${chatId}`;
    await sendPrivateInChat(chatId, actorId, '⚙️ Открой панель настроек и Mini App админку в личке с ботом:', 45, {
      reply_markup: {
        inline_keyboard: [[{ text: '⚙️ Открыть настройки', url: deepLink }]],
      },
    });
    return true;
  }

  const handledShared = await execSharedAdminConfig(cmd, args, chatId, async (html) => {
    await sendPrivateInChat(chatId, actorId, html, 35);
  });
  if (handledShared) return true;

  if (cmd === '/del') {
    if (msg.reply_to_message?.message_id) {
      await safeDeleteMessage(chatId, msg.reply_to_message.message_id);
      await logModAction(chatId, msg.reply_to_message.from?.id || 0, 'delete', 'ручное /del', actorId);
    }
    return true;
  }

  const target = resolveTarget(msg, args);
  if (!target) {
    await sendTempMessage(chatId, 'Ответь реплаем на сообщение пользователя или укажи его user_id.', 15);
    return true;
  }

  if (cmd !== '/unban' && cmd !== '/unmute' && await isChatAdmin(chatId, target.userId)) {
    await sendTempMessage(chatId, '⛔ Нельзя применить к администратору.', 12);
    return true;
  }

  if (cmd === '/ban') {
    const reason = target.restArgs.join(' ').trim();
    if (target.replyMsgId) await safeDeleteMessage(chatId, target.replyMsgId);
    try {
      await api.banChatMember({ chat_id: chatId, user_id: target.userId, revoke_messages: false });
      await logModAction(chatId, target.userId, 'ban', reason || 'ручной бан', actorId);
      await sendTempMessage(
        chatId,
        `🔨 ${formatUser(target.user)} забанен.` + (reason ? `\nПричина: ${escapeHtml(reason)}` : ''),
        25
      );
    } catch (e) {
      await sendTempMessage(chatId, `⚠️ Не удалось забанить: ${escapeHtml(e?.description || e?.message)}`, 15);
    }
    return true;
  }

  if (cmd === '/unban') {
    try {
      await api.unbanChatMember({ chat_id: chatId, user_id: target.userId, only_if_banned: true });
      await sendTempMessage(chatId, `✅ ${formatUser(target.user)} разбанен.`, 20);
    } catch (e) {
      await sendTempMessage(chatId, `⚠️ Не удалось разбанить: ${escapeHtml(e?.description || e?.message)}`, 15);
    }
    return true;
  }

  if (cmd === '/mute') {
    let dur = parseDurationSec(target.restArgs[0]);
    let reasonArgs = target.restArgs;
    if (dur) {
      reasonArgs = target.restArgs.slice(1);
    } else {
      dur = 3600;
    }
    const reason = reasonArgs.join(' ').trim();
    try {
      await api.restrictChatMember({
        chat_id: chatId,
        user_id: target.userId,
        until_date: nowSec() + dur,
        permissions: {
          can_send_messages: false,
          can_send_audios: false,
          can_send_documents: false,
          can_send_photos: false,
          can_send_videos: false,
          can_send_video_notes: false,
          can_send_voice_notes: false,
          can_send_polls: false,
          can_send_other_messages: false,
          can_add_web_page_previews: false,
        },
      });
      await logModAction(chatId, target.userId, 'mute', `${formatDuration(dur)} ${reason}`.trim(), actorId);
      await sendTempMessage(
        chatId,
        `🔇 ${formatUser(target.user)} в муте на <b>${formatDuration(dur)}</b>.` +
          (reason ? `\nПричина: ${escapeHtml(reason)}` : ''),
        25
      );
    } catch (e) {
      await sendTempMessage(chatId, `⚠️ Не удалось замутить: ${escapeHtml(e?.description || e?.message)}`, 15);
    }
    return true;
  }

  if (cmd === '/unmute') {
    try {
      const perms = await getDefaultChatPermissions(chatId);
      await api.restrictChatMember({
        chat_id: chatId,
        user_id: target.userId,
        permissions: perms,
      });
      await sendTempMessage(chatId, `🔊 Мут снят с ${formatUser(target.user)}.`, 20);
    } catch (e) {
      await sendTempMessage(chatId, `⚠️ Не удалось снять мут: ${escapeHtml(e?.description || e?.message)}`, 15);
    }
    return true;
  }

  if (cmd === '/warn') {
    const reason = target.restArgs.join(' ').trim();
    const s = await getChatSettings(chatId);
    const m = await getMember(chatId, target.userId);
    const nextWarns = (m.warns || 0) + 1;
    await upsertMember(chatId, target.userId, { warns: nextWarns });
    await logModAction(chatId, target.userId, 'warn', reason || `варн ${nextWarns}/${s.maxWarns}`, actorId);

    if (nextWarns >= s.maxWarns) {
      if (target.replyMsgId) await safeDeleteMessage(chatId, target.replyMsgId);
      try {
        await api.banChatMember({ chat_id: chatId, user_id: target.userId });
      } catch (_) {}
      await upsertMember(chatId, target.userId, { warns: 0, trusted: false });
      await logModAction(chatId, target.userId, 'ban', `лимит варнов (${nextWarns}/${s.maxWarns})`, actorId);
      await sendTempMessage(
        chatId,
        `🔨 ${formatUser(target.user)} получил <b>${nextWarns}/${s.maxWarns}</b> предупреждений и забанен.`,
        30
      );
    } else {
      await sendTempMessage(
        chatId,
        `⚠️ ${formatUser(target.user)} получил предупреждение (<b>${nextWarns}/${s.maxWarns}</b>).` +
          (reason ? `\nПричина: ${escapeHtml(reason)}` : ''),
        30
      );
    }
    return true;
  }

  if (cmd === '/unwarn') {
    await upsertMember(chatId, target.userId, { warns: 0 });
    await sendTempMessage(chatId, `✅ Предупреждения ${formatUser(target.user)} сброшены.`, 20);
    return true;
  }

  if (cmd === '/trust') {
    const s = await getChatSettings(chatId);
    await upsertMember(chatId, target.userId, { trusted: true, safeCount: s.trustMessages });
    await sendTempMessage(chatId, `🤝 ${formatUser(target.user)} добавлен в доверенные.`, 20);
    return true;
  }

  if (cmd === '/untrust') {
    await upsertMember(chatId, target.userId, { trusted: false, safeCount: 0 });
    await sendTempMessage(chatId, `🔄 Доверие снято с ${formatUser(target.user)}.`, 20);
    return true;
  }

  return true;
}

async function handleVotebanCommand(msg) {
  const chatId = msg.chat.id;
  const s = await getChatSettings(chatId);
  await safeDeleteMessage(chatId, msg.message_id);

  if (!s.votebanEnabled) return;

  const reply = msg.reply_to_message;
  if (!reply || !reply.from) {
    await sendTempMessage(chatId, 'Ответь командой <code>/voteban</code> на сообщение спамера.', 12);
    return;
  }

  const targetUser = reply.from;
  if (targetUser.is_bot || targetUser.id === msg.from?.id || await isChatAdmin(chatId, targetUser.id)) {
    return;
  }

  if (await isMessageFromAdmin(msg)) {
    await safeDeleteMessage(chatId, reply.message_id);
    try {
      await api.banChatMember({ chat_id: chatId, user_id: targetUser.id });
    } catch (_) {}
    await logModAction(chatId, targetUser.id, 'ban', '/spam от админа', msg.from?.id || 0);
    await sendTempMessage(chatId, `🔨 ${formatUser(targetUser)} забанен как спамер.`, 20);
    return;
  }

  const voterId = msg.from.id;
  const threshold = Math.max(2, s.votebanThreshold || 3);

  const inserted = await db
    .insert(votebans)
    .values({
      chatId,
      targetUserId: targetUser.id,
      targetMessageId: reply.message_id,
      pollMessageId: 0,
      voters: [voterId],
      keepVoters: [],
      status: 'open',
      createdAt: nowSec(),
    })
    .returning({ id: votebans.id });

  const vbId = inserted[0]?.id;
  if (!vbId) return;

  const pollText =
    `⚖️ <b>Голосование за бан спамера</b>\n` +
    `Подозреваемый: ${formatUser(targetUser)}\n` +
    `Нужно голосов «За бан»: <b>1 / ${threshold}</b>\n` +
    `⏳ Идёт 5 минут (админ может закрыть сразу).`;

  const sent = await api.sendMessage({
    chat_id: chatId,
    text: pollText,
    parse_mode: 'HTML',
    reply_markup: {
      inline_keyboard: [
        [
          { text: `🚫 За бан (1/${threshold})`, callback_data: `vb:ban:${vbId}` },
          { text: `✅ Не спам (0)`, callback_data: `vb:keep:${vbId}` },
        ],
        [
          { text: `⚡ Админ: бан`, callback_data: `vb:aban:${vbId}` },
          { text: `❌ Админ: отмена`, callback_data: `vb:acancel:${vbId}` },
        ],
      ],
    },
  });

  await db
    .update(votebans)
    .set({ pollMessageId: sent.message_id })
    .where(eq(votebans.id, vbId))
    .run();

  try {
    await tasks.enqueue('closeVoteban', { vbId }, { delay: 300 });
  } catch (e) {
    console.warn('enqueue closeVoteban failed', e?.message);
  }
}

export async function handleVotebanCallback(cb, action, rawId) {
  const vbId = Number(rawId);
  const row = await db.select().from(votebans).where(eq(votebans.id, vbId)).get();
  if (!row || row.status !== 'open') {
    await api.answerCallbackQuery({ callback_query_id: cb.id, text: 'Голосование уже закрыто.' });
    return;
  }

  const chatId = row.chatId;
  const userId = cb.from.id;
  const isAdmin = await isChatAdmin(chatId, userId);

  if (action === 'aban' || action === 'acancel') {
    if (!isAdmin) {
      await api.answerCallbackQuery({
        callback_query_id: cb.id,
        text: '⛔ Эта кнопка только для админов.',
        show_alert: true,
      });
      return;
    }

    if (action === 'aban') {
      await db.update(votebans).set({ status: 'banned' }).where(eq(votebans.id, vbId)).run();
      await safeDeleteMessage(chatId, row.targetMessageId);
      try {
        await api.banChatMember({ chat_id: chatId, user_id: row.targetUserId });
      } catch (_) {}
      await logModAction(chatId, row.targetUserId, 'voteban', 'подтверждено админом', userId);
      await api.answerCallbackQuery({ callback_query_id: cb.id, text: '🔨 Забанен.' });
      await safeDeleteMessage(chatId, row.pollMessageId);
      await sendTempMessage(chatId, `🔨 Спамер (<code>${row.targetUserId}</code>) забанен решением админа.`, 20);
      return;
    }

    await db.update(votebans).set({ status: 'cancelled' }).where(eq(votebans.id, vbId)).run();
    await api.answerCallbackQuery({ callback_query_id: cb.id, text: '❌ Голосование отменено.' });
    await safeDeleteMessage(chatId, row.pollMessageId);
    return;
  }

  if (userId === row.targetUserId) {
    await api.answerCallbackQuery({
      callback_query_id: cb.id,
      text: 'За себя голосовать нельзя 🙂',
      show_alert: true,
    });
    return;
  }

  const s = await getChatSettings(chatId);
  const threshold = Math.max(2, s.votebanThreshold || 3);

  let voters = Array.isArray(row.voters) ? [...row.voters] : [];
  let keepVoters = Array.isArray(row.keepVoters) ? [...row.keepVoters] : [];

  if (action === 'ban') {
    keepVoters = keepVoters.filter((id) => id !== userId);
    if (!voters.includes(userId)) voters.push(userId);
  } else if (action === 'keep') {
    voters = voters.filter((id) => id !== userId);
    if (!keepVoters.includes(userId)) keepVoters.push(userId);
  }

  if (voters.length >= threshold) {
    await db
      .update(votebans)
      .set({ voters, keepVoters, status: 'banned' })
      .where(eq(votebans.id, vbId))
      .run();
    await safeDeleteMessage(chatId, row.targetMessageId);
    try {
      await api.banChatMember({ chat_id: chatId, user_id: row.targetUserId });
    } catch (_) {}
    await logModAction(chatId, row.targetUserId, 'voteban', `голосов ${voters.length}/${threshold}`);
    await api.answerCallbackQuery({ callback_query_id: cb.id, text: '🔨 Лимит голосов достигнут — бан!' });
    await safeDeleteMessage(chatId, row.pollMessageId);
    await sendTempMessage(
      chatId,
      `🔨 Пользователь (<code>${row.targetUserId}</code>) забанен голосованием чата (${voters.length}/${threshold}).`,
      25
    );
    return;
  }

  await db
    .update(votebans)
    .set({ voters, keepVoters })
    .where(eq(votebans.id, vbId))
    .run();

  await api.answerCallbackQuery({ callback_query_id: cb.id, text: 'Голос учтён!' });

  try {
    await api.editMessageReplyMarkup({
      chat_id: chatId,
      message_id: row.pollMessageId,
      reply_markup: {
        inline_keyboard: [
          [
            { text: `🚫 За бан (${voters.length}/${threshold})`, callback_data: `vb:ban:${vbId}` },
            { text: `✅ Не спам (${keepVoters.length})`, callback_data: `vb:keep:${vbId}` },
          ],
          [
            { text: `⚡ Админ: бан`, callback_data: `vb:aban:${vbId}` },
            { text: `❌ Админ: отмена`, callback_data: `vb:acancel:${vbId}` },
          ],
        ],
      },
    });
  } catch (_) {}
}
