# 🛡️ TG Serverless Guard

**Личный бот-модератор и антиспам для чата Telegram-канала — работает на 100% внутри [Telegram Serverless](https://core.telegram.org/bots/serverless), вообще без VPS, Docker и внешних серверов ($0 хостинг + $0 ИИ-фильтр).**

> **EN:** Self-hosted personal Telegram group/channel-comments moderation bot + Mini App Admin Dashboard running **100% natively on Telegram Serverless** — zero VPS, zero Docker, zero hosting bills, built-in SQLite + cron schedules + keyless $0 AI spam filtering.

---

## ✨ Возможности / Features

- **☁️ 100% без сервера (Telegram Serverless):** код, встроенная SQLite-БД, фоновые задачи (`tasks`), крон-расписания (`schedules`) и фронтенд **Mini App Админки** хостятся напрямую на серверах Telegram (`tgcloud.ai`).
- **🙈 Тихие ответы (Ephemeral Messages — Bot API 10.2+):** когда бот удаляет сообщение новичка, выдаёт предупреждение, отвечает на `/rules` или FAQ-триггер, сообщение появляется прямо в чате с пометкой **«Видите только Вы»** — остальные участники чата не видят никакого спама от бота.
- **📱 Встроенная Mini App Админка:** тёмный нативный дашборд прямо в Telegram (`🛡️ Защита`, `📋 Логи`, `🚫 Фильтры`, `⚡ FAQ`, `🤖 ИИ`) с проверкой подписи `initData` (доступ только админам).
- **🤖 ИИ-антиспам ($0 без API-ключа):** из коробки подключён безключевой **Kilo Gateway** с авто-фолбеком (`upstage/solar-mini-4-5-free` → `particle-ai/particle-1:free` → `kilo-auto/free`) + опционально свой ключ **OpenRouter / Google Gemini / OpenAI**. Проверяет текст + имя автора у новичков.
- **🧩 Эмодзи-капча на вход и заявки (`chat_join_request`):** с таймаутом через фоновые задачи и авто-пропуском уже доверенных участников.
- **🛡️ Многослойный антиспам:**
  - Внешние базы спамеров **CAS** + **LoLs**
  - Проверка **био и личного канала** профиля новичка + спам-ников
  - Белый список **Топ-490+ популярных доменов** (Majestic Million + AI/Dev/RU) + разрешение `@...bot` и `t.me/...bot` + свои списки `/allowdomain` и `/blockdomain`
  - Защита от обходов: `edited_message`, внешние реплаи на чужие каналы (`external_reply`), инлайн-боты (`via_bot`), сообщения от чужих каналов (свой привязанный канал не трогает!)
  - Медиа-карантин новичков (фото, видео, гифки, стикеры, кружочки, опросы, сторис) до N обычных сообщений
  - 29 стартовых стоп-фраз с нормализацией гомоглифов (`cсылка в би0` → поймано)
  - Антифлуд, `/voteban`, кнопка **🚨 Анти-рейд**
- **🌐 Авто-язык RU / EN:** определяет язык по тексту и `language_code` (русским — на русском, англоязычным — на английском).
- **🔔 Логи в ЛС с откатом в 1 тап + дневная сводка:** карточки банов/удалений приходят владельцу в ЛС с кнопками **`[↩️ Разбанить]`** и **`[🤝 В доверенные]`**, плюс ежедневный дайджест в 21:00 МСК и авто-чистка БД по крону.
- **📢 Мягкая просьба подписаться на канал:** не удаляет сообщение — раз в сутки тихо (эфемерно) предлагает неподписанным участникам подписаться на ваш канал с кнопкой.

---

## 🚀 Запуск за 2 минуты (вообще без терминала — через GitHub Actions)

### Шаг 1. Включи Serverless в `@BotFather`
1. Открой `@BotFather` → выбери своего бота (или создай нового `/newbot`).
2. Зайди в **Serverless** → включи тумблер **Serverless**.
3. Зайди в **CLI Access** → скопируй **Access token** (выглядит как `app123456789:...` — это отдельный ключ для Serverless, не обычный Bot API токен).
4. Рекомендуется выключить Privacy Mode: **Bot Settings → Group Privacy → Turn off**.

### Шаг 2. Форкни и задеплой одной кнопкой
1. Нажми **Fork** в правом верхнем углу этого репозитория.
2. В своём форке открой **Settings → Secrets and variables → Actions**:
   - Вкладка **Secrets** → добавь секрет **`TGCLOUD_TOKEN`** со значением `app123456789:...` из `@BotFather`.
   - Вкладка **Variables** → добавь (опционально, можно настроить и позже):
     - `PRIMARY_CHAT_ID` — ID твоей супергруппы (например `-1001234567890`). Если не указывать, бот автоматически привяжется к первой группе, куда его добавят.
     - `OWNER_ID` — твой числовой Telegram User ID (узнать можно у бота командой `/id`).
     - `CHANNEL_ID` — ID твоего привязанного канала (например `-1009876543210`) — нужен для мягкой просьбы подписаться.
     - `CHANNEL_USERNAME` — юзернейм канала без `@` (например `mychannel`).
3. Открой вкладку **Actions** → выбери **Deploy to Telegram Serverless** → нажми **Run workflow**.

Готово! GitHub Actions сам:
- автоматически соберёт `MINI_APP_URL` (`https://app<id>.tgcloud.ai/`),
- зальёт все модули, Mini App админку и 2 крон-расписания в Telegram,
- накатит таблицы SQLite, синхронизирует вебхук и пропишет кнопку **`🛡️ Admin`** и список команд.

### Шаг 3. Добавь бота в чат
- Добавь своего бота в группу администратором (права: **удаление сообщений**, **бан/ограничение участников**, **приглашение**).
- Для мягкой просьбы подписаться на канал — добавь бота администратором в сам канал (права постинга можно все выключить).
- Открой личку с ботом и нажми `/start` или кнопку **`🛡️ Admin`** слева от поля ввода.

---

## 💻 Локальный запуск через CLI (альтернатива)

Требуется Node.js 18+:

```bash
git clone https://github.com/Anda4ka/tg-serverless-guard.git
cd tg-serverless-guard
npm install

# Отредактируй верхний блок в tgcloud/lib/config.js (PRIMARY_CHAT_ID, OWNER_IDS, MINI_APP_URL)
npx tgcloud login
npx tgcloud push
npx tgcloud migrate --yes
npx tgcloud run tasks/bootstrap '{}'
```

---

## ⌨️ Команды

| Команда | Где работает | Описание |
|---|---|---|
| `/settings` | Чат / ЛС | Панель настроек кнопками + ссылка на Mini App |
| `/raid [30m\|off]` | Чат / ЛС | Включить/выключить режим анти-рейда |
| `/ban [причина]` / `/unban <id>` | Чат / ЛС | Бан (реплаем или по ID) / разбан |
| `/mute [10m\|1h\|1d]` / `/unmute` | Чат / ЛС | Временный мут / снятие мута |
| `/warn [причина]` / `/unwarn` | Чат | Выдать/сбросить предупреждения (автобан при лимите) |
| `/trust` / `/untrust` | Чат | Выдать/снять статус доверенного |
| `/del` | Чат | Тихо удалить сообщение (реплаем) |
| `/voteban` / `/spam` | Чат | Голосование за бан спамера (админ банит сразу) |
| `/words`, `/addword`, `/delword` | Чат / ЛС | Управление стоп-словами |
| `/domains`, `/allowdomain`, `/blockdomain` | Чат / ЛС | Свои разрешённые и заблокированные домены |
| `/triggers`, `/addtrigger`, `/deltrigger` | Чат / ЛС | Двуязычные FAQ-триггеры (`ключ \| RU \| EN`) |
| `/rules`, `/setrules`, `/welcome` | Чат / ЛС | Правила чата (тихий ответ) и приветствие |
| `/setai kilo\|openrouter\|gemini\|off` | Чат / ЛС | Настройка ИИ-фильтра |
| `/stats`, `/id`, `/help` | Чат / ЛС | Статистика за 7 дней, ID, справка |

---

## 📁 Структура проекта

```text
tg-serverless-guard/
├── tgcloud.jsonc                  # Конфиг Mini App + cron-расписания (cleanup & digest)
├── .github/workflows/deploy.yml   # Автодеплой в Telegram Serverless в 1 клик
├── tgcloud/
│   ├── schema.js                  # SQLite-схема (chat_settings, members, captchas, votebans, mod_logs, triggers)
│   ├── handlers/                  # message, edited_message, callback_query, chat_member, chat_join_request
│   ├── tasks/                     # captchaTimeout, deleteMessage, closeVoteban, dailyCleanup, dailyDigest, bootstrap
│   ├── endpoints/                 # Авторизованные API Mini App (dashboard, updateSettings, manageLists, modAction)
│   └── lib/                       # antispam, allowedDomains (Top-490+), aiSpam, profileCheck, captcha, i18n, triggers, notify, ui, commands
└── webapp/                        # Mini App Admin Dashboard (HTML/CSS/JS, 0 зависимостей)
```

---

## 📄 License

MIT
