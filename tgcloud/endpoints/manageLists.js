import { EndpointError } from 'sdk';
import { getPrimaryGroupId } from '../lib/config.js';
import { isChatAdmin } from '../lib/permissions.js';
import { getChatSettings, updateChatSettings } from '../lib/settings.js';
import { listTriggers, addTrigger, deleteTrigger, toggleTrigger } from '../lib/triggers.js';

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

export default async function (input, ctx) {
  const user = ctx?.initData?.user;
  if (!user?.id) throw new EndpointError('Unauthorized', { code: 'UNAUTHORIZED' });

  const chatId = await getPrimaryGroupId();
  if (!(await isChatAdmin(chatId, user.id))) {
    throw new EndpointError('Только для администраторов.', { code: 'FORBIDDEN' });
  }

  const { kind, op } = input || {};
  const s = await getChatSettings(chatId);

  if (kind === 'word') {
    const val = String(input.value || '').trim();
    if (!val) throw new EndpointError('Пустое слово.', { code: 'INVALID' });
    let list = [...(s.stopWords || [])];
    if (op === 'add') {
      if (!list.some((w) => w.toLowerCase() === val.toLowerCase())) list.push(val);
    } else if (op === 'remove') {
      list = list.filter((w) => w.toLowerCase() !== val.toLowerCase());
    }
    const updated = await updateChatSettings(chatId, { stopWords: list });
    return { stopWords: updated.stopWords };
  }

  if (kind === 'allowDomain' || kind === 'blockDomain') {
    const d = cleanDomain(input.value);
    if (!d || !d.includes('.')) {
      throw new EndpointError('Укажи корректный домен, например example.com', { code: 'INVALID' });
    }
    let allow = [...(s.allowedDomainsExtra || [])];
    let block = [...(s.blockedDomainsExtra || [])];

    if (kind === 'allowDomain') {
      if (op === 'add') {
        block = block.filter((x) => x !== d);
        if (!allow.includes(d)) allow.push(d);
      } else if (op === 'remove') {
        allow = allow.filter((x) => x !== d);
      }
    } else {
      if (op === 'add') {
        allow = allow.filter((x) => x !== d);
        if (!block.includes(d)) block.push(d);
      } else if (op === 'remove') {
        block = block.filter((x) => x !== d);
      }
    }

    const updated = await updateChatSettings(chatId, {
      allowedDomainsExtra: allow,
      blockedDomainsExtra: block,
    });
    return {
      allowedDomainsExtra: updated.allowedDomainsExtra,
      blockedDomainsExtra: updated.blockedDomainsExtra,
    };
  }

  if (kind === 'trigger') {
    if (op === 'add') {
      const kw = String(input.keyword || '').trim();
      const ru = String(input.replyRu || '').trim();
      const en = String(input.replyEn || '').trim();
      if (!kw || !ru) {
        throw new EndpointError('Укажи ключевое слово и ответ (RU).', { code: 'INVALID' });
      }
      await addTrigger(chatId, kw, ru, en);
    } else if (op === 'remove') {
      await deleteTrigger(chatId, input.id);
    } else if (op === 'toggle') {
      await toggleTrigger(chatId, input.id, Boolean(input.enabled));
    }
    return { triggers: await listTriggers(chatId) };
  }

  throw new EndpointError('Неизвестная операция.', { code: 'BAD_REQUEST' });
}
