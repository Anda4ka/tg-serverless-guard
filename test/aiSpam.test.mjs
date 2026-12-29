import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { store, requests, reset } from './sdk-stub.mjs';
import { getAiKey, setAiKey, classifyWithAI, legacyKeyProvider } from '../tgcloud/lib/aiSpam.js';

const CHAT = -100123;
const TEXT = 'Earn 500 USDT per day, DM me for details right now';
const OPENAI_KEY = 'sk-proj-openai-secret';
const OPENROUTER_KEY = 'sk-or-v1-openrouter-secret';
const GEMINI_KEY = 'AIzaGeminiSecret';

const settings = (aiProvider) => ({ aiSpamEnabled: true, aiProvider, aiModel: '' });
const sent = () => JSON.stringify(requests);

beforeEach(reset);

test('a key is stored and read only for its own provider', async () => {
  await setAiKey(CHAT, 'openai', OPENAI_KEY);
  assert.equal(await getAiKey(CHAT, 'openai'), OPENAI_KEY);
  assert.equal(await getAiKey(CHAT, 'openrouter'), '');
  assert.equal(await getAiKey(CHAT, 'gemini'), '');
  assert.equal(await getAiKey(CHAT, 'kilo'), '');
});

test('providers keep separate keys and clearing one leaves the others', async () => {
  await setAiKey(CHAT, 'openai', OPENAI_KEY);
  await setAiKey(CHAT, 'gemini', GEMINI_KEY);
  await setAiKey(CHAT, 'openai', '');
  assert.equal(await getAiKey(CHAT, 'openai'), '');
  assert.equal(await getAiKey(CHAT, 'gemini'), GEMINI_KEY);
});

test('no key is ever stored for keyless Kilo', async () => {
  assert.equal(await setAiKey(CHAT, 'kilo', OPENAI_KEY), false);
  assert.equal(store.size, 0);
});

test('switching OpenAI -> Kilo sends no key to Kilo', async () => {
  await setAiKey(CHAT, 'openai', OPENAI_KEY);
  const verdict = await classifyWithAI(CHAT, TEXT, settings('kilo'));
  assert.equal(verdict.spam, true);
  assert.equal(requests.length, 1);
  assert.match(requests[0].url, /^https:\/\/api\.kilo\.ai\//);
  assert.equal(requests[0].headers.Authorization, undefined);
  assert.ok(!sent().includes(OPENAI_KEY));
});

test('switching OpenAI -> OpenRouter or Gemini makes no request without that provider\'s key', async () => {
  await setAiKey(CHAT, 'openai', OPENAI_KEY);
  for (const provider of ['openrouter', 'gemini']) {
    assert.deepEqual(await classifyWithAI(CHAT, TEXT, settings(provider)), { spam: false });
  }
  assert.equal(requests.length, 0);
});

test('each provider receives its own key', async () => {
  await setAiKey(CHAT, 'openai', OPENAI_KEY);
  await setAiKey(CHAT, 'openrouter', OPENROUTER_KEY);
  await setAiKey(CHAT, 'gemini', GEMINI_KEY);

  await classifyWithAI(CHAT, TEXT, settings('openai'));
  await classifyWithAI(CHAT, TEXT, settings('openrouter'));
  await classifyWithAI(CHAT, TEXT, settings('gemini'));

  assert.match(requests[0].url, /^https:\/\/api\.openai\.com\//);
  assert.equal(requests[0].headers.Authorization, `Bearer ${OPENAI_KEY}`);
  assert.match(requests[1].url, /^https:\/\/openrouter\.ai\//);
  assert.equal(requests[1].headers.Authorization, `Bearer ${OPENROUTER_KEY}`);
  assert.match(requests[2].url, /^https:\/\/generativelanguage\.googleapis\.com\//);
  assert.ok(requests[2].url.includes(`key=${GEMINI_KEY}`));
  assert.ok(!requests[2].url.includes(OPENAI_KEY));
});

test('legacy single key is used only by the provider its format identifies', async () => {
  assert.equal(legacyKeyProvider(OPENAI_KEY), 'openai');
  assert.equal(legacyKeyProvider(OPENROUTER_KEY), 'openrouter');
  assert.equal(legacyKeyProvider(GEMINI_KEY), 'gemini');
  assert.equal(legacyKeyProvider('something-else'), '');

  store.set(`ai_key:${CHAT}`, OPENAI_KEY);
  assert.equal(await getAiKey(CHAT, 'openai'), OPENAI_KEY);
  assert.equal(await getAiKey(CHAT, 'openrouter'), '');
  assert.equal(await getAiKey(CHAT, 'gemini'), '');

  await classifyWithAI(CHAT, TEXT, settings('kilo'));
  await classifyWithAI(CHAT, TEXT, settings('openrouter'));
  assert.ok(!sent().includes(OPENAI_KEY));

  store.set(`ai_key:${CHAT}`, 'unrecognised-format-key');
  for (const provider of ['openai', 'openrouter', 'gemini', 'kilo']) {
    assert.equal(await getAiKey(CHAT, provider), '');
  }
});

test('saving or clearing a provider key removes that provider\'s legacy key', async () => {
  store.set(`ai_key:${CHAT}`, OPENAI_KEY);
  await setAiKey(CHAT, 'gemini', GEMINI_KEY);
  assert.equal(await getAiKey(CHAT, 'openai'), OPENAI_KEY);

  await setAiKey(CHAT, 'openai', '');
  assert.equal(await getAiKey(CHAT, 'openai'), '');
  assert.equal(store.has(`ai_key:${CHAT}`), false);
});
