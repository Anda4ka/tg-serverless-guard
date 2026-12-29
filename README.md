<p>
<picture>
  <source media="(max-width: 640px)" srcset="assets/hero-phone.webp">
  <img src="assets/hero.webp" width="100%" alt="Serverless Guard, a Telegram moderation bot with CAPTCHA, anti-spam and a Mini App dashboard. The dashboard shows weekly counts and protection switches.">
</picture>
</p>

Serverless Guard moderates a Telegram group or a channel's discussion chat. Admins manage it from a Mini App inside Telegram.

The bot, its database, its scheduled jobs and the dashboard all run on [Telegram Serverless](https://core.telegram.org/bots/serverless), so you do not need a separate VPS. You can deploy it from a fork with GitHub Actions.

[Deploy](#deploy) · [Settings](#settings) · [Commands](#commands) · [Data and services](#data-and-third-party-services) · [Troubleshooting](#troubleshooting)

## What it moderates

| When | What the bot does |
| :--- | :--- |
| **Someone joins** | Checks the account against a spammer banlist, then mutes the member until they pass an emoji CAPTCHA. They get two attempts and 120 seconds. |
| **Someone requests to join** | Sends the CAPTCHA in a private chat and approves or declines the request. |
| **A newcomer posts** | Removes media, forwards, quotes from other channels, inline-bot posts and links outside a built-in list of 491 domains. Links to Telegram bots are allowed. |
| **A newcomer looks like spam** | Checks the display name, bio, linked personal channel and message text. Clear matches are banned; a suspicious link in a profile is only reported to the owner. |
| **Anyone uses a stop-word** | Deletes the message and adds a warning. Three warnings lead to a ban. Common lookalike letters and hidden characters are normalized first. |
| **Anyone floods** | Mutes the member for 10 minutes after more than 5 messages in 10 seconds. |
| **A foreign channel posts** | Deletes the message and bans that channel. Your own linked channel is exempt. |
| **A raid starts** | `/raid` removes new joiners, declines join requests and deletes messages from untrusted members for 30 minutes, or for as long as you set, up to 24 hours. |

Edited messages go through the same content filters. Group admins and other bots are not moderated.

## What members see

- **Limits end quickly.** A newcomer becomes trusted after 3 clean text messages, and trusted members skip the CAPTCHA if they return.
- **Notices stay private.** Notices from the filters, `/rules` and FAQ replies are visible only to the person they are for. If Telegram rejects a private notice, the bot posts a normal message and deletes it shortly after.
- **English or Russian.** The CAPTCHA and notices follow the member's language.
- **Members can act too.** `/voteban` opens a 5-minute vote, and 3 votes ban the spammer.

## Admin dashboard

<img src="assets/dashboard.webp" width="100%" alt="Three dashboard tabs side by side: Guard with protection switches, Logs with recent events and quick actions, and Filters with stop-words.">

<sub>The real dashboard, shown with demo data.</sub>

**Guard** holds the switches and limits, **Logs** shows the last 40 events with Unban, Trust and Ban buttons, **Filters** edits stop-words and domains, **FAQ** sets automatic replies, and **AI** picks the spam-check provider.

Every request is checked on the server: Telegram verifies who is calling, and the bot confirms that they are an admin of the group.

## Deploy

1. **Turn on Serverless.** In [@BotFather](https://t.me/BotFather), open your bot, then **Serverless**, and switch it on. Under **CLI Access**, copy the **Access token**. It looks like `app123456789:...` and is not the same as the bot's API token.
2. **Let the bot read the group.** In **Bot Settings → Group Privacy**, choose **Turn off**.
3. **Fork this repository.** In the fork, open **Settings → Secrets and variables → Actions** and add the token as a secret named `TGCLOUD_TOKEN`.
4. **Add your variables.** On the **Variables** tab, set `OWNER_ID` to your numeric Telegram user ID. The other [variables](#deployment-variables) are optional.
5. **Open a private chat with the bot** and press **Start**, so that it is allowed to message you. It will not answer yet.
6. **Run the workflow.** In the **Actions** tab, enable workflows if GitHub asks, open **CI & Deploy to Telegram Serverless** and click **Run workflow**. It deploys the bot and the dashboard, creates the database tables and registers the commands.
7. **Add the bot to your group** as an admin with the [permissions below](#group-permissions), then post any message there so the bot can bind to the group.
8. **Send `/start` to the bot** in the private chat. It replies with the settings panel and a button for the dashboard.

If you do not know your user ID, deploy without `OWNER_ID`, send `/id` to the bot, add the variable and run the workflow again.

### Deployment variables

| Variable | What it sets |
| :--- | :--- |
| `OWNER_ID` | Who receives moderation alerts, the daily digest and the dashboard menu button. Separate several IDs with commas. |
| `PRIMARY_CHAT_ID` | The group to moderate, for example `-1001234567890`. Without it, the bot binds to the first group it receives an update from. |
| `CHANNEL_ID`, `CHANNEL_USERNAME` | Your channel, for an optional private reminder to subscribe, at most once a day per member. |
| `AUTO_DEPLOY` | Set to `true` to deploy on every push to `main`. |

<details>
<summary><b>Deploy from a terminal instead</b></summary>

<br>

You need Node.js 18 or newer.

```bash
git clone https://github.com/Anda4ka/tg-serverless-guard.git
cd tg-serverless-guard
npm install
```

Edit the block at the top of [`tgcloud/lib/config.js`](tgcloud/lib/config.js): set `OWNER_IDS`, and set `MINI_APP_URL` to `https://app<id>.tgcloud.ai/`, where `app<id>` is the first part of your access token. Then deploy:

```bash
npx tgcloud login
npx tgcloud push
npx tgcloud migrate --yes
npx tgcloud run tasks/bootstrap '{}'
```

</details>

## Settings

### Group permissions

| Admin right | Why the bot needs it |
| :--- | :--- |
| **Delete messages** | Remove spam, join notices and its own expired messages. |
| **Ban users** | Ban, mute and hold newcomers until they pass the CAPTCHA. |
| **Invite users** | Approve or decline join requests. |

For the subscription reminder, also make the bot an admin of your channel. It does not need any posting rights there.

### Defaults worth checking

One deployment moderates one group. You can change all of these in the dashboard.

| Setting | Default |
| :--- | :--- |
| CAPTCHA time limit | 120 seconds |
| Clean messages before a member is trusted | 3 |
| Warnings before a ban | 3 |
| Votes needed for `/voteban` | 3 |
| Alerts to the owner, with Unban and Trust buttons | On |
| Daily digest at 18:00 UTC | On, skipped when nothing happened |
| AI spam check for newcomers | On, through Kilo Gateway |

The AI check sends newcomers' messages to an outside service. Turn it off with `/setai off` or in the **AI** tab if that does not suit your group.

## Commands

Admin commands work in the group. Those marked **DM** also work in a private chat with the bot.

| Command | What it does |
| :--- | :--- |
| `/settings` · **DM** | Opens the settings panel and the dashboard link. |
| `/raid [30m\|off]` · **DM** | Starts or stops raid mode. |
| `/ban`, `/unban`, `/mute [10m\|1h\|1d]`, `/unmute` · **DM** | Acts on a replied-to member or a user ID. In a private chat, use the ID. |
| `/warn`, `/unwarn`, `/trust`, `/untrust`, `/del` | Manages warnings and trust, or deletes the replied-to message. |
| `/words`, `/addword`, `/delword` · **DM** | Edits stop-words. |
| `/domains`, `/allowdomain`, `/blockdomain` · **DM** | Edits your own allowed and blocked domains. |
| `/triggers`, `/addtrigger`, `/deltrigger` · **DM** | Edits FAQ replies: `/addtrigger keyword \| reply \| English reply`. |
| `/setrules`, `/welcome` · **DM** | Sets the rules and the welcome message. |
| `/setai kilo\|openrouter\|gemini\|openai\|off` · **DM** | Chooses the AI provider. Keys are stored per provider; send API keys only in a private chat. |
| `/setcas KEY\|off` · **DM** | Sets or removes the optional [CAS](https://cas.chat) API key (from `combot.org` → Settings → API key). |
| `/stats`, `/help` · **DM** | Shows 7-day totals or the command list. |

Members can use `/rules`, `/id` and `/voteban`. An admin's `/voteban` bans at once.

## Data and third-party services

The bot stores its data in your bot's own Telegram Serverless database and key-value storage.

| Stored | How long |
| :--- | :--- |
| Moderation log: user ID, action, reason and time | 30 days |
| Member state: user ID, trust, message count and warnings | Until you delete it |
| Settings, stop-words, domains and FAQ replies | Until you change them |
| Your AI provider keys (stored per provider) and optional CAS API key | Until you clear them in the **AI** tab or via `/setcas off` |

Message text is not saved in the database. Results of a profile check, which can quote the bio, are cached for 12 hours. Owner alerts quote up to 260 characters of the message in your private chat with the bot.

| Service | What it receives | When |
| :--- | :--- | :--- |
| [LoLs](https://lols.bot) | User ID | Someone joins or sends a first message, with banlists on |
| [CAS](https://cas.chat) | User ID | Same as LoLs, when a CAS API key is configured via `/setcas` |
| [Kilo Gateway](https://kilo.ai) | Display name and message text | A newcomer posts, with AI on and Kilo selected |
| [OpenRouter](https://openrouter.ai), [Gemini](https://ai.google.dev) or [OpenAI](https://platform.openai.com) | Display name and message text | A newcomer posts, with AI on and that provider selected; needs your own key |

- **CAS lookups are optional and require a Combot API key.** Get one at [combot.org](https://combot.org) → Settings → API key and run `/setcas YOUR_KEY` in a private chat with the bot. Without a key, CAS is skipped and LoLs still runs.
- **AI keys are isolated per provider.** Switching providers never sends one provider's key to another, and keyless Kilo never receives an `Authorization` header.
- **If a service is down, its check is skipped** and the other filters still run.
- **Prices and limits can change.** Kilo currently needs no key for the default model. Check the terms of Telegram Serverless and your AI provider before you rely on them.

## Troubleshooting

| Problem | What to check |
| :--- | :--- |
| **The workflow says `TGCLOUD_TOKEN` is missing** | Add it as a secret, not a variable, and use the token from **Serverless → CLI Access**. |
| **The bot ignores the group** | Check that it is an admin and Group Privacy is off. If it bound to another group first, set `PRIMARY_CHAT_ID` and deploy again. |
| **No alerts or menu button** | Set `OWNER_ID`, press **Start** in the bot's private chat and deploy again. |
| **The dashboard asks you to open it in Telegram** | Open it from the bot's menu button or `/settings`, not in a browser. |
| **The dashboard says "No group bound yet"** | Add the bot to the group as an admin and post a message there. |
| **The dashboard says "Admin access required"** | Your account must be an admin of the moderated group or listed in `OWNER_ID`. |
| **Join requests are not handled** | Give the bot the **Invite users** right. |
| **The bot stopped reacting after a webhook change** | Run `npx tgcloud webhook`, then `npx tgcloud webhook sync` if it reports a mismatch. |

## Working on the code

The bot is plain JavaScript with no runtime npm packages. Handlers, tasks, endpoints and shared modules are in [`tgcloud/`](tgcloud), and the dashboard is in [`webapp/`](webapp). Start with [AGENTS.md](AGENTS.md) for the platform rules and [docs/tgcloud-sdk.md](docs/tgcloud-sdk.md) for the SDK.

## License

[MIT](LICENSE)
