const tg = window.Telegram && window.Telegram.WebApp;
if (tg) {
  tg.ready();
  tg.expand();
}

let state = null;
let currentTab = 'guard';

function haptic(type = 'light') {
  try {
    tg?.HapticFeedback?.impactOccurred(type);
  } catch (_) {}
}

let toastTimer = null;
function showToast(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add('hidden'), 2600);
}

function callApi(name, payload = {}) {
  return new Promise((resolve, reject) => {
    if (!tg?.Serverless?.call) {
      reject(new Error('Open the admin dashboard inside Telegram via your bot.'));
      return;
    }
    tg.Serverless.call(name, payload, (err, result) => {
      if (err) {
        reject(new Error(err.message || err.type || 'Request failed'));
      } else {
        resolve(result);
      }
    });
  });
}

function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function fmtTime(unixSec) {
  if (!unixSec) return '';
  const d = new Date(unixSec * 1000);
  const pad = (n) => String(n).padStart(2, '0');
  return `${pad(d.getMonth() + 1)}/${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function renderHeader() {
  if (!state) return;
  document.getElementById('chatTitle').textContent = state.chat.title;
  document.getElementById('chatSub').textContent = `ID ${state.chat.id} · ${state.admin.name}`;

  const st = state.stats || {};
  const bans = (st.ban || 0) + (st.cas_ban || 0) + (st.voteban || 0) + (st.ban_spam || 0);
  const dels = (st.delete || 0) + (st.delete_hint || 0) + (st.delete_warn || 0);
  document.getElementById('kpiBans').textContent = bans;
  document.getElementById('kpiDels').textContent = dels;
  document.getElementById('kpiCap').textContent = `${st.captcha_pass || 0}/${st.captcha_fail || 0}`;
  document.getElementById('kpiWords').textContent = (state.settings.stopWords || []).length;

  const left = Math.max(0, (state.settings.raidModeUntil || 0) - state.nowSec);
  const raidBtn = document.getElementById('raidBtn');
  const raidBanner = document.getElementById('raidBanner');
  if (left > 0) {
    const mins = Math.ceil(left / 60);
    raidBtn.classList.add('active');
    raidBtn.textContent = `🚨 Raid (${mins}m)`;
    raidBanner.classList.remove('hidden');
    document.getElementById('raidTimer').textContent = `~${mins} min left`;
  } else {
    raidBtn.classList.remove('active');
    raidBtn.textContent = '🚨 Anti-Raid';
    raidBanner.classList.add('hidden');
  }
}

async function patchSettings(patch, toastMsg = 'Saved') {
  try {
    haptic('light');
    const res = await callApi('updateSettings', patch);
    state.settings = res.settings;
    if (typeof res.hasAiKey === 'boolean') state.hasAiKey = res.hasAiKey;
    if (res.nowSec) state.nowSec = res.nowSec;
    renderHeader();
    renderTab();
    showToast(toastMsg);
  } catch (e) {
    showToast('❌ ' + e.message);
    renderTab();
  }
}

function toggleRow(key, label, desc) {
  const checked = state.settings[key] ? 'checked' : '';
  return `
    <div class="row">
      <div>
        <div class="row-label">${label}</div>
        ${desc ? `<div class="row-desc">${desc}</div>` : ''}
      </div>
      <label class="switch">
        <input type="checkbox" data-toggle="${key}" ${checked} />
        <span class="slider"></span>
      </label>
    </div>
  `;
}

function renderGuardTab() {
  const s = state.settings;
  return `
    <div class="card">
      <div class="card-title">Core Protection</div>
      ${toggleRow('captchaEnabled', 'Newcomer Emoji CAPTCHA', 'On direct joins & join requests')}
      ${toggleRow('casEnabled', 'CAS + LoLs Banlists', 'Instant ban for known spammers')}
      ${toggleRow('profileCheckEnabled', 'Bio & Personal Channel Scan', 'Catches 18+/scam funnels in user profiles')}
      ${toggleRow('dmLogsEnabled', 'Owner DM Logs & Undo', 'Sends ban alerts with 1-tap Unban/Trust buttons')}
      ${toggleRow('dailyDigestEnabled', 'Daily Digest (18:00 UTC)', '24h summary sent to owner DM when active')}
      ${toggleRow('subNudgeEnabled', 'Soft Channel Subscribe Nudge', 'Ephemeral 1/day reminder to subscribe (never deletes messages)')}
      ${toggleRow('autoLangEnabled', 'Auto-Language EN / RU', 'Adapts CAPTCHA & hints to each user')}
    </div>

    <div class="card">
      <div class="card-title">Content Filters</div>
      ${toggleRow('blockLinksNewbies', 'External Links for Newbies', `Allows @bots & Top-${state.builtInDomainsCount} domains`)}
      ${toggleRow('mediaQuarantineNewbies', 'Newbie Media Quarantine', 'Blocks photos, videos, stickers, GIFs, polls & stories')}
      ${toggleRow('blockForwardsNewbies', 'Forwards & External Quotes', 'Blocks forwards & foreign channel quotes until trusted')}
      ${toggleRow('blockChannels', 'Ban Foreign Channels', 'Your own linked channel is always exempt')}
      ${toggleRow('antifloodEnabled', 'Anti-Flood', '10m mute on >5 messages in 10 seconds')}
      ${toggleRow('deleteService', 'Clean Join/Leave Notices', 'Deletes system service messages')}
      ${toggleRow('votebanEnabled', 'Community /voteban', 'Members can vote to ban spammers')}
    </div>

    <div class="card">
      <div class="card-title">Thresholds</div>
      <div class="row">
        <div><div class="row-label">⏳ CAPTCHA Timeout (sec)</div></div>
        <div class="stepper">
          <button data-step="captchaTimeoutSec" data-delta="-30">−</button>
          <span>${s.captchaTimeoutSec}s</span>
          <button data-step="captchaTimeoutSec" data-delta="30">+</button>
        </div>
      </div>
      <div class="row">
        <div><div class="row-label">🤝 Messages to Trust</div></div>
        <div class="stepper">
          <button data-step="trustMessages" data-delta="-1">−</button>
          <span>${s.trustMessages}</span>
          <button data-step="trustMessages" data-delta="1">+</button>
        </div>
      </div>
      <div class="row">
        <div><div class="row-label">⚠️ Warns Before Ban</div></div>
        <div class="stepper">
          <button data-step="maxWarns" data-delta="-1">−</button>
          <span>${s.maxWarns}</span>
          <button data-step="maxWarns" data-delta="1">+</button>
        </div>
      </div>
      <div class="row">
        <div><div class="row-label">⚖️ Votes for /voteban</div></div>
        <div class="stepper">
          <button data-step="votebanThreshold" data-delta="-1">−</button>
          <span>${s.votebanThreshold}</span>
          <button data-step="votebanThreshold" data-delta="1">+</button>
        </div>
      </div>
    </div>

    <div class="card">
      <div class="card-title">Chat Messages</div>
      <div class="field">
        <label>Post-CAPTCHA welcome (empty = off, {user} = mention)</label>
        <textarea id="welcomeInput" placeholder="Welcome, {user}!">${esc(s.welcomeText || '')}</textarea>
      </div>
      <div class="field">
        <label>Chat rules (/rules, HTML supported)</label>
        <textarea id="rulesInput">${esc(s.rulesText || '')}</textarea>
      </div>
      <div style="display:flex; gap:8px;">
        <button class="btn full" id="saveTextsBtn">Save Texts</button>
        <button class="btn secondary" id="resetRecBtn">🛡️ Reset</button>
      </div>
    </div>
  `;
}

function badgeClass(action) {
  if (/ban|kick/i.test(action)) return 'ban';
  if (/warn|mute|delete/i.test(action)) return 'warn';
  if (/pass|unban/i.test(action)) return 'pass';
  return '';
}

function renderLogsTab() {
  const logs = state.logs || [];
  const listHtml = logs.length
    ? logs.map((l) => `
      <div class="log-item">
        <div class="log-top">
          <span class="badge ${badgeClass(l.action)}">${esc(l.action)}</span>
          <span class="log-meta">ID: ${esc(l.userId)} · ${fmtTime(l.createdAt)}</span>
        </div>
        <div>${esc(l.reason || '—')}</div>
        ${l.userId > 0 ? `
          <div class="log-actions">
            <button class="btn sm secondary" data-mod="unban" data-uid="${l.userId}">↩️ Unban</button>
            <button class="btn sm secondary" data-mod="trust" data-uid="${l.userId}">🤝 Trust</button>
            <button class="btn sm danger" data-mod="ban" data-uid="${l.userId}">🔨 Ban</button>
          </div>
        ` : ''}
      </div>
    `).join('')
    : '<div class="empty">No moderation events yet — all quiet 🌿</div>';

  return `
    <div class="card">
      <div class="card-title">Quick Action by User ID</div>
      <div class="input-row">
        <input id="quickUid" type="number" placeholder="Numeric user_id" />
      </div>
      <div style="display:flex; gap:6px; flex-wrap:wrap;">
        <button class="btn sm danger" id="qBan">🔨 Ban</button>
        <button class="btn sm secondary" id="qUnban">↩️ Unban</button>
        <button class="btn sm secondary" id="qMute">🔇 Mute 1h</button>
        <button class="btn sm secondary" id="qTrust">🤝 Trust</button>
      </div>
    </div>
    <div class="card">
      <div class="card-title">Recent 40 Events</div>
      ${listHtml}
    </div>
  `;
}

function renderFiltersTab() {
  const words = state.settings.stopWords || [];
  const allow = state.settings.allowedDomainsExtra || [];
  const block = state.settings.blockedDomainsExtra || [];

  return `
    <div class="card">
      <div class="card-title">Stop-Words (${words.length})</div>
      <div class="input-row">
        <input id="newWordInput" type="text" placeholder="Add blocked phrase..." />
        <button class="btn" id="addWordBtn">+</button>
      </div>
      <div class="chips">
        ${words.map((w) => `
          <span class="chip">${esc(w)} <button data-del-word="${esc(w)}">×</button></span>
        `).join('') || '<span class="sub">Empty</span>'}
      </div>
    </div>

    <div class="card">
      <div class="card-title">Custom Allowed Domains (+${state.builtInDomainsCount} built-in)</div>
      <div class="input-row">
        <input id="newAllowDom" type="text" placeholder="example.com" />
        <button class="btn" id="addAllowDomBtn">+</button>
      </div>
      <div class="chips">
        ${allow.map((d) => `
          <span class="chip allow">${esc(d)} <button data-del-allow="${esc(d)}">×</button></span>
        `).join('') || '<span class="sub">No extra domains</span>'}
      </div>
    </div>

    <div class="card">
      <div class="card-title">Blocked Domains (overrides Top-${state.builtInDomainsCount})</div>
      <div class="input-row">
        <input id="newBlockDom" type="text" placeholder="scamsite.xyz" />
        <button class="btn danger" id="addBlockDomBtn">+</button>
      </div>
      <div class="chips">
        ${block.map((d) => `
          <span class="chip block">${esc(d)} <button data-del-block="${esc(d)}">×</button></span>
        `).join('') || '<span class="sub">No manually blocked domains</span>'}
      </div>
    </div>
  `;
}

function renderTriggersTab() {
  const list = state.triggers || [];
  return `
    <div class="card">
      <div class="card-title">Add FAQ Trigger</div>
      <div class="field">
        <label>Keywords (comma-separated)</label>
        <input id="trigKw" type="text" placeholder="pricing, how to join, docs" />
      </div>
      <div class="field">
        <label>Default reply (HTML supported)</label>
        <textarea id="trigRu" placeholder="Check the pinned post in our channel for full details!"></textarea>
      </div>
      <div class="field">
        <label>English reply (optional override)</label>
        <textarea id="trigEn" placeholder="Check the pinned post in our channel for full details!"></textarea>
      </div>
      <button class="btn full" id="addTrigBtn">⚡ Add Trigger</button>
    </div>

    <div class="card">
      <div class="card-title">Active Triggers (${list.length})</div>
      ${list.length ? list.map((tr) => `
        <div class="log-item">
          <div class="log-top">
            <b>${esc(tr.keyword)}</b>
            <button class="btn sm danger" data-del-trig="${tr.id}">Delete</button>
          </div>
          <div class="log-meta">Default: ${esc(tr.replyRu)}</div>
          ${tr.replyEn ? `<div class="log-meta">EN: ${esc(tr.replyEn)}</div>` : ''}
        </div>
      `).join('') : '<div class="empty">No triggers yet.</div>'}
    </div>
  `;
}

function renderAiTab() {
  const s = state.settings;
  const isKilo = (s.aiProvider || 'kilo') === 'kilo';
  return `
    <div class="card">
      <div class="card-title">AI Hidden-Spam Classifier</div>
      <p class="row-desc" style="margin-top:0">
        Inspects newcomers' first messages &amp; display names for subtle ads, crypto scams, and DM funnels.
        Defaults to <b>Kilo Gateway ($0 keyless)</b> with automatic fallback (Solar Mini → Particle-1 → Kilo Auto).
      </p>
      ${toggleRow('aiSpamEnabled', 'Enable AI Filter', isKilo ? 'Kilo Gateway · $0 keyless ✅' : (state.hasAiKey ? 'API key saved ✅' : 'Add an API key below'))}
      <div class="field" style="margin-top:10px">
        <label>Provider</label>
        <select id="aiProvider">
          <option value="kilo" ${isKilo ? 'selected' : ''}>Kilo Gateway ($0 keyless)</option>
          <option value="openrouter" ${s.aiProvider === 'openrouter' ? 'selected' : ''}>OpenRouter (BYOK)</option>
          <option value="gemini" ${s.aiProvider === 'gemini' ? 'selected' : ''}>Google Gemini (BYOK)</option>
          <option value="openai" ${s.aiProvider === 'openai' ? 'selected' : ''}>OpenAI (BYOK)</option>
        </select>
      </div>
      <div class="field">
        <label>Model</label>
        <input id="aiModel" type="text" value="${esc(s.aiModel || 'upstage/solar-mini-4-5-free')}" />
      </div>
      <div class="field">
        <label>API Key (${isKilo ? 'not needed for Kilo' : (state.hasAiKey ? 'already saved — leave empty to keep' : 'not set')})</label>
        <input id="aiKey" type="password" placeholder="${isKilo ? 'Not required for Kilo Gateway' : 'sk-or-... / AIza... / sk-...'}" />
      </div>
      <div style="display:flex; gap:8px;">
        <button class="btn full" id="saveAiBtn">Save AI Config</button>
        ${state.hasAiKey ? '<button class="btn danger" id="clearAiBtn">Clear Key</button>' : ''}
      </div>
    </div>
  `;
}

function bindEvents() {
  const root = document.getElementById('content');

  root.querySelectorAll('input[data-toggle]').forEach((el) => {
    el.addEventListener('change', () => {
      patchSettings({ [el.dataset.toggle]: el.checked });
    });
  });

  root.querySelectorAll('button[data-step]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const k = btn.dataset.step;
      const d = Number(btn.dataset.delta);
      const next = Number(state.settings[k] || 0) + d;
      patchSettings({ [k]: next });
    });
  });

  document.getElementById('saveTextsBtn')?.addEventListener('click', () => {
    patchSettings({
      welcomeText: document.getElementById('welcomeInput').value,
      rulesText: document.getElementById('rulesInput').value,
    }, 'Texts saved');
  });

  document.getElementById('resetRecBtn')?.addEventListener('click', () => {
    patchSettings({ resetRecommended: true }, '🛡️ Recommended settings restored');
  });

  root.querySelectorAll('button[data-mod]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      try {
        haptic('medium');
        const res = await callApi('modAction', { action: btn.dataset.mod, userId: Number(btn.dataset.uid) });
        showToast('✅ ' + res.message);
        await loadDashboard(false);
      } catch (e) {
        showToast('❌ ' + e.message);
      }
    });
  });

  const runQuick = async (action, extra = {}) => {
    const uid = Number(document.getElementById('quickUid')?.value);
    if (!uid) return showToast('Enter a numeric user_id');
    try {
      haptic('medium');
      const res = await callApi('modAction', { action, userId: uid, ...extra });
      showToast('✅ ' + res.message);
      await loadDashboard(false);
    } catch (e) {
      showToast('❌ ' + e.message);
    }
  };
  document.getElementById('qBan')?.addEventListener('click', () => runQuick('ban'));
  document.getElementById('qUnban')?.addEventListener('click', () => runQuick('unban'));
  document.getElementById('qMute')?.addEventListener('click', () => runQuick('mute', { minutes: 60 }));
  document.getElementById('qTrust')?.addEventListener('click', () => runQuick('trust'));

  document.getElementById('addWordBtn')?.addEventListener('click', async () => {
    const val = document.getElementById('newWordInput').value.trim();
    if (!val) return;
    try {
      const res = await callApi('manageLists', { kind: 'word', op: 'add', value: val });
      state.settings.stopWords = res.stopWords;
      renderHeader();
      renderTab();
      showToast('✅ Added');
    } catch (e) { showToast('❌ ' + e.message); }
  });

  root.querySelectorAll('button[data-del-word]').forEach((b) => {
    b.addEventListener('click', async () => {
      try {
        const res = await callApi('manageLists', { kind: 'word', op: 'remove', value: b.dataset.delWord });
        state.settings.stopWords = res.stopWords;
        renderHeader();
        renderTab();
        showToast('🗑️ Removed');
      } catch (e) { showToast('❌ ' + e.message); }
    });
  });

  document.getElementById('addAllowDomBtn')?.addEventListener('click', async () => {
    const val = document.getElementById('newAllowDom').value.trim();
    if (!val) return;
    try {
      const res = await callApi('manageLists', { kind: 'allowDomain', op: 'add', value: val });
      state.settings.allowedDomainsExtra = res.allowedDomainsExtra;
      state.settings.blockedDomainsExtra = res.blockedDomainsExtra;
      renderTab();
      showToast('✅ Domain allowed');
    } catch (e) { showToast('❌ ' + e.message); }
  });

  root.querySelectorAll('button[data-del-allow]').forEach((b) => {
    b.addEventListener('click', async () => {
      try {
        const res = await callApi('manageLists', { kind: 'allowDomain', op: 'remove', value: b.dataset.delAllow });
        state.settings.allowedDomainsExtra = res.allowedDomainsExtra;
        renderTab();
      } catch (e) { showToast('❌ ' + e.message); }
    });
  });

  document.getElementById('addBlockDomBtn')?.addEventListener('click', async () => {
    const val = document.getElementById('newBlockDom').value.trim();
    if (!val) return;
    try {
      const res = await callApi('manageLists', { kind: 'blockDomain', op: 'add', value: val });
      state.settings.allowedDomainsExtra = res.allowedDomainsExtra;
      state.settings.blockedDomainsExtra = res.blockedDomainsExtra;
      renderTab();
      showToast('🚫 Domain blocked');
    } catch (e) { showToast('❌ ' + e.message); }
  });

  root.querySelectorAll('button[data-del-block]').forEach((b) => {
    b.addEventListener('click', async () => {
      try {
        const res = await callApi('manageLists', { kind: 'blockDomain', op: 'remove', value: b.dataset.delBlock });
        state.settings.blockedDomainsExtra = res.blockedDomainsExtra;
        renderTab();
      } catch (e) { showToast('❌ ' + e.message); }
    });
  });

  document.getElementById('addTrigBtn')?.addEventListener('click', async () => {
    const keyword = document.getElementById('trigKw').value.trim();
    const replyRu = document.getElementById('trigRu').value.trim();
    const replyEn = document.getElementById('trigEn').value.trim();
    if (!keyword || !replyRu) return showToast('Enter keyword and reply');
    try {
      const res = await callApi('manageLists', { kind: 'trigger', op: 'add', keyword, replyRu, replyEn });
      state.triggers = res.triggers;
      renderTab();
      showToast('⚡ Trigger added');
    } catch (e) { showToast('❌ ' + e.message); }
  });

  root.querySelectorAll('button[data-del-trig]').forEach((b) => {
    b.addEventListener('click', async () => {
      try {
        const res = await callApi('manageLists', { kind: 'trigger', op: 'remove', id: Number(b.dataset.delTrig) });
        state.triggers = res.triggers;
        renderTab();
        showToast('🗑️ Trigger deleted');
      } catch (e) { showToast('❌ ' + e.message); }
    });
  });

  document.getElementById('saveAiBtn')?.addEventListener('click', () => {
    const payload = {
      aiProvider: document.getElementById('aiProvider').value,
      aiModel: document.getElementById('aiModel').value.trim(),
    };
    const keyVal = document.getElementById('aiKey').value.trim();
    if (keyVal) {
      payload.aiApiKey = keyVal;
      payload.aiSpamEnabled = true;
    }
    patchSettings(payload, '🤖 AI config saved');
  });

  document.getElementById('clearAiBtn')?.addEventListener('click', () => {
    patchSettings({ clearAiKey: true }, '🗑️ API key cleared');
  });
}

function renderTab() {
  if (!state) return;
  const el = document.getElementById('content');
  if (currentTab === 'guard') el.innerHTML = renderGuardTab();
  else if (currentTab === 'logs') el.innerHTML = renderLogsTab();
  else if (currentTab === 'filters') el.innerHTML = renderFiltersTab();
  else if (currentTab === 'triggers') el.innerHTML = renderTriggersTab();
  else if (currentTab === 'ai') el.innerHTML = renderAiTab();
  bindEvents();
}

async function loadDashboard(showLoader = true) {
  if (showLoader) {
    document.getElementById('content').innerHTML = '<div class="loader">Loading...</div>';
  }
  try {
    state = await callApi('dashboard', {});
    renderHeader();
    renderTab();
  } catch (e) {
    document.getElementById('content').innerHTML =
      `<div class="card"><div class="empty">⚠️ ${esc(e.message)}</div></div>`;
  }
}

document.getElementById('tabs').addEventListener('click', (ev) => {
  const btn = ev.target.closest('button[data-tab]');
  if (!btn) return;
  currentTab = btn.dataset.tab;
  document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('active', t === btn));
  haptic('light');
  renderTab();
});

document.getElementById('raidBtn').addEventListener('click', () => {
  if (!state) return;
  const active = (state.settings.raidModeUntil || 0) > state.nowSec;
  patchSettings({ raidMinutes: active ? 0 : 30 }, active ? '🟢 Anti-raid disabled' : '🚨 Anti-raid enabled (30m)');
});

document.getElementById('raidStopBtn').addEventListener('click', () => {
  patchSettings({ raidMinutes: 0 }, '🟢 Anti-raid disabled');
});

loadDashboard();
