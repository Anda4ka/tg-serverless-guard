import { EndpointError } from 'sdk';
import { getPrimaryGroupId, nowSec, DEFAULT_SETTINGS } from '../lib/config.js';
import { isChatAdmin } from '../lib/permissions.js';
import { getChatSettings, updateChatSettings } from '../lib/settings.js';
import { getAiKey, setAiKey, providerNeedsKey } from '../lib/aiSpam.js';

const BOOL_FIELDS = new Set([
  'captchaEnabled',
  'casEnabled',
  'deleteService',
  'blockLinksNewbies',
  'blockForwardsNewbies',
  'mediaQuarantineNewbies',
  'blockChannels',
  'antifloodEnabled',
  'votebanEnabled',
  'dmLogsEnabled',
  'profileCheckEnabled',
  'autoLangEnabled',
  'aiSpamEnabled',
  'subNudgeEnabled',
  'dailyDigestEnabled',
]);

export default async function (input, ctx) {
  const user = ctx?.initData?.user;
  if (!user?.id) throw new EndpointError('Unauthorized', { code: 'UNAUTHORIZED' });

  const chatId = await getPrimaryGroupId();
  if (!(await isChatAdmin(chatId, user.id))) {
    throw new EndpointError('Admin access required.', { code: 'FORBIDDEN' });
  }

  const body = input || {};
  const patch = {};

  if (body.resetRecommended) {
    const cur = await getChatSettings(chatId);
    const updated = await updateChatSettings(chatId, {
      ...DEFAULT_SETTINGS,
      stopWords: cur.stopWords,
      welcomeText: cur.welcomeText,
      rulesText: cur.rulesText,
      allowedDomainsExtra: cur.allowedDomainsExtra,
      blockedDomainsExtra: cur.blockedDomainsExtra,
      aiSpamEnabled: cur.aiSpamEnabled,
      aiProvider: cur.aiProvider,
      aiModel: cur.aiModel,
      raidModeUntil: 0,
    });
    return { settings: updated, nowSec: nowSec() };
  }

  for (const key of BOOL_FIELDS) {
    if (typeof body[key] === 'boolean') {
      patch[key] = body[key];
    }
  }

  if (typeof body.captchaTimeoutSec === 'number') {
    patch.captchaTimeoutSec = Math.max(30, Math.min(600, Math.round(body.captchaTimeoutSec)));
  }
  if (typeof body.trustMessages === 'number') {
    patch.trustMessages = Math.max(1, Math.min(50, Math.round(body.trustMessages)));
  }
  if (typeof body.maxWarns === 'number') {
    patch.maxWarns = Math.max(1, Math.min(10, Math.round(body.maxWarns)));
  }
  if (typeof body.votebanThreshold === 'number') {
    patch.votebanThreshold = Math.max(2, Math.min(20, Math.round(body.votebanThreshold)));
  }
  if (typeof body.welcomeText === 'string') {
    patch.welcomeText = body.welcomeText.slice(0, 1000);
  }
  if (typeof body.rulesText === 'string') {
    patch.rulesText = body.rulesText.slice(0, 2000);
  }
  if (typeof body.raidMinutes === 'number') {
    patch.raidModeUntil = body.raidMinutes <= 0
      ? 0
      : nowSec() + Math.min(86400, Math.round(body.raidMinutes * 60));
  }

  const cur = await getChatSettings(chatId);
  if (typeof body.aiProvider === 'string' && ['kilo', 'openrouter', 'gemini', 'openai'].includes(body.aiProvider)) {
    patch.aiProvider = body.aiProvider;
  }
  if (typeof body.aiModel === 'string' && body.aiModel.trim()) {
    patch.aiModel = body.aiModel.trim().slice(0, 120);
  }
  const effectiveProvider = patch.aiProvider || cur.aiProvider;
  if (typeof body.aiApiKey === 'string') {
    await setAiKey(chatId, effectiveProvider, body.aiApiKey);
  }
  if (body.clearAiKey === true) {
    await setAiKey(chatId, effectiveProvider, '');
    if (providerNeedsKey(effectiveProvider)) {
      patch.aiSpamEnabled = false;
    }
  }

  if (patch.aiSpamEnabled === true && providerNeedsKey(effectiveProvider)) {
    const hasKey = Boolean(await getAiKey(chatId, effectiveProvider));
    if (!hasKey) {
      throw new EndpointError('Save an API key first or select keyless Kilo Gateway ($0).', { code: 'NO_AI_KEY' });
    }
  }

  const updated = await updateChatSettings(chatId, patch);
  const hasAiKey = Boolean(await getAiKey(chatId, updated.aiProvider));
  return { settings: updated, hasAiKey, nowSec: nowSec() };
}
