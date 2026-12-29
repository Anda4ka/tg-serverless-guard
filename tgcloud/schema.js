import { table, integer, text, boolean, json, index, uniqueIndex, sql } from 'sdk/db';

export const chatSettings = table('chat_settings', {
  chatId: integer('chat_id').primaryKey(),
  captchaEnabled: boolean('captcha_enabled').default(true),
  captchaTimeoutSec: integer('captcha_timeout_sec').default(120),
  casEnabled: boolean('cas_enabled').default(true),
  deleteService: boolean('delete_service').default(true),
  blockLinksNewbies: boolean('block_links_newbies').default(true),
  blockForwardsNewbies: boolean('block_forwards_newbies').default(true),
  blockChannels: boolean('block_channels').default(true),
  antifloodEnabled: boolean('antiflood_enabled').default(true),
  trustMessages: integer('trust_messages').default(3),
  maxWarns: integer('max_warns').default(3),
  votebanEnabled: boolean('voteban_enabled').default(true),
  votebanThreshold: integer('voteban_threshold').default(3),
  welcomeText: text('welcome_text').default(''),
  stopWords: json('stop_words').default([]),
  // v2 features
  dmLogsEnabled: boolean('dm_logs_enabled').default(true),
  profileCheckEnabled: boolean('profile_check_enabled').default(true),
  autoLangEnabled: boolean('auto_lang_enabled').default(true),
  mediaQuarantineNewbies: boolean('media_quarantine_newbies').default(true),
  raidModeUntil: integer('raid_mode_until').default(0),
  aiSpamEnabled: boolean('ai_spam_enabled').default(false),
  aiProvider: text('ai_provider').default('openrouter'),
  aiModel: text('ai_model').default('google/gemini-2.5-flash-lite'),
  allowedDomainsExtra: json('allowed_domains_extra').default([]),
  blockedDomainsExtra: json('blocked_domains_extra').default([]),
  rulesText: text('rules_text').default(''),
  subNudgeEnabled: boolean('sub_nudge_enabled').default(true),
  dailyDigestEnabled: boolean('daily_digest_enabled').default(true),
  updatedAt: integer('updated_at').default(sql`(unixepoch())`),
});

export const members = table('members', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  chatId: integer('chat_id').notNull(),
  userId: integer('user_id').notNull(),
  safeCount: integer('safe_count').default(0),
  trusted: boolean('trusted').default(false),
  warns: integer('warns').default(0),
  updatedAt: integer('updated_at').default(sql`(unixepoch())`),
}, (t) => ({
  chatUserUq: uniqueIndex('uq_members_chat_user').on(t.chatId, t.userId),
}));

export const captchas = table('captchas', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  chatId: integer('chat_id').notNull(),
  userId: integer('user_id').notNull(),
  kind: text('kind').notNull(), // 'member' | 'join_request'
  messageId: integer('message_id').default(0),
  dmChatId: integer('dm_chat_id').default(0),
  answer: text('answer').notNull(),
  attempts: integer('attempts').default(0),
  token: text('token').notNull(),
  expiresAt: integer('expires_at').notNull(),
}, (t) => ({
  chatUserIdx: index('idx_captchas_chat_user').on(t.chatId, t.userId),
  tokenIdx: index('idx_captchas_token').on(t.token),
}));

export const votebans = table('votebans', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  chatId: integer('chat_id').notNull(),
  targetUserId: integer('target_user_id').notNull(),
  targetMessageId: integer('target_message_id').default(0),
  pollMessageId: integer('poll_message_id').default(0),
  voters: json('voters').default([]),
  keepVoters: json('keep_voters').default([]),
  status: text('status').default('open'), // 'open' | 'banned' | 'cancelled' | 'expired'
  createdAt: integer('created_at').default(sql`(unixepoch())`),
}, (t) => ({
  chatStatusIdx: index('idx_votebans_chat_status').on(t.chatId, t.status),
}));

export const modLogs = table('mod_logs', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  chatId: integer('chat_id').notNull(),
  userId: integer('user_id').default(0),
  action: text('action').notNull(),
  reason: text('reason').default(''),
  actorId: integer('actor_id').default(0),
  createdAt: integer('created_at').default(sql`(unixepoch())`),
}, (t) => ({
  chatCreatedIdx: index('idx_mod_logs_chat_created').on(t.chatId, t.createdAt),
}));

export const triggers = table('triggers', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  chatId: integer('chat_id').notNull(),
  keyword: text('keyword').notNull(),
  replyRu: text('reply_ru').notNull(),
  replyEn: text('reply_en').default(''),
  enabled: boolean('enabled').default(true),
  createdAt: integer('created_at').default(sql`(unixepoch())`),
}, (t) => ({
  chatIdx: index('idx_triggers_chat').on(t.chatId),
}));
