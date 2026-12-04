import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type {
  AIModeId,
  AIProviderId,
  ChartDataset,
  ChatMessage,
  CodeExecutionData,
  ConcreteProviderId,
  Conversation,
  GeminiModelId,
  GeneratedFileArtifact,
  GeneratedFileFormat,
  GeneratedImageAsset,
  ImageProviderId,
  MessageAttachment,
  ModelId,
  ReasoningLevel,
  SearchSource,
  TaskRouteKind,
  ThemeMode,
  TokenUsageStats,
  UILanguage,
  UserMemoryItem,
  UserProfile,
  UserSettings,
} from '../src/types/mirai.ts';

const dataDir = path.resolve(process.cwd(), 'data');
if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true });
}

const dbPath = path.join(dataDir, 'mirai.db');
const db = new DatabaseSync(dbPath);

db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;

  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    password_salt TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS sessions (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    expires_at INTEGER NOT NULL,
    created_at INTEGER NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS user_settings (
    user_id TEXT PRIMARY KEY,
    language TEXT NOT NULL DEFAULT 'auto',
    theme TEXT NOT NULL DEFAULT 'dark',
    model TEXT NOT NULL DEFAULT 'gemini-3.1-flash-lite',
    reasoning_level TEXT NOT NULL DEFAULT 'medium',
    voice_rate REAL NOT NULL DEFAULT 1.0,
    voice_name TEXT NOT NULL DEFAULT '',
    auto_speak INTEGER NOT NULL DEFAULT 0,
    voice_conversation_mode INTEGER NOT NULL DEFAULT 0,
    send_on_enter INTEGER NOT NULL DEFAULT 1,
    show_timestamps INTEGER NOT NULL DEFAULT 1,
    updated_at INTEGER NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS conversations (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    title TEXT NOT NULL,
    mode TEXT NOT NULL DEFAULT 'general',
    is_saved INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS messages (
    id TEXT PRIMARY KEY,
    conversation_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    role TEXT NOT NULL,
    content TEXT NOT NULL,
    attachments_json TEXT,
    sources_json TEXT,
    generated_images_json TEXT,
    generated_files_json TEXT,
    chart_data_json TEXT,
    execution_json TEXT,
    route_used TEXT,
    provider TEXT,
    model TEXT,
    usage_json TEXT,
    created_at INTEGER NOT NULL,
    FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE CASCADE,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS provider_configs (
    owner_key TEXT PRIMARY KEY,
    provider TEXT NOT NULL DEFAULT 'auto',
    groq_endpoint TEXT NOT NULL DEFAULT 'https://api.groq.com/openai/v1',
    groq_model TEXT NOT NULL DEFAULT '',
    groq_key_enc TEXT,
    groq_key_mask TEXT,
    gemini_model TEXT NOT NULL DEFAULT 'gemini-3.1-flash-lite',
    gemini_key_enc TEXT,
    gemini_key_mask TEXT,
    updated_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS generated_files (
    id TEXT PRIMARY KEY,
    owner_key TEXT NOT NULL,
    conversation_id TEXT,
    file_name TEXT NOT NULL,
    format TEXT NOT NULL,
    mime_type TEXT NOT NULL,
    size_bytes INTEGER NOT NULL,
    title TEXT NOT NULL,
    summary TEXT,
    preview_outline_json TEXT,
    content_blob BLOB NOT NULL,
    created_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS user_memories (
    id TEXT PRIMARY KEY,
    owner_key TEXT NOT NULL,
    fact TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
  CREATE INDEX IF NOT EXISTS idx_conversations_user_updated ON conversations(user_id, updated_at DESC);
  CREATE INDEX IF NOT EXISTS idx_messages_conversation_created ON messages(conversation_id, created_at ASC);
  CREATE INDEX IF NOT EXISTS idx_generated_files_owner ON generated_files(owner_key, created_at DESC);
  CREATE INDEX IF NOT EXISTS idx_user_memories_owner ON user_memories(owner_key, created_at DESC);
`);

function ensureColumn(table: string, column: string, definition: string): void {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
  if (!cols.some((c) => c.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

ensureColumn('user_settings', 'voice_conversation_mode', 'INTEGER NOT NULL DEFAULT 0');
ensureColumn('user_settings', 'voice_name', "TEXT NOT NULL DEFAULT ''");
ensureColumn('user_settings', 'provider', "TEXT NOT NULL DEFAULT 'auto'");
ensureColumn('user_settings', 'groq_model', "TEXT NOT NULL DEFAULT ''");
ensureColumn('messages', 'sources_json', 'TEXT');
ensureColumn('messages', 'generated_images_json', 'TEXT');
ensureColumn('messages', 'generated_files_json', 'TEXT');
ensureColumn('messages', 'chart_data_json', 'TEXT');
ensureColumn('messages', 'execution_json', 'TEXT');
ensureColumn('messages', 'route_used', 'TEXT');
ensureColumn('messages', 'provider', 'TEXT');
ensureColumn('messages', 'usage_json', 'TEXT');
ensureColumn('provider_configs', 'image_provider', "TEXT NOT NULL DEFAULT 'auto'");
ensureColumn('provider_configs', 'cloudflare_account_id_enc', 'TEXT');
ensureColumn('provider_configs', 'cloudflare_account_mask', 'TEXT');
ensureColumn('provider_configs', 'cloudflare_token_enc', 'TEXT');
ensureColumn('provider_configs', 'cloudflare_token_mask', 'TEXT');
ensureColumn('provider_configs', 'nvidia_key_enc', 'TEXT');
ensureColumn('provider_configs', 'nvidia_key_mask', 'TEXT');
ensureColumn('provider_configs', 'pollinations_key_enc', 'TEXT');
ensureColumn('provider_configs', 'pollinations_key_mask', 'TEXT');

export interface UserRecord extends UserProfile {
  passwordHash: string;
  passwordSalt: string;
}

export function createUser(user: UserRecord): void {
  db.prepare(
    `INSERT INTO users (id, name, email, password_hash, password_salt, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`
  ).run(
    user.id,
    user.name,
    user.email.toLowerCase(),
    user.passwordHash,
    user.passwordSalt,
    user.createdAt
  );

  db.prepare(`INSERT INTO user_settings (user_id, updated_at) VALUES (?, ?)`).run(
    user.id,
    user.createdAt
  );
}

export function findUserByEmail(email: string): UserRecord | null {
  const row = db
    .prepare(
      `SELECT id, name, email, password_hash, password_salt, created_at
       FROM users WHERE email = ?`
    )
    .get(email.toLowerCase()) as
    | {
        id: string;
        name: string;
        email: string;
        password_hash: string;
        password_salt: string;
        created_at: number;
      }
    | undefined;

  if (!row) return null;
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    passwordHash: row.password_hash,
    passwordSalt: row.password_salt,
    createdAt: row.created_at,
  };
}

export function findUserById(id: string): UserProfile | null {
  const row = db
    .prepare(`SELECT id, name, email, created_at FROM users WHERE id = ?`)
    .get(id) as { id: string; name: string; email: string; created_at: number } | undefined;

  if (!row) return null;
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    createdAt: row.created_at,
  };
}

export function updateUserName(userId: string, name: string): UserProfile | null {
  db.prepare(`UPDATE users SET name = ? WHERE id = ?`).run(name, userId);
  return findUserById(userId);
}

export function createSession(id: string, userId: string, expiresAt: number, createdAt: number): void {
  db.prepare(
    `INSERT INTO sessions (id, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)`
  ).run(id, userId, expiresAt, createdAt);
}

export function getValidSession(sessionId: string, now: number): { userId: string } | null {
  const row = db
    .prepare(`SELECT user_id, expires_at FROM sessions WHERE id = ?`)
    .get(sessionId) as { user_id: string; expires_at: number } | undefined;

  if (!row) return null;
  if (row.expires_at < now) {
    db.prepare(`DELETE FROM sessions WHERE id = ?`).run(sessionId);
    return null;
  }
  return { userId: row.user_id };
}

export function deleteSession(sessionId: string): void {
  db.prepare(`DELETE FROM sessions WHERE id = ?`).run(sessionId);
}

export function getUserSettings(userId: string): UserSettings {
  const row = db
    .prepare(
      `SELECT language, theme, provider, model, groq_model, reasoning_level, voice_rate, voice_name, auto_speak, voice_conversation_mode, send_on_enter, show_timestamps
       FROM user_settings WHERE user_id = ?`
    )
    .get(userId) as
    | {
        language: string;
        theme: string;
        provider: string;
        model: string;
        groq_model: string;
        reasoning_level: string;
        voice_rate: number;
        voice_name: string;
        auto_speak: number;
        voice_conversation_mode: number;
        send_on_enter: number;
        show_timestamps: number;
      }
    | undefined;

  if (!row) {
    return {
      language: 'auto',
      theme: 'dark',
      provider: 'auto',
      model: 'gemini-3.1-flash-lite',
      groqModel: '',
      reasoningLevel: 'medium',
      voiceRate: 1.0,
      voiceName: '',
      autoSpeak: false,
      voiceConversationMode: false,
      sendOnEnter: true,
      showTimestamps: true,
    };
  }

  const provider: AIProviderId =
    row.provider === 'groq' || row.provider === 'gemini' ? row.provider : 'auto';

  return {
    language: row.language as UILanguage,
    theme: row.theme as ThemeMode,
    provider,
    model:
      row.model === 'gemini-4-hydrogen'
        ? ('gemini-4-hydrogen' as GeminiModelId)
        : ('gemini-3.1-flash-lite' as GeminiModelId),
    groqModel: row.groq_model || '',
    reasoningLevel: row.reasoning_level as ReasoningLevel,
    voiceRate: row.voice_rate,
    voiceName: row.voice_name || '',
    autoSpeak: Boolean(row.auto_speak),
    voiceConversationMode: Boolean(row.voice_conversation_mode),
    sendOnEnter: Boolean(row.send_on_enter),
    showTimestamps: Boolean(row.show_timestamps),
  };
}

export function saveUserSettings(userId: string, settings: UserSettings): UserSettings {
  const now = Date.now();
  db.prepare(
    `INSERT INTO user_settings (
      user_id, language, theme, provider, model, groq_model, reasoning_level, voice_rate, voice_name, auto_speak, voice_conversation_mode, send_on_enter, show_timestamps, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(user_id) DO UPDATE SET
      language = excluded.language,
      theme = excluded.theme,
      provider = excluded.provider,
      model = excluded.model,
      groq_model = excluded.groq_model,
      reasoning_level = excluded.reasoning_level,
      voice_rate = excluded.voice_rate,
      voice_name = excluded.voice_name,
      auto_speak = excluded.auto_speak,
      voice_conversation_mode = excluded.voice_conversation_mode,
      send_on_enter = excluded.send_on_enter,
      show_timestamps = excluded.show_timestamps,
      updated_at = excluded.updated_at`
  ).run(
    userId,
    settings.language,
    settings.theme,
    settings.provider,
    settings.model,
    settings.groqModel || '',
    settings.reasoningLevel,
    settings.voiceRate,
    settings.voiceName || '',
    settings.autoSpeak ? 1 : 0,
    settings.voiceConversationMode ? 1 : 0,
    settings.sendOnEnter ? 1 : 0,
    settings.showTimestamps ? 1 : 0,
    now
  );
  return getUserSettings(userId);
}

// --- Encrypted Server-Side Provider Config Storage ---
const ENCRYPTION_KEY = crypto
  .createHash('sha256')
  .update(
    process.env.PROVIDER_ENCRYPTION_KEY ||
      process.env.SESSION_SECRET ||
      crypto.randomBytes(32).toString('hex')
  )
  .digest();

export function maskApiKey(rawKey: string): string {
  const trimmed = rawKey.trim();
  if (!trimmed) return '';
  if (trimmed.length <= 8) return '••••••••';
  return `${trimmed.slice(0, 4)}••••${trimmed.slice(-4)}`;
}

function encryptSecret(plaintext: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', ENCRYPTION_KEY, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
}

function decryptSecret(payload: string | null | undefined): string | null {
  if (!payload) return null;
  const parts = payload.split(':');
  if (parts.length !== 3) return null;
  try {
    const [ivHex, tagHex, dataHex] = parts;
    const decipher = crypto.createDecipheriv(
      'aes-256-gcm',
      ENCRYPTION_KEY,
      Buffer.from(ivHex, 'hex')
    );
    decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(dataHex, 'hex')),
      decipher.final(),
    ]);
    return decrypted.toString('utf8');
  } catch {
    return null;
  }
}

export interface StoredProviderConfig {
  ownerKey: string;
  preferredProvider: AIProviderId;
  groqEndpoint: string;
  groqModel: string;
  groqApiKey: string | null;
  groqKeyMask: string | null;
  geminiModel: GeminiModelId;
  geminiApiKey: string | null;
  geminiKeyMask: string | null;
  preferredImageProvider: ImageProviderId;
  cloudflareAccountId: string | null;
  cloudflareAccountMask: string | null;
  cloudflareApiToken: string | null;
  cloudflareTokenMask: string | null;
  nvidiaApiKey: string | null;
  nvidiaKeyMask: string | null;
  pollinationsApiKey: string | null;
  pollinationsKeyMask: string | null;
  updatedAt: number;
}

function normalizeImageProviderPref(raw: string | null | undefined): ImageProviderId {
  if (
    raw === 'cloudflare' ||
    raw === 'nvidia' ||
    raw === 'pollinations' ||
    raw === 'gemini_paid'
  ) {
    return raw;
  }
  return 'auto';
}

export function getProviderConfigRecord(ownerKey: string): StoredProviderConfig {
  const row = db
    .prepare(
      `SELECT owner_key, provider, groq_endpoint, groq_model, groq_key_enc, groq_key_mask,
              gemini_model, gemini_key_enc, gemini_key_mask,
              image_provider, cloudflare_account_id_enc, cloudflare_account_mask,
              cloudflare_token_enc, cloudflare_token_mask,
              nvidia_key_enc, nvidia_key_mask,
              pollinations_key_enc, pollinations_key_mask,
              updated_at
       FROM provider_configs WHERE owner_key = ?`
    )
    .get(ownerKey) as
    | {
        owner_key: string;
        provider: string;
        groq_endpoint: string;
        groq_model: string;
        groq_key_enc: string | null;
        groq_key_mask: string | null;
        gemini_model: string;
        gemini_key_enc: string | null;
        gemini_key_mask: string | null;
        image_provider: string | null;
        cloudflare_account_id_enc: string | null;
        cloudflare_account_mask: string | null;
        cloudflare_token_enc: string | null;
        cloudflare_token_mask: string | null;
        nvidia_key_enc: string | null;
        nvidia_key_mask: string | null;
        pollinations_key_enc: string | null;
        pollinations_key_mask: string | null;
        updated_at: number;
      }
    | undefined;

  if (!row) {
    return {
      ownerKey,
      preferredProvider: 'auto',
      groqEndpoint: 'https://api.groq.com/openai/v1',
      groqModel: '',
      groqApiKey: null,
      groqKeyMask: null,
      geminiModel: 'gemini-3.1-flash-lite',
      geminiApiKey: null,
      geminiKeyMask: null,
      preferredImageProvider: 'auto',
      cloudflareAccountId: null,
      cloudflareAccountMask: null,
      cloudflareApiToken: null,
      cloudflareTokenMask: null,
      nvidiaApiKey: null,
      nvidiaKeyMask: null,
      pollinationsApiKey: null,
      pollinationsKeyMask: null,
      updatedAt: 0,
    };
  }

  const groqDecrypted = decryptSecret(row.groq_key_enc);
  const geminiDecrypted = decryptSecret(row.gemini_key_enc);
  const cfAccDecrypted = decryptSecret(row.cloudflare_account_id_enc);
  const cfTokDecrypted = decryptSecret(row.cloudflare_token_enc);
  const nvidiaDecrypted = decryptSecret(row.nvidia_key_enc);
  const pollDecrypted = decryptSecret(row.pollinations_key_enc);

  return {
    ownerKey: row.owner_key,
    preferredProvider:
      row.provider === 'groq' || row.provider === 'gemini' ? row.provider : 'auto',
    groqEndpoint: row.groq_endpoint || 'https://api.groq.com/openai/v1',
    groqModel: row.groq_model || '',
    groqApiKey: groqDecrypted,
    groqKeyMask: groqDecrypted ? row.groq_key_mask : null,
    geminiModel:
      row.gemini_model === 'gemini-4-hydrogen' ? 'gemini-4-hydrogen' : 'gemini-3.1-flash-lite',
    geminiApiKey: geminiDecrypted,
    geminiKeyMask: geminiDecrypted ? row.gemini_key_mask : null,
    preferredImageProvider: normalizeImageProviderPref(row.image_provider),
    cloudflareAccountId: cfAccDecrypted,
    cloudflareAccountMask: cfAccDecrypted ? row.cloudflare_account_mask : null,
    cloudflareApiToken: cfTokDecrypted,
    cloudflareTokenMask: cfTokDecrypted ? row.cloudflare_token_mask : null,
    nvidiaApiKey: nvidiaDecrypted,
    nvidiaKeyMask: nvidiaDecrypted ? row.nvidia_key_mask : null,
    pollinationsApiKey: pollDecrypted,
    pollinationsKeyMask: pollDecrypted ? row.pollinations_key_mask : null,
    updatedAt: row.updated_at,
  };
}

export function saveProviderConfigRecord(
  ownerKey: string,
  updates: {
    preferredProvider?: AIProviderId;
    groqEndpoint?: string;
    groqModel?: string;
    groqApiKey?: string;
    geminiModel?: GeminiModelId;
    geminiApiKey?: string;
    preferredImageProvider?: ImageProviderId;
    cloudflareAccountId?: string;
    cloudflareApiToken?: string;
    nvidiaApiKey?: string;
    pollinationsApiKey?: string;
  }
): StoredProviderConfig {
  const existing = getProviderConfigRecord(ownerKey);
  const row = db
    .prepare(
      `SELECT groq_key_enc, gemini_key_enc, cloudflare_account_id_enc, cloudflare_token_enc, nvidia_key_enc, pollinations_key_enc
       FROM provider_configs WHERE owner_key = ?`
    )
    .get(ownerKey) as
    | {
        groq_key_enc: string | null;
        gemini_key_enc: string | null;
        cloudflare_account_id_enc: string | null;
        cloudflare_token_enc: string | null;
        nvidia_key_enc: string | null;
        pollinations_key_enc: string | null;
      }
    | undefined;

  const nextProvider = updates.preferredProvider ?? existing.preferredProvider;
  const nextEndpoint = updates.groqEndpoint ?? existing.groqEndpoint;
  const nextGroqModel = updates.groqModel !== undefined ? updates.groqModel : existing.groqModel;
  const nextGeminiModel = updates.geminiModel ?? existing.geminiModel;
  const nextImageProvider = updates.preferredImageProvider ?? existing.preferredImageProvider;

  let nextGroqEnc = existing.groqApiKey ? row?.groq_key_enc ?? null : null;
  let nextGroqMask = existing.groqKeyMask;
  if (typeof updates.groqApiKey === 'string' && updates.groqApiKey.trim()) {
    const trimmed = updates.groqApiKey.trim();
    nextGroqEnc = encryptSecret(trimmed);
    nextGroqMask = maskApiKey(trimmed);
  }

  let nextGeminiEnc = existing.geminiApiKey ? row?.gemini_key_enc ?? null : null;
  let nextGeminiMask = existing.geminiKeyMask;
  if (typeof updates.geminiApiKey === 'string' && updates.geminiApiKey.trim()) {
    const trimmed = updates.geminiApiKey.trim();
    nextGeminiEnc = encryptSecret(trimmed);
    nextGeminiMask = maskApiKey(trimmed);
  }

  let nextCfAccEnc = existing.cloudflareAccountId ? row?.cloudflare_account_id_enc ?? null : null;
  let nextCfAccMask = existing.cloudflareAccountMask;
  if (typeof updates.cloudflareAccountId === 'string' && updates.cloudflareAccountId.trim()) {
    const trimmed = updates.cloudflareAccountId.trim();
    nextCfAccEnc = encryptSecret(trimmed);
    nextCfAccMask = maskApiKey(trimmed);
  }

  let nextCfTokEnc = existing.cloudflareApiToken ? row?.cloudflare_token_enc ?? null : null;
  let nextCfTokMask = existing.cloudflareTokenMask;
  if (typeof updates.cloudflareApiToken === 'string' && updates.cloudflareApiToken.trim()) {
    const trimmed = updates.cloudflareApiToken.trim();
    nextCfTokEnc = encryptSecret(trimmed);
    nextCfTokMask = maskApiKey(trimmed);
  }

  let nextNvidiaEnc = existing.nvidiaApiKey ? row?.nvidia_key_enc ?? null : null;
  let nextNvidiaMask = existing.nvidiaKeyMask;
  if (typeof updates.nvidiaApiKey === 'string' && updates.nvidiaApiKey.trim()) {
    const trimmed = updates.nvidiaApiKey.trim();
    nextNvidiaEnc = encryptSecret(trimmed);
    nextNvidiaMask = maskApiKey(trimmed);
  }

  let nextPollEnc = existing.pollinationsApiKey ? row?.pollinations_key_enc ?? null : null;
  let nextPollMask = existing.pollinationsKeyMask;
  if (typeof updates.pollinationsApiKey === 'string' && updates.pollinationsApiKey.trim()) {
    const trimmed = updates.pollinationsApiKey.trim();
    nextPollEnc = encryptSecret(trimmed);
    nextPollMask = maskApiKey(trimmed);
  }

  const now = Date.now();
  db.prepare(
    `INSERT INTO provider_configs (
      owner_key, provider, groq_endpoint, groq_model, groq_key_enc, groq_key_mask,
      gemini_model, gemini_key_enc, gemini_key_mask,
      image_provider, cloudflare_account_id_enc, cloudflare_account_mask,
      cloudflare_token_enc, cloudflare_token_mask,
      nvidia_key_enc, nvidia_key_mask,
      pollinations_key_enc, pollinations_key_mask,
      updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(owner_key) DO UPDATE SET
      provider = excluded.provider,
      groq_endpoint = excluded.groq_endpoint,
      groq_model = excluded.groq_model,
      groq_key_enc = excluded.groq_key_enc,
      groq_key_mask = excluded.groq_key_mask,
      gemini_model = excluded.gemini_model,
      gemini_key_enc = excluded.gemini_key_enc,
      gemini_key_mask = excluded.gemini_key_mask,
      image_provider = excluded.image_provider,
      cloudflare_account_id_enc = excluded.cloudflare_account_id_enc,
      cloudflare_account_mask = excluded.cloudflare_account_mask,
      cloudflare_token_enc = excluded.cloudflare_token_enc,
      cloudflare_token_mask = excluded.cloudflare_token_mask,
      nvidia_key_enc = excluded.nvidia_key_enc,
      nvidia_key_mask = excluded.nvidia_key_mask,
      pollinations_key_enc = excluded.pollinations_key_enc,
      pollinations_key_mask = excluded.pollinations_key_mask,
      updated_at = excluded.updated_at`
  ).run(
    ownerKey,
    nextProvider,
    nextEndpoint,
    nextGroqModel,
    nextGroqEnc,
    nextGroqMask,
    nextGeminiModel,
    nextGeminiEnc,
    nextGeminiMask,
    nextImageProvider,
    nextCfAccEnc,
    nextCfAccMask,
    nextCfTokEnc,
    nextCfTokMask,
    nextNvidiaEnc,
    nextNvidiaMask,
    nextPollEnc,
    nextPollMask,
    now
  );

  return getProviderConfigRecord(ownerKey);
}

export function clearProviderKeyRecord(
  ownerKey: string,
  provider: ConcreteProviderId
): StoredProviderConfig {
  if (provider === 'groq') {
    db.prepare(
      `UPDATE provider_configs SET groq_key_enc = NULL, groq_key_mask = NULL, updated_at = ? WHERE owner_key = ?`
    ).run(Date.now(), ownerKey);
  } else {
    db.prepare(
      `UPDATE provider_configs SET gemini_key_enc = NULL, gemini_key_mask = NULL, updated_at = ? WHERE owner_key = ?`
    ).run(Date.now(), ownerKey);
  }
  return getProviderConfigRecord(ownerKey);
}

export function clearImageProviderKeyRecord(
  ownerKey: string,
  provider: 'cloudflare' | 'nvidia' | 'pollinations'
): StoredProviderConfig {
  if (provider === 'cloudflare') {
    db.prepare(
      `UPDATE provider_configs
       SET cloudflare_account_id_enc = NULL, cloudflare_account_mask = NULL,
           cloudflare_token_enc = NULL, cloudflare_token_mask = NULL,
           updated_at = ?
       WHERE owner_key = ?`
    ).run(Date.now(), ownerKey);
  } else if (provider === 'nvidia') {
    db.prepare(
      `UPDATE provider_configs SET nvidia_key_enc = NULL, nvidia_key_mask = NULL, updated_at = ? WHERE owner_key = ?`
    ).run(Date.now(), ownerKey);
  } else {
    db.prepare(
      `UPDATE provider_configs SET pollinations_key_enc = NULL, pollinations_key_mask = NULL, updated_at = ? WHERE owner_key = ?`
    ).run(Date.now(), ownerKey);
  }
  return getProviderConfigRecord(ownerKey);
}

// --- Generated Files Persistence & Secure Retrieval ---
export function saveGeneratedFile(params: {
  id?: string;
  ownerKey: string;
  conversationId?: string | null;
  fileName: string;
  format: GeneratedFileFormat;
  mimeType: string;
  title: string;
  summary?: string;
  previewOutline?: string[];
  buffer: Buffer;
}): GeneratedFileArtifact {
  const id = params.id || crypto.randomUUID();
  const createdAt = Date.now();
  const safeFileName = params.fileName.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 140) || `mirai-document.${params.format}`;
  const sizeBytes = params.buffer.byteLength;

  db.prepare(
    `INSERT INTO generated_files (
      id, owner_key, conversation_id, file_name, format, mime_type, size_bytes, title, summary, preview_outline_json, content_blob, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    params.ownerKey,
    params.conversationId ?? null,
    safeFileName,
    params.format,
    params.mimeType,
    sizeBytes,
    params.title.slice(0, 200),
    params.summary?.slice(0, 800) ?? null,
    params.previewOutline ? JSON.stringify(params.previewOutline.slice(0, 25)) : null,
    new Uint8Array(params.buffer),
    createdAt
  );

  return {
    id,
    fileName: safeFileName,
    format: params.format,
    mimeType: params.mimeType,
    sizeBytes,
    title: params.title.slice(0, 200),
    summary: params.summary,
    previewOutline: params.previewOutline,
    downloadUrl: `/api/files/${id}/download`,
    createdAt,
  };
}

export function getGeneratedFileForOwner(
  fileId: string,
  ownerKey: string
): {
  id: string;
  fileName: string;
  format: GeneratedFileFormat;
  mimeType: string;
  sizeBytes: number;
  buffer: Buffer;
} | null {
  const row = db
    .prepare(
      `SELECT id, file_name, format, mime_type, size_bytes, content_blob
       FROM generated_files
       WHERE id = ? AND owner_key = ?`
    )
    .get(fileId, ownerKey) as
    | {
        id: string;
        file_name: string;
        format: string;
        mime_type: string;
        size_bytes: number;
        content_blob: Uint8Array;
      }
    | undefined;

  if (!row) return null;
  return {
    id: row.id,
    fileName: row.file_name,
    format: row.format as GeneratedFileFormat,
    mimeType: row.mime_type,
    sizeBytes: row.size_bytes,
    buffer: Buffer.from(row.content_blob),
  };
}

// --- Personal User Memory CRUD ---
export function listUserMemories(ownerKey: string): UserMemoryItem[] {
  const rows = db
    .prepare(
      `SELECT id, fact, created_at FROM user_memories WHERE owner_key = ? ORDER BY created_at DESC LIMIT 50`
    )
    .all(ownerKey) as Array<{ id: string; fact: string; created_at: number }>;

  return rows.map((r) => ({
    id: r.id,
    fact: r.fact,
    createdAt: r.created_at,
  }));
}

export function addUserMemory(ownerKey: string, fact: string): UserMemoryItem {
  const id = crypto.randomUUID();
  const createdAt = Date.now();
  const trimmed = fact.trim().slice(0, 400);
  db.prepare(
    `INSERT INTO user_memories (id, owner_key, fact, created_at) VALUES (?, ?, ?, ?)`
  ).run(id, ownerKey, trimmed, createdAt);
  return { id, fact: trimmed, createdAt };
}

export function deleteUserMemory(ownerKey: string, memoryId: string): boolean {
  const res = db
    .prepare(`DELETE FROM user_memories WHERE id = ? AND owner_key = ?`)
    .run(memoryId, ownerKey);
  return Number(res.changes) > 0;
}

export function clearUserMemories(ownerKey: string): void {
  db.prepare(`DELETE FROM user_memories WHERE owner_key = ?`).run(ownerKey);
}

export function listConversations(
  userId: string,
  options?: { search?: string; savedOnly?: boolean }
): Conversation[] {
  const search = options?.search?.trim().toLowerCase() ?? '';
  const savedOnly = options?.savedOnly ?? false;

  let sql = `
    SELECT c.id, c.title, c.mode, c.is_saved, c.created_at, c.updated_at,
           COUNT(m.id) AS message_count
    FROM conversations c
    LEFT JOIN messages m ON m.conversation_id = c.id
    WHERE c.user_id = ?
  `;
  const params: (string | number)[] = [userId];

  if (savedOnly) {
    sql += ` AND c.is_saved = 1`;
  }

  if (search) {
    sql += ` AND (LOWER(c.title) LIKE ? OR EXISTS (
      SELECT 1 FROM messages m2 WHERE m2.conversation_id = c.id AND LOWER(m2.content) LIKE ?
    ))`;
    params.push(`%${search}%`, `%${search}%`);
  }

  sql += ` GROUP BY c.id ORDER BY c.updated_at DESC LIMIT 200`;

  const rows = db.prepare(sql).all(...params) as Array<{
    id: string;
    title: string;
    mode: string;
    is_saved: number;
    created_at: number;
    updated_at: number;
    message_count: number;
  }>;

  return rows.map((row) => ({
    id: row.id,
    title: row.title,
    mode: row.mode as AIModeId,
    isSaved: Boolean(row.is_saved),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    messageCount: row.message_count,
  }));
}

export function getConversation(userId: string, conversationId: string): Conversation | null {
  const row = db
    .prepare(
      `SELECT id, title, mode, is_saved, created_at, updated_at
       FROM conversations WHERE id = ? AND user_id = ?`
    )
    .get(conversationId, userId) as
    | {
        id: string;
        title: string;
        mode: string;
        is_saved: number;
        created_at: number;
        updated_at: number;
      }
    | undefined;

  if (!row) return null;
  return {
    id: row.id,
    title: row.title,
    mode: row.mode as AIModeId,
    isSaved: Boolean(row.is_saved),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function createConversation(
  userId: string,
  conversation: { id: string; title: string; mode: AIModeId; isSaved?: boolean }
): Conversation {
  const now = Date.now();
  db.prepare(
    `INSERT INTO conversations (id, user_id, title, mode, is_saved, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(
    conversation.id,
    userId,
    conversation.title,
    conversation.mode,
    conversation.isSaved ? 1 : 0,
    now,
    now
  );

  return {
    id: conversation.id,
    title: conversation.title,
    mode: conversation.mode,
    isSaved: Boolean(conversation.isSaved),
    createdAt: now,
    updatedAt: now,
    messageCount: 0,
  };
}

export function updateConversation(
  userId: string,
  conversationId: string,
  updates: { title?: string; mode?: AIModeId; isSaved?: boolean }
): Conversation | null {
  const existing = getConversation(userId, conversationId);
  if (!existing) return null;

  const nextTitle = updates.title !== undefined ? updates.title : existing.title;
  const nextMode = updates.mode !== undefined ? updates.mode : existing.mode;
  const nextSaved = updates.isSaved !== undefined ? updates.isSaved : existing.isSaved;
  const now = Date.now();

  db.prepare(
    `UPDATE conversations SET title = ?, mode = ?, is_saved = ?, updated_at = ?
     WHERE id = ? AND user_id = ?`
  ).run(nextTitle, nextMode, nextSaved ? 1 : 0, now, conversationId, userId);

  return getConversation(userId, conversationId);
}

export function deleteConversation(userId: string, conversationId: string): boolean {
  const res = db
    .prepare(`DELETE FROM conversations WHERE id = ? AND user_id = ?`)
    .run(conversationId, userId);
  return Number(res.changes) > 0;
}

export function clearAllConversations(userId: string): void {
  db.prepare(`DELETE FROM conversations WHERE user_id = ?`).run(userId);
}

export function listMessages(userId: string, conversationId: string): ChatMessage[] {
  const rows = db
    .prepare(
      `SELECT id, conversation_id, role, content, attachments_json, sources_json, generated_images_json, generated_files_json, chart_data_json, execution_json, route_used, provider, model, usage_json, created_at
       FROM messages
       WHERE conversation_id = ? AND user_id = ?
       ORDER BY created_at ASC`
    )
    .all(conversationId, userId) as Array<{
    id: string;
    conversation_id: string;
    role: string;
    content: string;
    attachments_json: string | null;
    sources_json: string | null;
    generated_images_json: string | null;
    generated_files_json: string | null;
    chart_data_json: string | null;
    execution_json: string | null;
    route_used: string | null;
    provider: string | null;
    model: string | null;
    usage_json: string | null;
    created_at: number;
  }>;

  return rows.map((row) => {
    const safeParse = <T>(raw: string | null): T | undefined => {
      if (!raw) return undefined;
      try {
        return JSON.parse(raw) as T;
      } catch {
        return undefined;
      }
    };

    return {
      id: row.id,
      conversationId: row.conversation_id,
      role: row.role as 'user' | 'assistant',
      content: row.content,
      attachments: safeParse<MessageAttachment[]>(row.attachments_json),
      sources: safeParse<SearchSource[]>(row.sources_json),
      generatedImages: safeParse<GeneratedImageAsset[]>(row.generated_images_json),
      generatedFiles: safeParse<GeneratedFileArtifact[]>(row.generated_files_json),
      chartData: safeParse<ChartDataset[]>(row.chart_data_json),
      execution: safeParse<CodeExecutionData>(row.execution_json),
      routeUsed: (row.route_used as TaskRouteKind | null) ?? undefined,
      provider:
        row.provider === 'groq' || row.provider === 'gemini'
          ? (row.provider as ConcreteProviderId)
          : undefined,
      model: (row.model as ModelId | null) ?? undefined,
      usage: safeParse<TokenUsageStats>(row.usage_json),
      createdAt: row.created_at,
    };
  });
}

function sanitizeAttachmentsForStorage(
  attachments?: MessageAttachment[]
): MessageAttachment[] | undefined {
  if (!attachments || attachments.length === 0) return undefined;
  return attachments.map((att) => ({
    id: att.id,
    name: att.name,
    mimeType: att.mimeType,
    size: att.size,
    kind: att.kind,
    previewUrl:
      att.kind === 'image' && att.previewUrl && att.previewUrl.length <= 450_000
        ? att.previewUrl
        : undefined,
    extractedSummary: att.extractedSummary,
  }));
}

export function addMessage(userId: string, message: ChatMessage): ChatMessage {
  const sanitized = sanitizeAttachmentsForStorage(message.attachments);
  db.prepare(
    `INSERT INTO messages (
      id, conversation_id, user_id, role, content, attachments_json, sources_json, generated_images_json, generated_files_json, chart_data_json, execution_json, route_used, provider, model, usage_json, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    message.id,
    message.conversationId,
    userId,
    message.role,
    message.content,
    sanitized ? JSON.stringify(sanitized) : null,
    message.sources ? JSON.stringify(message.sources) : null,
    message.generatedImages ? JSON.stringify(message.generatedImages) : null,
    message.generatedFiles ? JSON.stringify(message.generatedFiles) : null,
    message.chartData ? JSON.stringify(message.chartData) : null,
    message.execution ? JSON.stringify(message.execution) : null,
    message.routeUsed ?? null,
    message.provider ?? null,
    message.model ?? null,
    message.usage ? JSON.stringify(message.usage) : null,
    message.createdAt
  );

  db.prepare(`UPDATE conversations SET updated_at = ? WHERE id = ? AND user_id = ?`).run(
    message.createdAt,
    message.conversationId,
    userId
  );

  return {
    ...message,
    attachments: sanitized,
  };
}

export function deleteMessage(userId: string, conversationId: string, messageId: string): boolean {
  const res = db
    .prepare(`DELETE FROM messages WHERE id = ? AND conversation_id = ? AND user_id = ?`)
    .run(messageId, conversationId, userId);
  return Number(res.changes) > 0;
}

export function truncateMessagesFrom(
  userId: string,
  conversationId: string,
  fromCreatedAt: number
): void {
  db.prepare(
    `DELETE FROM messages WHERE conversation_id = ? AND user_id = ? AND created_at >= ?`
  ).run(conversationId, userId, fromCreatedAt);
}
