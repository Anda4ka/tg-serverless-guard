# 🛡️ TG Serverless Guard

**A full-featured Telegram group & channel-discussion moderation bot + native Mini App Admin Dashboard running 100% inside [Telegram Serverless](https://core.telegram.org/bots/serverless) — zero VPS, zero Docker, zero servers, $0 hosting, and $0 keyless AI anti-spam.**

---

## ✨ Features

- **☁️ 100% Serverless (Zero VPS):** Bot handlers, built-in SQLite database, background `tasks`, cron `schedules`, and the static **Mini App Admin Dashboard** are hosted directly on Telegram's infrastructure (`tgcloud.ai`).
- **🙈 Ephemeral Private Notices (Bot API 10.2+):** When the bot removes a newcomer's message, issues a warning, answers `/rules`, or fires an FAQ trigger, it replies **in-chat privately** (*"Only visible to you"*) — zero bot clutter in your public group.
- **📱 Native Telegram Mini App Admin Dashboard:** Clean dark UI inside Telegram (`🛡️ Shield`, `📋 Logs`, `🚫 Filters`, `⚡ FAQ`, `🤖 AI`) secured with cryptographic `initData` HMAC verification (group admins only).
- **🤖 $0 Keyless AI Anti-Spam (+ BYOK):** Ships ready out of the box with keyless **Kilo Gateway** auto-fallback (`upstage/solar-mini-4-5-free` → `particle-ai/particle-1:free` → `kilo-auto/free`), plus optional BYOK support for **OpenRouter**, **Google Gemini**, and **OpenAI**. Inspects both message text and suspicious display names.
- **🧩 Emoji CAPTCHA for Joins & Join Requests:** Supports both direct group joins (`chat_member`) and approval links (`chat_join_request`) with scheduled timeouts and automatic bypass for returning trusted members.
- **🛡️ Multi-Layer Anti-Spam:**
  - External spammer banlists: **CAS** (`api.cas.chat`) + **LoLs** (`api.lols.bot`)
  - **Newcomer profile inspection:** scans user bios, linked personal channels, and spam display names
  - **Top-490+ Domain Whitelist:** built-in Majestic Million + dev/AI popular domains, allows `@...bot` / `t.me/...bot` links, plus custom `/allowdomain` and `/blockdomain` lists
  - **Anti-bypass coverage:** checks `edited_message`, external channel quotes (`external_reply`), inline bot promo messages (`via_bot`), and messages sent on behalf of foreign channels (never touches your linked channel!)
  - **Newcomer media quarantine:** restricts photos, videos, GIFs, stickers, voice/video notes, polls, and stories until a member sends N clean messages
  - **Homoglyph-resistant stop-words:** catches obfuscated spam phrases (e.g. mixed Latin/Cyrillic lookalikes & zero-width characters)
  - **Anti-flood**, community `/voteban`, and 1-tap **🚨 Anti-Raid** lockdown
- **🌐 Auto Language Detection (EN / RU):** Automatically replies to members in English or Russian based on their Telegram `language_code` and message text (English default).
- **🔔 Owner DM Logs with 1-Tap Undo + Daily Digest:** Instant DM cards for bans and deletions with **`[↩️ Unban]`** and **`[🤝 Trust]`** buttons, plus a scheduled 24h digest and automatic DB cleanup.
- **📢 Soft Channel Subscription Nudge (Optional):** Never deletes messages — gently prompts unsubscribed members once every 24h via an ephemeral in-chat button to subscribe to your linked channel.

---

## 🚀 Deploy in 2 Minutes (Zero Terminal — GitHub Actions)

### Step 1. Enable Serverless in `@BotFather`
1. Open `@BotFather` and select your bot (or create a new one with `/newbot`).
2. Go to **Serverless** and toggle **Serverless** ON.
3. Open **CLI Access** and copy your **Access token** (looks like `app123456789:...` — this is the Serverless CLI token, separate from your regular Bot API token).
4. Disable Group Privacy so the bot can moderate all messages: **Bot Settings → Group Privacy → Turn off**.

### Step 2. Fork & Deploy with One Click
1. Click **Fork** in the top-right corner of this repository.
2. In your fork, open **Settings → Secrets and variables → Actions**:
   - Under **Secrets**, add **`TGCLOUD_TOKEN`** with the `app123456789:...` token from `@BotFather`.
   - Under **Variables** (all optional):
     - `PRIMARY_CHAT_ID` — your supergroup ID (e.g. `-1001234567890`). If omitted, the bot auto-binds to the first group where it is added.
     - `OWNER_ID` — your numeric Telegram user ID (send `/id` to the bot to find it).
     - `CHANNEL_ID` — your linked channel ID (e.g. `-1009876543210`) for the soft subscription nudge.
     - `CHANNEL_USERNAME` — your channel username without `@` (e.g. `mychannel`).
     - `AUTO_DEPLOY` — set to `true` if you also want automatic deploys on every `git push` to `main`.
3. Open the **Actions** tab → select **CI & Deploy to Telegram Serverless** → click **Run workflow**.

That's it! The workflow automatically:
- validates JS syntax,
- derives your Mini App URL (`https://app<id>.tgcloud.ai/`),
- pushes all handlers, tasks, endpoints, cron schedules, and the Mini App dashboard to Telegram,
- runs SQLite migrations, syncs the webhook, and registers the **`🛡️ Admin`** menu button + bot commands.

### Step 3. Add the Bot to Your Group
- Add your bot to your group as an **Administrator** (permissions: **Delete messages**, **Ban users**, **Invite users**).
- To enable the soft channel subscription nudge, also add the bot as an admin in your linked channel (all posting rights can stay off).
- Open a DM with your bot and tap `/start` or the **`🛡️ Admin`** menu button.

---

## 💻 Local CLI Deployment (Alternative)

Requires Node.js 18+:

```bash
git clone https://github.com/Anda4ka/tg-serverless-guard.git
cd tg-serverless-guard
npm install

# Edit the top config block in tgcloud/lib/config.js (PRIMARY_CHAT_ID, OWNER_IDS, MINI_APP_URL)
npx tgcloud login
npx tgcloud push
npx tgcloud migrate --yes
npx tgcloud run tasks/bootstrap '{}'
```

---

## ⌨️ Commands

| Command | Scope | Description |
|---|---|---|
| `/settings` | Group / DM | Inline settings panel + Mini App Admin Dashboard link |
| `/raid [30m\|off]` | Group / DM | Enable/disable Anti-Raid lockdown |
| `/ban [reason]` / `/unban <id>` | Group / DM | Ban (by reply or user ID) / unban |
| `/mute [10m\|1h\|1d]` / `/unmute` | Group / DM | Temporarily mute / unmute a user |
| `/warn [reason]` / `/unwarn` | Group | Issue or reset warnings (auto-ban at threshold) |
| `/trust` / `/untrust` | Group | Grant or revoke trusted member status |
| `/del` | Group | Silently delete the replied message |
| `/voteban` / `/spam` | Group | Start a community ban vote (instant ban if run by an admin) |
| `/words`, `/addword`, `/delword` | Group / DM | Manage custom stop-words |
| `/domains`, `/allowdomain`, `/blockdomain` | Group / DM | Manage custom domain whitelist & blocklist |
| `/triggers`, `/addtrigger`, `/deltrigger` | Group / DM | Manage FAQ auto-reply triggers (`keyword \| Reply \| Optional alt lang`) |
| `/rules`, `/setrules`, `/welcome` | Group / DM | View/edit chat rules (ephemeral reply) & welcome message |
| `/setai kilo\|openrouter\|gemini\|openai\|off` | Group / DM | Configure AI anti-spam provider & model |
| `/stats`, `/id`, `/help` | Group / DM | 7-day moderation stats, chat/user IDs, command help |

---

## 📁 Project Structure

```text
tg-serverless-guard/
├── tgcloud.jsonc                  # Mini App static hosting + cron schedules (cleanup & digest)
├── .github/workflows/deploy.yml   # Syntax CI check + 1-click Telegram Serverless deploy
├── tgcloud/
│   ├── schema.js                  # SQLite schema (chat_settings, members, captchas, votebans, mod_logs, triggers)
│   ├── handlers/                  # message, edited_message, callback_query, chat_member, chat_join_request
│   ├── tasks/                     # captchaTimeout, deleteMessage, closeVoteban, dailyCleanup, dailyDigest, bootstrap
│   ├── endpoints/                 # Authenticated Mini App API (dashboard, updateSettings, manageLists, modAction)
│   └── lib/                       # antispam, allowedDomains (Top-490+), aiSpam, profileCheck, captcha, i18n, triggers, notify, ui, commands
└── webapp/                        # Mini App Admin Dashboard (zero-dependency HTML/CSS/JS)
```

---

## 📄 License

MIT
