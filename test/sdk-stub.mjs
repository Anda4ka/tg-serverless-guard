export const store = new Map();
export const requests = [];
export const state = { reply: { spam: true, confidence: 0.99, reason: 'test' } };

export function reset() {
  store.clear();
  requests.length = 0;
}

export const kv = {
  async get(key) { return store.has(key) ? store.get(key) : null; },
  async set(key, value) { store.set(key, value); },
  async delete(key) { return store.delete(key); },
};

export const cache = {
  async incr() { return 1; },
};

export async function fetch(url, init = {}) {
  requests.push({ url: String(url), headers: init.headers || {} });
  const content = JSON.stringify(state.reply);
  return {
    ok: true,
    status: 200,
    async json() {
      return {
        choices: [{ message: { content } }],
        candidates: [{ content: { parts: [{ text: content }] } }],
      };
    },
  };
}
