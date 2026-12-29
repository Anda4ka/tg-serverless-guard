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
      reject(new Error('Открой админку внутри Telegram (через кнопку в твоём боте).'));
      return;
    }
    tg.Serverless.call(name, payload, (err, result) => {
      if (err) {
        reject(new Error(err.message || err.type || 'Ошибка запроса'));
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
  return `${pad(d.getDate())}.${pad(d.getMonth() + 1)} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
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
    raidBtn.textContent = `🚨 Рейд (${mins}м)`;
    raidBanner.classList.remove('hidden');
    document.getElementById('raidTimer').textContent = `осталось ~${mins} мин.`;
  } else {
    raidBtn.classList.remove('active');
    raidBtn.textContent = '🚨 Анти-рейд';
    raidBanner.classList.add('hidden');
  }
}

async function patchSettings(patch, toastMsg = 'Сохранено') {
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
      <div class="card-title">Основные модули</div>
      ${toggleRow('captchaEnabled', 'Эмодзи-капча новичкам', 'На вход и на заявки в чат')}
      ${toggleRow('casEnabled', 'Базы спамеров CAS + LoLs', 'Мгновенный бан известных ботов')}
      ${toggleRow('profileCheckEnabled', 'Проверка био и канала профиля', 'Ловит 18+/скам в профиле новичка')}
      ${toggleRow('dmLogsEnabled', 'Логи и кнопки отката в ЛС', 'Присылает карточку бана с Разбанить/Доверять')}
      ${toggleRow('dailyDigestEnabled', 'Ежедневная сводка (21:00 МСК)', 'Отчёт за сутки в ЛС, если были события')}
      ${toggleRow('subNudgeEnabled', 'Мягкая просьба подписаться', 'Тихо (видит только юзер) просит подписаться на канал раз в сутки, без удаления')}
      ${toggleRow('autoLangEnabled', 'Авто-язык RU / EN', 'Англоязычным — капча и подсказки на EN')}
    </div>

    <div class="card">
      <div class="card-title">Фильтры контента</div>
      ${toggleRow('blockLinksNewbies', 'Сторонние ссылки новичкам', `Разрешены @боты и Топ-${state.builtInDomainsCount} сайтов`)}
      ${toggleRow('mediaQuarantineNewbies', 'Медиа-карантин новичкам', 'Фото, видео, стикеры, гифки, кружочки')}
      ${toggleRow('blockForwardsNewbies', 'Пересылки новичкам', 'Запрет репостов до доверия')}
      ${toggleRow('blockChannels', 'Бан чужих каналов', 'Свой привязанный канал не трогает')}
      ${toggleRow('antifloodEnabled', 'Антифлуд', 'Мут 10 мин. при >5 сообщ. / 10 сек')}
      ${toggleRow('deleteService', 'Чистить вход/выход', 'Удаляет системные уведомления')}
      ${toggleRow('votebanEnabled', 'Голосование /voteban', 'Участники могут репортить спамеров')}
    </div>

    <div class="card">
      <div class="card-title">Пороги</div>
      <div class="row">
        <div><div class="row-label">⏳ Таймаут капчи (сек)</div></div>
        <div class="stepper">
          <button data-step="captchaTimeoutSec" data-delta="-30">−</button>
          <span>${s.captchaTimeoutSec}с</span>
          <button data-step="captchaTimeoutSec" data-delta="30">+</button>
        </div>
      </div>
      <div class="row">
        <div><div class="row-label">🤝 Сообщений до доверия</div></div>
        <div class="stepper">
          <button data-step="trustMessages" data-delta="-1">−</button>
          <span>${s.trustMessages}</span>
          <button data-step="trustMessages" data-delta="1">+</button>
        </div>
      </div>
      <div class="row">
        <div><div class="row-label">⚠️ Варнов до бана</div></div>
        <div class="stepper">
          <button data-step="maxWarns" data-delta="-1">−</button>
          <span>${s.maxWarns}</span>
          <button data-step="maxWarns" data-delta="1">+</button>
        </div>
      </div>
      <div class="row">
        <div><div class="row-label">⚖️ Голосов для /voteban</div></div>
        <div class="stepper">
          <button data-step="votebanThreshold" data-delta="-1">−</button>
          <span>${s.votebanThreshold}</span>
          <button data-step="votebanThreshold" data-delta="1">+</button>
        </div>
      </div>
    </div>

    <div class="card">
      <div class="card-title">Тексты чата</div>
      <div class="field">
        <label>Приветствие после капчи (пусто = выкл., {user} = имя)</label>
        <textarea id="welcomeInput" placeholder="Добро пожаловать, {user}!">${esc(s.welcomeText || '')}</textarea>
      </div>
      <div class="field">
        <label>Правила чата (/rules, поддерживается HTML)</label>
        <textarea id="rulesInput">${esc(s.rulesText || '')}</textarea>
      </div>
      <div style="display:flex; gap:8px;">
        <button class="btn full" id="saveTextsBtn">Сохранить тексты</button>
        <button class="btn secondary" id="resetRecBtn">🛡️ Сброс</button>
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
            <button class="btn sm secondary" data-mod="unban" data-uid="${l.userId}">↩️ Разбан</button>
            <button class="btn sm secondary" data-mod="trust" data-uid="${l.userId}">🤝 Доверие</button>
            <button class="btn sm danger" data-mod="ban" data-uid="${l.userId}">🔨 Бан</button>
          </div>
        ` : ''}
      </div>
    `).join('')
    : '<div class="empty">Логов пока нет — в чате всё спокойно 🌿</div>';

  return `
    <div class="card">
      <div class="card-title">Быстрое действие по User ID</div>
      <div class="input-row">
        <input id="quickUid" type="number" placeholder="Числовой user_id" />
      </div>
      <div style="display:flex; gap:6px; flex-wrap:wrap;">
        <button class="btn sm danger" id="qBan">🔨 Бан</button>
        <button class="btn sm secondary" id="qUnban">↩️ Разбан</button>
        <button class="btn sm secondary" id="qMute">🔇 Мут 1ч</button>
        <button class="btn sm secondary" id="qTrust">🤝 Доверие</button>
      </div>
    </div>
    <div class="card">
      <div class="card-title">Последние 40 событий</div>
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
      <div class="card-title">Стоп-слова (${words.length})</div>
      <div class="input-row">
        <input id="newWordInput" type="text" placeholder="Новая стоп-фраза..." />
        <button class="btn" id="addWordBtn">+</button>
      </div>
      <div class="chips">
        ${words.map((w) => `
          <span class="chip">${esc(w)} <button data-del-word="${esc(w)}">×</button></span>
        `).join('') || '<span class="sub">Пусто</span>'}
      </div>
    </div>

    <div class="card">
      <div class="card-title">Свои разрешённые домены (+${state.builtInDomainsCount} встроенных)</div>
      <div class="input-row">
        <input id="newAllowDom" type="text" placeholder="example.com" />
        <button class="btn" id="addAllowDomBtn">+</button>
      </div>
      <div class="chips">
        ${allow.map((d) => `
          <span class="chip allow">${esc(d)} <button data-del-allow="${esc(d)}">×</button></span>
        `).join('') || '<span class="sub">Нет дополнительных доменов</span>'}
      </div>
    </div>

    <div class="card">
      <div class="card-title">Заблокированные домены (перекрывают Топ-${state.builtInDomainsCount})</div>
      <div class="input-row">
        <input id="newBlockDom" type="text" placeholder="badsite.xyz" />
        <button class="btn danger" id="addBlockDomBtn">+</button>
      </div>
      <div class="chips">
        ${block.map((d) => `
          <span class="chip block">${esc(d)} <button data-del-block="${esc(d)}">×</button></span>
        `).join('') || '<span class="sub">Нет заблокированных вручную</span>'}
      </div>
    </div>
  `;
}

function renderTriggersTab() {
  const list = state.triggers || [];
  return `
    <div class="card">
      <div class="card-title">Добавить FAQ-триггер</div>
      <div class="field">
        <label>Ключевые слова (через запятую)</label>
        <input id="trigKw" type="text" placeholder="подписка, как подключить, how to join" />
      </div>
      <div class="field">
        <label>Ответ на русском (HTML ок)</label>
        <textarea id="trigRu" placeholder="Все подробности и ссылки — в закрепе канала!"></textarea>
      </div>
      <div class="field">
        <label>Ответ на английском (опционально)</label>
        <textarea id="trigEn" placeholder="Check the pinned post in our channel for full details!"></textarea>
      </div>
      <button class="btn full" id="addTrigBtn">⚡ Добавить триггер</button>
    </div>

    <div class="card">
      <div class="card-title">Активные триггеры (${list.length})</div>
      ${list.length ? list.map((tr) => `
        <div class="log-item">
          <div class="log-top">
            <b>${esc(tr.keyword)}</b>
            <button class="btn sm danger" data-del-trig="${tr.id}">Удалить</button>
          </div>
          <div class="log-meta">RU: ${esc(tr.replyRu)}</div>
          ${tr.replyEn ? `<div class="log-meta">EN: ${esc(tr.replyEn)}</div>` : ''}
        </div>
      `).join('') : '<div class="empty">Триггеров пока нет.</div>'}
    </div>
  `;
}

function renderAiTab() {
  const s = state.settings;
  const isKilo = (s.aiProvider || 'kilo') === 'kilo';
  return `
    <div class="card">
      <div class="card-title">ИИ-фильтр скрытого спама</div>
      <p class="row-desc" style="margin-top:0">
        Проверяет первые сообщения новичков на нативную рекламу, скам и скрытые воронки.
        По умолчанию работает через <b>Kilo Gateway ($0 без API-ключа)</b> с авто-фолбеком (Solar Mini → Particle-1 → Kilo Auto).
      </p>
      ${toggleRow('aiSpamEnabled', 'Включить ИИ-фильтр', isKilo ? 'Kilo Gateway · $0 без ключа ✅' : (state.hasAiKey ? 'API-ключ сохранён ✅' : 'Добавь API-ключ ниже'))}
      <div class="field" style="margin-top:10px">
        <label>Провайдер</label>
        <select id="aiProvider">
          <option value="kilo" ${isKilo ? 'selected' : ''}>Kilo Gateway ($0 без ключа)</option>
          <option value="openrouter" ${s.aiProvider === 'openrouter' ? 'selected' : ''}>OpenRouter (свой ключ)</option>
          <option value="gemini" ${s.aiProvider === 'gemini' ? 'selected' : ''}>Google Gemini (свой ключ)</option>
          <option value="openai" ${s.aiProvider === 'openai' ? 'selected' : ''}>OpenAI (свой ключ)</option>
        </select>
      </div>
      <div class="field">
        <label>Модель</label>
        <input id="aiModel" type="text" value="${esc(s.aiModel || 'upstage/solar-mini-4-5-free')}" />
      </div>
      <div class="field">
        <label>API-ключ (${isKilo ? 'для Kilo не нужен' : (state.hasAiKey ? 'уже задан — оставь пустым' : 'не задан')})</label>
        <input id="aiKey" type="password" placeholder="${isKilo ? 'Не требуется для Kilo Gateway' : 'sk-or-... / AIza... / sk-...'}" />
      </div>
      <div style="display:flex; gap:8px;">
        <button class="btn full" id="saveAiBtn">Сохранить ИИ</button>
        ${state.hasAiKey ? '<button class="btn danger" id="clearAiBtn">Удалить ключ</button>' : ''}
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

  const saveTexts = document.getElementById('saveTextsBtn');
  if (saveTexts) {
    saveTexts.addEventListener('click', () => {
      patchSettings({
        welcomeText: document.getElementById('welcomeInput').value,
        rulesText: document.getElementById('rulesInput').value,
      }, 'Тексты сохранены');
    });
  }

  const resetRec = document.getElementById('resetRecBtn');
  if (resetRec) {
    resetRec.addEventListener('click', () => {
      patchSettings({ resetRecommended: true }, '🛡️ Применена рекомендуемая защита');
    });
  }

  // Mod actions in logs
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
    if (!uid) return showToast('Введи числовой user_id');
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

  // Filters
  document.getElementById('addWordBtn')?.addEventListener('click', async () => {
    const val = document.getElementById('newWordInput').value.trim();
    if (!val) return;
    try {
      const res = await callApi('manageLists', { kind: 'word', op: 'add', value: val });
      state.settings.stopWords = res.stopWords;
      renderHeader();
      renderTab();
      showToast('✅ Добавлено');
    } catch (e) { showToast('❌ ' + e.message); }
  });

  root.querySelectorAll('button[data-del-word]').forEach((b) => {
    b.addEventListener('click', async () => {
      try {
        const res = await callApi('manageLists', { kind: 'word', op: 'remove', value: b.dataset.delWord });
        state.settings.stopWords = res.stopWords;
        renderHeader();
        renderTab();
        showToast('🗑️ Удалено');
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
      showToast('✅ Домен разрешён');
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
      showToast('🚫 Домен заблокирован');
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

  // Triggers
  document.getElementById('addTrigBtn')?.addEventListener('click', async () => {
    const keyword = document.getElementById('trigKw').value.trim();
    const replyRu = document.getElementById('trigRu').value.trim();
    const replyEn = document.getElementById('trigEn').value.trim();
    if (!keyword || !replyRu) return showToast('Заполни ключ и ответ RU');
    try {
      const res = await callApi('manageLists', { kind: 'trigger', op: 'add', keyword, replyRu, replyEn });
      state.triggers = res.triggers;
      renderTab();
      showToast('⚡ Триггер добавлен');
    } catch (e) { showToast('❌ ' + e.message); }
  });

  root.querySelectorAll('button[data-del-trig]').forEach((b) => {
    b.addEventListener('click', async () => {
      try {
        const res = await callApi('manageLists', { kind: 'trigger', op: 'remove', id: Number(b.dataset.delTrig) });
        state.triggers = res.triggers;
        renderTab();
        showToast('🗑️ Триггер удалён');
      } catch (e) { showToast('❌ ' + e.message); }
    });
  });

  // AI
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
    patchSettings(payload, '🤖 Настройки ИИ сохранены');
  });

  document.getElementById('clearAiBtn')?.addEventListener('click', () => {
    patchSettings({ clearAiKey: true }, '🗑️ Ключ удалён, ИИ выключен');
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
    document.getElementById('content').innerHTML = '<div class="loader">Загрузка...</div>';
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
  patchSettings({ raidMinutes: active ? 0 : 30 }, active ? '🟢 Анти-рейд выключен' : '🚨 Анти-рейд включён на 30 мин');
});

document.getElementById('raidStopBtn').addEventListener('click', () => {
  patchSettings({ raidMinutes: 0 }, '🟢 Анти-рейд выключен');
});

loadDashboard();
