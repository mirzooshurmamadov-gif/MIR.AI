import crypto from 'node:crypto';
import path from 'node:path';
import dotenv from 'dotenv';
import express from 'express';
import { createServer as createViteServer } from 'vite';
import {
  hashPassword,
  issueSessionToken,
  issueWorkspaceToken,
  optionalAuth,
  requireAuth,
  resolveProviderOwnerKey,
  revokeSessionToken,
  verifyPassword,
  type AuthenticatedRequest,
} from './server/auth.ts';
import {
  addMessage,
  addUserMemory,
  clearAllConversations,
  clearImageProviderKeyRecord,
  clearProviderKeyRecord,
  clearUserMemories,
  createConversation,
  createUser,
  deleteConversation,
  deleteMessage,
  deleteUserMemory,
  findUserByEmail,
  findUserById,
  getConversation,
  getGeneratedFileForOwner,
  getUserSettings,
  listConversations,
  listMessages,
  listUserMemories,
  saveProviderConfigRecord,
  saveUserSettings,
  truncateMessagesFrom,
  updateConversation,
  updateUserName,
} from './server/db.ts';
import {
  runCodeVerifiedChat,
  runSandboxedPython,
} from './server/services/codeExecutionService.ts';
import { analyzeStructuredAttachments } from './server/services/dataAnalysisService.ts';
import { generateWordDocument } from './server/services/documentGeneratorService.ts';
import {
  normalizeGeminiError,
  type IncomingHistoryMessage,
} from './server/services/geminiService.ts';
import { fetchGroqModels, validateGroqEndpoint } from './server/services/groqService.ts';
import {
  generateImageWithFreeProviders,
  getImageProvidersStatus,
  isPaidImageGenerationEnabled,
  testImageProviderConnection,
} from './server/services/imageGenerationService.ts';
import { ManagedAiError } from './server/services/modelManager.ts';
import {
  generateDirectPdfFromAnalysis,
  generatePdfDocument,
} from './server/services/pdfGeneratorService.ts';
import { generatePresentationDeck } from './server/services/presentationService.ts';
import {
  getGlobalHealthSummary,
  getProviderSettingsSummary,
  resolveEffectiveProviderConfig,
  streamMultiProviderChat,
  testProviderConnection,
} from './server/services/providerManager.ts';
import { generateExcelWorkbook } from './server/services/spreadsheetService.ts';
import { routeUserTask } from './server/services/taskRouter.ts';
import { streamWebSearchResponse } from './server/services/webSearchService.ts';
import {
  DEFAULT_USER_SETTINGS,
  type AIModeId,
  type AIProviderId,
  type ChartDataset,
  type ChatMessage,
  type CodeExecutionData,
  type ConcreteImageProviderId,
  type ConcreteProviderId,
  type GeminiModelId,
  type GeneratedFileArtifact,
  type GeneratedFileFormat,
  type ImageAspectRatio,
  type ImageProviderId,
  type ImageStylePreset,
  type MessageAttachment,
  type ModelId,
  type ReasoningLevel,
  type SearchSource,
  type ThemeMode,
  type TokenUsageStats,
  type UILanguage,
  type UserSettings,
} from './src/types/mirai.ts';

dotenv.config();

const VALID_MODES = new Set<AIModeId>([
  'general',
  'study',
  'coding',
  'writing',
  'translator',
  'math',
  'creative',
  'business',
  'data',
  'document',
  'image',
  'vision',
  'search',
  'pdf',
  'docx',
  'xlsx',
  'pptx',
]);
const VALID_LANGUAGES = new Set<UILanguage>(['auto', 'en', 'ru', 'tg']);
const VALID_THEMES = new Set<ThemeMode>(['dark', 'light']);
const VALID_PROVIDERS = new Set<AIProviderId>(['auto', 'groq', 'gemini']);
const VALID_MODELS = new Set<GeminiModelId>(['gemini-4-hydrogen', 'gemini-3.1-flash-lite']);
const VALID_REASONING = new Set<ReasoningLevel>(['low', 'medium', 'high']);
const VALID_ASPECT_RATIOS = new Set<ImageAspectRatio>(['1:1', '16:9', '9:16', '4:3', '3:4']);
const VALID_IMAGE_STYLES = new Set<ImageStylePreset>([
  'auto',
  'photorealistic',
  '3d',
  'anime',
  'digital_art',
  'logo',
  'product',
  'landscape',
  'portrait',
]);
const VALID_IMAGE_PROVIDERS = new Set<ImageProviderId>([
  'auto',
  'cloudflare',
  'nvidia',
  'pollinations',
  'gemini_paid',
]);

function deriveTitle(text: string, attachments?: MessageAttachment[]): string {
  const cleaned = text.replace(/\s+/g, ' ').trim();
  if (cleaned) {
    return cleaned.length > 56 ? `${cleaned.slice(0, 53)}...` : cleaned;
  }
  if (attachments && attachments.length > 0) {
    return `Analysis: ${attachments[0].name}`.slice(0, 56);
  }
  return 'New Conversation';
}

function validateSettingsInput(body: unknown, fallback: UserSettings): UserSettings {
  const raw = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
  const voiceRate =
    typeof raw.voiceRate === 'number' && Number.isFinite(raw.voiceRate)
      ? Math.min(1.8, Math.max(0.6, raw.voiceRate))
      : fallback.voiceRate;

  const groqModel =
    typeof raw.groqModel === 'string' ? raw.groqModel.trim().slice(0, 120) : fallback.groqModel;

  return {
    language: VALID_LANGUAGES.has(raw.language as UILanguage)
      ? (raw.language as UILanguage)
      : fallback.language,
    theme: VALID_THEMES.has(raw.theme as ThemeMode) ? (raw.theme as ThemeMode) : fallback.theme,
    provider: VALID_PROVIDERS.has(raw.provider as AIProviderId)
      ? (raw.provider as AIProviderId)
      : fallback.provider,
    model: VALID_MODELS.has(raw.model as GeminiModelId)
      ? (raw.model as GeminiModelId)
      : fallback.model,
    groqModel,
    reasoningLevel: VALID_REASONING.has(raw.reasoningLevel as ReasoningLevel)
      ? (raw.reasoningLevel as ReasoningLevel)
      : fallback.reasoningLevel,
    voiceRate,
    voiceName:
      typeof raw.voiceName === 'string' ? raw.voiceName.trim().slice(0, 120) : fallback.voiceName,
    autoSpeak: typeof raw.autoSpeak === 'boolean' ? raw.autoSpeak : fallback.autoSpeak,
    voiceConversationMode:
      typeof raw.voiceConversationMode === 'boolean'
        ? raw.voiceConversationMode
        : fallback.voiceConversationMode,
    sendOnEnter: typeof raw.sendOnEnter === 'boolean' ? raw.sendOnEnter : fallback.sendOnEnter,
    showTimestamps:
      typeof raw.showTimestamps === 'boolean' ? raw.showTimestamps : fallback.showTimestamps,
  };
}

async function startServer() {
  const app = express();
  const port = Number(process.env.PORT) || 3000;

  app.use(express.json({ limit: '25mb' }));

  app.get('/api/health', optionalAuth, (req: AuthenticatedRequest, res) => {
    const ownerKey = resolveProviderOwnerKey(req);
    const summary = getGlobalHealthSummary(ownerKey);
    const imageStatus = getImageProvidersStatus(ownerKey);
    res.json({
      status: 'ok',
      aiConfigured: summary.aiConfigured,
      groqConfigured: summary.groqConfigured,
      geminiConfigured: summary.geminiConfigured,
      preferredProvider: summary.preferredProvider,
      imageGenEnabled: imageStatus.imageGenEnabled,
      activeImageProvider: imageStatus.activeProvider,
      paidImageGenEnabled: isPaidImageGenerationEnabled(),
      models: ['gemini-3.1-flash-lite', 'gemini-4-hydrogen'],
      providers: summary.providers,
      modelHealth: summary.geminiModelHealth,
    });
  });

  // --- Guest Workspace Session (for isolated preview provider settings) ---
  app.post('/api/workspace/session', (_req, res) => {
    const { token } = issueWorkspaceToken();
    res.json({ workspaceToken: token });
  });

  // --- Multi-Provider AI Settings & Connection Testing ---
  app.get('/api/providers/status', optionalAuth, async (req: AuthenticatedRequest, res) => {
    const ownerKey = resolveProviderOwnerKey(req);
    const refreshModels = req.query.refresh === '1' || req.query.refresh === 'true';
    const summary = await getProviderSettingsSummary({ ownerKey, refreshModels });
    res.json(summary);
  });

  app.get('/api/providers/models', optionalAuth, async (req: AuthenticatedRequest, res) => {
    const ownerKey = resolveProviderOwnerKey(req);
    const cfg = resolveEffectiveProviderConfig(ownerKey);
    const refresh = req.query.refresh === '1' || req.query.refresh === 'true';

    if (!cfg.groq.apiKey) {
      res.json({ models: [], configured: false });
      return;
    }

    try {
      const result = await fetchGroqModels({
        apiKey: cfg.groq.apiKey,
        endpoint: cfg.groq.endpoint,
        forceRefresh: refresh,
      });
      res.json({
        configured: true,
        models: result.models,
        rateLimit: result.rateLimit,
      });
    } catch (err) {
      const normalized = normalizeGeminiError(err);
      res.status(normalized.status >= 400 ? normalized.status : 502).json({
        error: err instanceof Error ? err.message : 'Unable to fetch Groq models.',
        models: [],
      });
    }
  });

  app.put('/api/providers/config', optionalAuth, async (req: AuthenticatedRequest, res) => {
    const ownerKey = resolveProviderOwnerKey(req);
    if (!ownerKey) {
      res.status(401).json({ error: 'Valid workspace or user session required to save provider settings.' });
      return;
    }

    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as {
      preferredProvider?: unknown;
      groqEndpoint?: unknown;
      groqModel?: unknown;
      groqApiKey?: unknown;
      geminiModel?: unknown;
      geminiApiKey?: unknown;
    };

    let validatedEndpoint: string | undefined;
    if (typeof body.groqEndpoint === 'string' && body.groqEndpoint.trim()) {
      try {
        validatedEndpoint = validateGroqEndpoint(body.groqEndpoint);
      } catch (err) {
        res.status(400).json({
          error: err instanceof Error ? err.message : 'Invalid Groq API endpoint.',
        });
        return;
      }
    }

    const preferredProvider = VALID_PROVIDERS.has(body.preferredProvider as AIProviderId)
      ? (body.preferredProvider as AIProviderId)
      : undefined;
    const geminiModel = VALID_MODELS.has(body.geminiModel as GeminiModelId)
      ? (body.geminiModel as GeminiModelId)
      : undefined;
    const groqModel =
      typeof body.groqModel === 'string' ? body.groqModel.trim().slice(0, 120) : undefined;
    const groqApiKey =
      typeof body.groqApiKey === 'string' && body.groqApiKey.trim()
        ? body.groqApiKey.trim().slice(0, 256)
        : undefined;
    const geminiApiKey =
      typeof body.geminiApiKey === 'string' && body.geminiApiKey.trim()
        ? body.geminiApiKey.trim().slice(0, 256)
        : undefined;

    saveProviderConfigRecord(ownerKey, {
      preferredProvider,
      groqEndpoint: validatedEndpoint,
      groqModel,
      groqApiKey,
      geminiModel,
      geminiApiKey,
    });

    const summary = await getProviderSettingsSummary({
      ownerKey,
      refreshModels: Boolean(groqApiKey),
    });
    res.json(summary);
  });

  app.delete('/api/providers/key/:provider', optionalAuth, async (req: AuthenticatedRequest, res) => {
    const ownerKey = resolveProviderOwnerKey(req);
    if (!ownerKey) {
      res.status(401).json({ error: 'Valid workspace or user session required.' });
      return;
    }
    const target = req.params.provider;
    if (target !== 'groq' && target !== 'gemini') {
      res.status(400).json({ error: 'Invalid provider.' });
      return;
    }
    clearProviderKeyRecord(ownerKey, target);
    const summary = await getProviderSettingsSummary({ ownerKey });
    res.json(summary);
  });

  app.post('/api/providers/test', optionalAuth, async (req: AuthenticatedRequest, res) => {
    const ownerKey = resolveProviderOwnerKey(req);
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as {
      provider?: unknown;
      apiKey?: unknown;
      endpoint?: unknown;
      model?: unknown;
    };
    const targetProvider: ConcreteProviderId =
      body.provider === 'gemini' ? 'gemini' : 'groq';

    const result = await testProviderConnection({
      ownerKey,
      provider: targetProvider,
      apiKeyOverride: typeof body.apiKey === 'string' ? body.apiKey : undefined,
      endpointOverride: typeof body.endpoint === 'string' ? body.endpoint : undefined,
      modelOverride: typeof body.model === 'string' ? body.model : undefined,
    });

    const summary = await getProviderSettingsSummary({ ownerKey });
    res.json({ result, summary });
  });

  // --- Authentication ---
  app.post('/api/auth/register', (req, res) => {
    const body = req.body as { name?: unknown; email?: unknown; password?: unknown };
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    const password = typeof body.password === 'string' ? body.password : '';

    if (name.length < 2 || name.length > 80) {
      res.status(400).json({ error: 'Please enter your name (2–80 characters).' });
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 160) {
      res.status(400).json({ error: 'Please enter a valid email address.' });
      return;
    }
    if (password.length < 8 || password.length > 128) {
      res.status(400).json({ error: 'Password must be between 8 and 128 characters.' });
      return;
    }

    const existing = findUserByEmail(email);
    if (existing) {
      res.status(409).json({ error: 'An account with this email already exists. Please sign in.' });
      return;
    }

    const { hash, salt } = hashPassword(password);
    const userId = crypto.randomUUID();
    const now = Date.now();
    createUser({
      id: userId,
      name,
      email,
      passwordHash: hash,
      passwordSalt: salt,
      createdAt: now,
    });

    const { token } = issueSessionToken(userId);
    const user = findUserById(userId);
    const settings = getUserSettings(userId);
    res.status(201).json({ token, user, settings });
  });

  app.post('/api/auth/login', (req, res) => {
    const body = req.body as { email?: unknown; password?: unknown };
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    const password = typeof body.password === 'string' ? body.password : '';

    if (!email || !password) {
      res.status(400).json({ error: 'Email and password are required.' });
      return;
    }

    const userRecord = findUserByEmail(email);
    if (!userRecord || !verifyPassword(password, userRecord.passwordHash, userRecord.passwordSalt)) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    const { token } = issueSessionToken(userRecord.id);
    const settings = getUserSettings(userRecord.id);
    res.json({
      token,
      user: {
        id: userRecord.id,
        name: userRecord.name,
        email: userRecord.email,
        createdAt: userRecord.createdAt,
      },
      settings,
    });
  });

  app.post('/api/auth/logout', (req, res) => {
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
      revokeSessionToken(authHeader.slice(7).trim());
    }
    res.json({ ok: true });
  });

  app.get('/api/auth/me', requireAuth, (req: AuthenticatedRequest, res) => {
    const user = findUserById(req.userId!);
    if (!user) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }
    const settings = getUserSettings(req.userId!);
    res.json({ user, settings });
  });

  app.patch('/api/auth/profile', requireAuth, (req: AuthenticatedRequest, res) => {
    const body = req.body as { name?: unknown };
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    if (name.length < 2 || name.length > 80) {
      res.status(400).json({ error: 'Name must be between 2 and 80 characters.' });
      return;
    }
    const user = updateUserName(req.userId!, name);
    res.json({ user });
  });

  // --- Settings ---
  app.get('/api/settings', requireAuth, (req: AuthenticatedRequest, res) => {
    res.json({ settings: getUserSettings(req.userId!) });
  });

  app.put('/api/settings', requireAuth, (req: AuthenticatedRequest, res) => {
    const current = getUserSettings(req.userId!);
    const next = validateSettingsInput(req.body, current);
    const saved = saveUserSettings(req.userId!, next);
    res.json({ settings: saved });
  });

  // --- Conversations ---
  app.get('/api/conversations', requireAuth, (req: AuthenticatedRequest, res) => {
    const search = typeof req.query.search === 'string' ? req.query.search : undefined;
    const savedOnly = req.query.saved === '1' || req.query.saved === 'true';
    const conversations = listConversations(req.userId!, { search, savedOnly });
    res.json({ conversations });
  });

  app.post('/api/conversations', requireAuth, (req: AuthenticatedRequest, res) => {
    const body = req.body as {
      title?: unknown;
      mode?: unknown;
      messages?: ChatMessage[];
    };
    const mode = VALID_MODES.has(body.mode as AIModeId) ? (body.mode as AIModeId) : 'general';
    const title =
      typeof body.title === 'string' && body.title.trim()
        ? body.title.trim().slice(0, 120)
        : 'New Conversation';

    const convId = crypto.randomUUID();
    const conversation = createConversation(req.userId!, {
      id: convId,
      title,
      mode,
    });

    if (Array.isArray(body.messages)) {
      for (const m of body.messages.slice(0, 100)) {
        if (m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string') {
          addMessage(req.userId!, {
            id: typeof m.id === 'string' ? m.id : crypto.randomUUID(),
            conversationId: convId,
            role: m.role,
            content: m.content,
            attachments: m.attachments,
            sources: m.sources,
            generatedImages: m.generatedImages,
            generatedFiles: m.generatedFiles,
            chartData: m.chartData,
            execution: m.execution,
            routeUsed: m.routeUsed,
            provider: m.provider,
            model: m.model,
            usage: m.usage,
            createdAt: typeof m.createdAt === 'number' ? m.createdAt : Date.now(),
          });
        }
      }
    }

    res.status(201).json({
      conversation: getConversation(req.userId!, convId) ?? conversation,
      messages: listMessages(req.userId!, convId),
    });
  });

  app.get('/api/conversations/:id', requireAuth, (req: AuthenticatedRequest, res) => {
    const conversation = getConversation(req.userId!, req.params.id);
    if (!conversation) {
      res.status(404).json({ error: 'Conversation not found.' });
      return;
    }
    const messages = listMessages(req.userId!, conversation.id);
    res.json({ conversation, messages });
  });

  app.patch('/api/conversations/:id', requireAuth, (req: AuthenticatedRequest, res) => {
    const body = req.body as { title?: unknown; mode?: unknown; isSaved?: unknown };
    const updates: { title?: string; mode?: AIModeId; isSaved?: boolean } = {};

    if (typeof body.title === 'string') {
      const trimmed = body.title.trim();
      if (!trimmed || trimmed.length > 120) {
        res.status(400).json({ error: 'Title must be 1–120 characters.' });
        return;
      }
      updates.title = trimmed;
    }
    if (body.mode !== undefined) {
      if (!VALID_MODES.has(body.mode as AIModeId)) {
        res.status(400).json({ error: 'Invalid AI mode.' });
        return;
      }
      updates.mode = body.mode as AIModeId;
    }
    if (typeof body.isSaved === 'boolean') {
      updates.isSaved = body.isSaved;
    }

    const updated = updateConversation(req.userId!, req.params.id, updates);
    if (!updated) {
      res.status(404).json({ error: 'Conversation not found.' });
      return;
    }
    res.json({ conversation: updated });
  });

  app.delete('/api/conversations/:id', requireAuth, (req: AuthenticatedRequest, res) => {
    const ok = deleteConversation(req.userId!, req.params.id);
    if (!ok) {
      res.status(404).json({ error: 'Conversation not found.' });
      return;
    }
    res.json({ ok: true });
  });

  app.delete('/api/conversations', requireAuth, (req: AuthenticatedRequest, res) => {
    clearAllConversations(req.userId!);
    res.json({ ok: true });
  });

  app.delete(
    '/api/conversations/:id/messages/:messageId',
    requireAuth,
    (req: AuthenticatedRequest, res) => {
      const conv = getConversation(req.userId!, req.params.id);
      if (!conv) {
        res.status(404).json({ error: 'Conversation not found.' });
        return;
      }
      const deleted = deleteMessage(req.userId!, conv.id, req.params.messageId);
      if (!deleted) {
        res.status(404).json({ error: 'Message not found.' });
        return;
      }
      res.json({ ok: true });
    }
  );

  app.post(
    '/api/conversations/:id/messages/truncate',
    requireAuth,
    (req: AuthenticatedRequest, res) => {
      const conv = getConversation(req.userId!, req.params.id);
      if (!conv) {
        res.status(404).json({ error: 'Conversation not found.' });
        return;
      }
      const fromCreatedAt = Number((req.body as { fromCreatedAt?: unknown }).fromCreatedAt);
      if (!Number.isFinite(fromCreatedAt)) {
        res.status(400).json({ error: 'Valid timestamp is required.' });
        return;
      }
      truncateMessagesFrom(req.userId!, conv.id, fromCreatedAt);
      res.json({ ok: true });
    }
  );

  // --- Sandboxed Python Code Execution Endpoint ---
  app.post('/api/code/execute', optionalAuth, async (req: AuthenticatedRequest, res) => {
    const body = req.body as { code?: unknown; language?: unknown };
    const code = typeof body.code === 'string' ? body.code : '';
    const language = typeof body.language === 'string' ? body.language.toLowerCase() : 'python';

    if (!code.trim() || code.length > 50_000) {
      res.status(400).json({ error: 'Please provide valid code (up to 50,000 characters).' });
      return;
    }
    if (language !== 'python' && language !== 'py') {
      res.status(400).json({
        error:
          'Sandboxed live execution currently supports Python. Other languages can be edited, copied, downloaded, or analyzed with MIR.AI.',
      });
      return;
    }

    const ownerKey = resolveProviderOwnerKey(req);
    const cfg = resolveEffectiveProviderConfig(ownerKey);
    if (!cfg.gemini.apiKey) {
      res.status(503).json({
        error:
          'Sandboxed Python execution requires a Gemini API key in Settings > AI Provider Settings (or GEMINI_API_KEY in Secrets).',
      });
      return;
    }

    try {
      const result = await runSandboxedPython(code, cfg.gemini.apiKey);
      res.json({ execution: result });
    } catch (error) {
      const normalized = normalizeGeminiError(error);
      res.status(normalized.status).json({
        error: normalized.message,
        diagnostics: normalized.diagnostics,
      });
    }
  });

  // --- Generated File Download Endpoint (Scoped strictly by ownerKey) ---
  app.get('/api/files/:id/download', optionalAuth, (req: AuthenticatedRequest, res) => {
    const ownerKey = resolveProviderOwnerKey(req);
    if (!ownerKey) {
      res.status(401).json({ error: 'Valid workspace or user session required.' });
      return;
    }

    const file = getGeneratedFileForOwner(req.params.id, ownerKey);
    if (!file) {
      res.status(404).json({ error: 'Generated file not found.' });
      return;
    }

    res.setHeader('Content-Type', file.mimeType);
    res.setHeader('Content-Disposition', `attachment; filename="${file.fileName}"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Length', String(file.sizeBytes));
    res.send(file.buffer);
  });

  // --- Personal Memory Controls ---
  app.get('/api/memories', optionalAuth, (req: AuthenticatedRequest, res) => {
    const ownerKey = resolveProviderOwnerKey(req);
    if (!ownerKey) {
      res.json({ memories: [] });
      return;
    }
    res.json({ memories: listUserMemories(ownerKey) });
  });

  app.post('/api/memories', optionalAuth, (req: AuthenticatedRequest, res) => {
    const ownerKey = resolveProviderOwnerKey(req);
    if (!ownerKey) {
      res.status(401).json({ error: 'Valid workspace or user session required.' });
      return;
    }
    const fact = typeof (req.body as { fact?: unknown })?.fact === 'string'
      ? (req.body as { fact: string }).fact.trim()
      : '';
    if (fact.length < 2 || fact.length > 400) {
      res.status(400).json({ error: 'Memory fact must be between 2 and 400 characters.' });
      return;
    }
    const memory = addUserMemory(ownerKey, fact);
    res.status(201).json({ memory });
  });

  app.delete('/api/memories/:id', optionalAuth, (req: AuthenticatedRequest, res) => {
    const ownerKey = resolveProviderOwnerKey(req);
    if (!ownerKey) {
      res.status(401).json({ error: 'Valid workspace or user session required.' });
      return;
    }
    const deleted = deleteUserMemory(ownerKey, req.params.id);
    if (!deleted) {
      res.status(404).json({ error: 'Memory item not found.' });
      return;
    }
    res.json({ ok: true });
  });

  app.delete('/api/memories', optionalAuth, (req: AuthenticatedRequest, res) => {
    const ownerKey = resolveProviderOwnerKey(req);
    if (!ownerKey) {
      res.status(401).json({ error: 'Valid workspace or user session required.' });
      return;
    }
    clearUserMemories(ownerKey);
    res.json({ ok: true });
  });

  // --- Free Image Generation Provider Config & Studio Endpoints ---
  app.get('/api/images/providers', optionalAuth, (req: AuthenticatedRequest, res) => {
    const ownerKey = resolveProviderOwnerKey(req);
    res.json(getImageProvidersStatus(ownerKey));
  });

  app.put('/api/images/providers/config', optionalAuth, (req: AuthenticatedRequest, res) => {
    const ownerKey = resolveProviderOwnerKey(req);
    if (!ownerKey) {
      res.status(401).json({ error: 'Valid workspace or user session required.' });
      return;
    }

    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as {
      preferredImageProvider?: unknown;
      cloudflareAccountId?: unknown;
      cloudflareApiToken?: unknown;
      nvidiaApiKey?: unknown;
      pollinationsApiKey?: unknown;
    };

    const preferredImageProvider = VALID_IMAGE_PROVIDERS.has(
      body.preferredImageProvider as ImageProviderId
    )
      ? (body.preferredImageProvider as ImageProviderId)
      : undefined;

    const cleanField = (val: unknown, maxLen = 256): string | undefined =>
      typeof val === 'string' && val.trim() ? val.trim().slice(0, maxLen) : undefined;

    const cloudflareAccountId = cleanField(body.cloudflareAccountId, 128);
    if (cloudflareAccountId && !/^[a-f0-9-]{16,64}$/i.test(cloudflareAccountId)) {
      res.status(400).json({ error: 'Invalid Cloudflare Account ID format.' });
      return;
    }

    saveProviderConfigRecord(ownerKey, {
      preferredImageProvider,
      cloudflareAccountId,
      cloudflareApiToken: cleanField(body.cloudflareApiToken),
      nvidiaApiKey: cleanField(body.nvidiaApiKey),
      pollinationsApiKey: cleanField(body.pollinationsApiKey),
    });

    res.json(getImageProvidersStatus(ownerKey));
  });

  app.delete('/api/images/providers/key/:provider', optionalAuth, (req: AuthenticatedRequest, res) => {
    const ownerKey = resolveProviderOwnerKey(req);
    if (!ownerKey) {
      res.status(401).json({ error: 'Valid workspace or user session required.' });
      return;
    }
    const target = req.params.provider;
    if (target !== 'cloudflare' && target !== 'nvidia' && target !== 'pollinations') {
      res.status(400).json({ error: 'Invalid image provider.' });
      return;
    }
    clearImageProviderKeyRecord(ownerKey, target);
    res.json(getImageProvidersStatus(ownerKey));
  });

  app.post('/api/images/providers/test', optionalAuth, async (req: AuthenticatedRequest, res) => {
    const ownerKey = resolveProviderOwnerKey(req);
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as {
      provider?: unknown;
    };
    const rawProvider = body.provider;
    if (
      rawProvider !== 'cloudflare' &&
      rawProvider !== 'nvidia' &&
      rawProvider !== 'pollinations' &&
      rawProvider !== 'gemini_paid'
    ) {
      res.status(400).json({ error: 'Valid image provider is required.' });
      return;
    }

    const result = await testImageProviderConnection({
      ownerKey,
      provider: rawProvider as ConcreteImageProviderId,
    });
    res.json({ result, status: getImageProvidersStatus(ownerKey) });
  });

  app.post('/api/images/generate', optionalAuth, async (req: AuthenticatedRequest, res) => {
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as {
      prompt?: unknown;
      aspectRatio?: unknown;
      style?: unknown;
      provider?: unknown;
    };
    const prompt = typeof body.prompt === 'string' ? body.prompt.trim() : '';
    if (!prompt || prompt.length > 2000) {
      res.status(400).json({ error: 'Please provide an image prompt (1–2000 characters).' });
      return;
    }

    const aspectRatio = VALID_ASPECT_RATIOS.has(body.aspectRatio as ImageAspectRatio)
      ? (body.aspectRatio as ImageAspectRatio)
      : '1:1';
    const style = VALID_IMAGE_STYLES.has(body.style as ImageStylePreset)
      ? (body.style as ImageStylePreset)
      : 'auto';
    const providerOverride = VALID_IMAGE_PROVIDERS.has(body.provider as ImageProviderId)
      ? (body.provider as ImageProviderId)
      : undefined;

    const ownerKey = resolveProviderOwnerKey(req);

    try {
      const result = await generateImageWithFreeProviders({
        ownerKey,
        prompt,
        aspectRatio,
        style,
        providerOverride,
      });
      res.json(result);
    } catch (error) {
      res.status(502).json({
        error: error instanceof Error ? error.message : 'Unable to generate image.',
      });
    }
  });

  // --- Streaming Intelligent Chat & Multi-Provider Router Endpoint ---
  app.post('/api/chat', optionalAuth, async (req: AuthenticatedRequest, res) => {
    const body = req.body as {
      conversationId?: string;
      mode?: AIModeId;
      language?: UILanguage;
      provider?: AIProviderId;
      model?: GeminiModelId;
      groqModel?: string;
      reasoningLevel?: ReasoningLevel;
      webSearch?: boolean;
      imageAspectRatio?: ImageAspectRatio;
      imageStyle?: ImageStylePreset;
      isRegenerate?: boolean;
      isRetry?: boolean;
      userMessage?: {
        id?: string;
        content: string;
        attachments?: MessageAttachment[];
        createdAt?: number;
      };
      history?: IncomingHistoryMessage[];
    };

    const selectedMode: AIModeId = VALID_MODES.has(body.mode as AIModeId)
      ? (body.mode as AIModeId)
      : 'general';
    const language: UILanguage = VALID_LANGUAGES.has(body.language as UILanguage)
      ? (body.language as UILanguage)
      : 'auto';
    const preferredProvider: AIProviderId | undefined = VALID_PROVIDERS.has(
      body.provider as AIProviderId
    )
      ? (body.provider as AIProviderId)
      : undefined;
    const model: GeminiModelId = VALID_MODELS.has(body.model as GeminiModelId)
      ? (body.model as GeminiModelId)
      : DEFAULT_USER_SETTINGS.model;
    const groqModel =
      typeof body.groqModel === 'string' && body.groqModel.trim()
        ? body.groqModel.trim().slice(0, 120)
        : undefined;
    const reasoningLevel: ReasoningLevel = VALID_REASONING.has(
      body.reasoningLevel as ReasoningLevel
    )
      ? (body.reasoningLevel as ReasoningLevel)
      : DEFAULT_USER_SETTINGS.reasoningLevel;

    const isRegenerate = Boolean(body.isRegenerate || body.isRetry);
    const incomingUserMsg = body.userMessage;
    const hasAttachments = Boolean(
      incomingUserMsg?.attachments && incomingUserMsg.attachments.length > 0
    );

    if (
      !isRegenerate &&
      (!incomingUserMsg || (!incomingUserMsg.content?.trim() && !hasAttachments))
    ) {
      res.status(400).json({ error: 'Please enter a message or attach a file.' });
      return;
    }

    const ownerKey = resolveProviderOwnerKey(req);
    const effectiveCfg = resolveEffectiveProviderConfig(ownerKey, {
      preferredProvider,
      groqModel,
      geminiModel: model,
    });

    if (!effectiveCfg.groq.apiKey && !effectiveCfg.gemini.apiKey) {
      res.status(503).json({
        error:
          'No AI provider API key is configured. Get a free Groq API key at https://console.groq.com/keys and add it in Settings > AI Provider Settings (or set GROQ_API_KEY in Secrets).',
        diagnostics: 'Neither GROQ_API_KEY nor GEMINI_API_KEY is configured.',
      });
      return;
    }

    const activeConversationId = body.conversationId || crypto.randomUUID();
    let activeConversation = null;

    if (req.userId) {
      activeConversation = getConversation(req.userId, activeConversationId);
      if (!activeConversation) {
        const title = incomingUserMsg
          ? deriveTitle(incomingUserMsg.content, incomingUserMsg.attachments)
          : 'New Conversation';
        activeConversation = createConversation(req.userId, {
          id: activeConversationId,
          title,
          mode: selectedMode,
        });
      } else if (activeConversation.title === 'New Conversation' && incomingUserMsg) {
        activeConversation =
          updateConversation(req.userId, activeConversationId, {
            title: deriveTitle(incomingUserMsg.content, incomingUserMsg.attachments),
          }) ?? activeConversation;
      }

      if (!isRegenerate && incomingUserMsg) {
        addMessage(req.userId, {
          id: incomingUserMsg.id || crypto.randomUUID(),
          conversationId: activeConversationId,
          role: 'user',
          content: incomingUserMsg.content.trim(),
          attachments: incomingUserMsg.attachments,
          createdAt: incomingUserMsg.createdAt ?? Date.now(),
        });
      }
    }

    const rawHistory: IncomingHistoryMessage[] = Array.isArray(body.history)
      ? body.history.slice(-30)
      : [];

    if (!isRegenerate && incomingUserMsg) {
      rawHistory.push({
        role: 'user',
        content: incomingUserMsg.content.trim(),
        attachments: incomingUserMsg.attachments,
      });
    }

    const lastUserTurn = [...rawHistory].reverse().find((m) => m.role === 'user');
    const latestText = incomingUserMsg?.content ?? lastUserTurn?.content ?? '';
    const latestAttachments = incomingUserMsg?.attachments ?? lastUserTurn?.attachments ?? [];

    // Setup SSE headers
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const abortController = new AbortController();
    // Listen on `res` close (client disconnect), NOT `req` close (which fires on body completion in Node 22)
    res.on('close', () => {
      if (!res.writableEnded) {
        abortController.abort();
      }
    });

    const writeEvent = (payload: Record<string, unknown>) => {
      if (!res.writableEnded) {
        res.write(`data: ${JSON.stringify(payload)}\n\n`);
      }
    };

    let accumulated = '';
    let collectedSources: SearchSource[] | undefined;
    let collectedFiles: GeneratedFileArtifact[] | undefined;
    let collectedCharts: ChartDataset[] | undefined;
    let executionData: CodeExecutionData | undefined;
    let actualProviderUsed: ConcreteProviderId = effectiveCfg.groq.apiKey ? 'groq' : 'gemini';
    let actualModelUsed: ModelId =
      actualProviderUsed === 'groq'
        ? effectiveCfg.groq.selectedModel || 'groq'
        : effectiveCfg.gemini.selectedModel;
    let usageStats: TokenUsageStats | undefined;
    const assistantMsgId = crypto.randomUUID();
    const assistantCreatedAt = Date.now();
    const userMemories = ownerKey ? listUserMemories(ownerKey).map((m) => m.fact) : [];

    const imageAspectRatio = VALID_ASPECT_RATIOS.has(body.imageAspectRatio as ImageAspectRatio)
      ? (body.imageAspectRatio as ImageAspectRatio)
      : '1:1';
    const imageStyle = VALID_IMAGE_STYLES.has(body.imageStyle as ImageStylePreset)
      ? (body.imageStyle as ImageStylePreset)
      : 'auto';

    try {
      const decision = await routeUserTask({
        text: latestText,
        attachments: latestAttachments,
        selectedMode,
        forceWebSearch: Boolean(body.webSearch),
        ownerKey,
        signal: abortController.signal,
      });

      writeEvent({
        type: 'meta',
        routeUsed: decision.route,
        effectiveMode: decision.effectiveMode,
      });

      let extraAnalysisContext = '';
      if (latestAttachments.length > 0) {
        const structured = await analyzeStructuredAttachments(latestAttachments);
        if (structured.charts.length > 0) {
          collectedCharts = structured.charts;
          writeEvent({ type: 'charts', charts: collectedCharts });
        }
        if (structured.analysisContextText) {
          extraAnalysisContext = structured.analysisContextText;
          // Inject verified server-computed stats directly into the last user history turn so AI uses exact numbers
          for (let i = rawHistory.length - 1; i >= 0; i -= 1) {
            if (rawHistory[i].role === 'user') {
              rawHistory[i] = {
                ...rawHistory[i],
                content: `${rawHistory[i].content}\n\n${structured.analysisContextText}`.trim(),
              };
              break;
            }
          }
        }
      }

      const runDocumentExport = async (format: GeneratedFileFormat, contextOverride?: string) => {
        if (!ownerKey) {
          throw new ManagedAiError({
            category: 'auth',
            status: 401,
            retryable: false,
            shouldFallback: false,
            userMessage: 'A valid session or workspace token is required to generate downloadable files.',
            diagnostics: 'Missing ownerKey for generated_files storage.',
          });
        }

        writeEvent({
          type: 'status',
          message: `Generating ${format.toUpperCase()} document...`,
        });

        const commonOpts = {
          ownerKey,
          conversationId: activeConversationId,
          prompt: latestText || `Create a structured ${format.toUpperCase()} report from the attached content.`,
          contextText: contextOverride || extraAnalysisContext || undefined,
          language,
          preferredProvider,
          groqModel,
          geminiModel: model,
          signal: abortController.signal,
        };

        if (format === 'pdf') {
          const embeddedImages = latestAttachments
            .filter((a) => a.kind === 'image' && a.dataBase64)
            .map((a) => ({ caption: a.name, dataBase64: a.dataBase64! }));
          return generatePdfDocument({ ...commonOpts, embeddedImages });
        }
        if (format === 'docx') {
          return generateWordDocument(commonOpts);
        }
        if (format === 'xlsx') {
          return generateExcelWorkbook(commonOpts);
        }
        return generatePresentationDeck(commonOpts);
      };

      if (decision.route === 'image_generation') {
        writeEvent({
          type: 'status',
          message: 'Generating AI image...',
        });

        const imgResult = await generateImageWithFreeProviders({
          ownerKey,
          prompt: latestText,
          aspectRatio: imageAspectRatio,
          style: imageStyle,
          signal: abortController.signal,
        });

        if (!imgResult.available && imgResult.notice) {
          accumulated = imgResult.notice;
          writeEvent({ type: 'chunk', text: accumulated });
          const assistantMessage: ChatMessage = {
            id: assistantMsgId,
            conversationId: activeConversationId,
            role: 'assistant',
            content: accumulated,
            routeUsed: decision.route,
            provider: actualProviderUsed,
            model: actualModelUsed,
            createdAt: assistantCreatedAt,
          };
          if (req.userId) {
            addMessage(req.userId, assistantMessage);
            activeConversation = getConversation(req.userId, activeConversationId);
          }
          writeEvent({
            type: 'done',
            assistantMessage,
            conversation: activeConversation,
          });
          return;
        }

        const caption = imgResult.caption || `Generated image for: "${latestText}"`;
        accumulated = caption;
        writeEvent({ type: 'images', images: imgResult.images });
        writeEvent({ type: 'chunk', text: caption });
        const assistantMessage: ChatMessage = {
          id: assistantMsgId,
          conversationId: activeConversationId,
          role: 'assistant',
          content: caption,
          generatedImages: imgResult.images,
          routeUsed: decision.route,
          provider: imgResult.provider === 'gemini_paid' ? 'gemini' : undefined,
          model: imgResult.model || imgResult.provider || 'image',
          createdAt: assistantCreatedAt,
        };
        if (req.userId) {
          addMessage(req.userId, assistantMessage);
          activeConversation = getConversation(req.userId, activeConversationId);
        }
        writeEvent({
          type: 'done',
          assistantMessage,
          conversation: activeConversation,
        });
        return;
      }

      if (
        decision.route === 'pdf_generation' ||
        decision.route === 'docx_generation' ||
        decision.route === 'xlsx_generation' ||
        decision.route === 'pptx_generation'
      ) {
        const formatMap: Record<string, GeneratedFileFormat> = {
          pdf_generation: 'pdf',
          docx_generation: 'docx',
          xlsx_generation: 'xlsx',
          pptx_generation: 'pptx',
        };
        const generated = await runDocumentExport(formatMap[decision.route]);
        actualProviderUsed = generated.provider;
        actualModelUsed = generated.model;
        usageStats = generated.usage;
        collectedFiles = [generated.artifact];

        writeEvent({ type: 'provider', provider: generated.provider, model: generated.model });
        if (usageStats) writeEvent({ type: 'usage', usage: usageStats });
        writeEvent({ type: 'files', files: collectedFiles });
        accumulated = generated.explanationMarkdown;
        writeEvent({ type: 'chunk', text: accumulated });
      } else if (decision.route === 'web_search') {
        if (!effectiveCfg.gemini.apiKey) {
          accumulated =
            'Live Google Search grounding requires a Gemini API key with Search Grounding quota.\n\nTurn off the **Search Web** toggle to chat directly with MIR.AI via Groq.';
          writeEvent({ type: 'chunk', text: accumulated });
        } else {
          try {
            actualProviderUsed = 'gemini';
            const searchStream = streamWebSearchResponse({
              history: rawHistory,
              mode: decision.effectiveMode,
              language,
              model: effectiveCfg.gemini.selectedModel,
              apiKey: effectiveCfg.gemini.apiKey,
              signal: abortController.signal,
              onStatus: (message) => writeEvent({ type: 'status', message }),
              onModelSelected: (selectedModel) => {
                actualProviderUsed = 'gemini';
                actualModelUsed = selectedModel;
                writeEvent({ type: 'provider', provider: 'gemini', model: selectedModel });
              },
              onSources: (sources) => {
                collectedSources = sources;
                writeEvent({ type: 'sources', sources });
              },
            });

            for await (const chunk of searchStream) {
              if (abortController.signal.aborted) break;
              accumulated += chunk;
              writeEvent({ type: 'chunk', text: chunk });
            }
          } catch (searchErr) {
            if (searchErr instanceof ManagedAiError && searchErr.category === 'auth') {
              throw searchErr;
            }
            const rawSearchErr =
              searchErr instanceof Error ? searchErr.message : String(searchErr);
            const lowerErr = rawSearchErr.toLowerCase();
            if (
              !accumulated &&
              (lowerErr.includes('429') ||
                lowerErr.includes('quota') ||
                lowerErr.includes('permission_denied') ||
                lowerErr.includes('403'))
            ) {
              accumulated =
                'Live Google Search grounding is currently unavailable on this free-tier API key quota.\n\nTurn off the **Search Web** toggle to ask MIR.AI directly using Groq or built-in model knowledge.';
              writeEvent({ type: 'chunk', text: accumulated });
            } else if (!accumulated) {
              throw searchErr;
            }
          }
        }
      } else if (decision.route === 'code_execution') {
        const result = await runCodeVerifiedChat({
          ownerKey,
          history: rawHistory,
          mode: decision.effectiveMode,
          language,
          model: effectiveCfg.gemini.selectedModel,
          signal: abortController.signal,
        });
        actualProviderUsed = result.providerUsed;
        actualModelUsed = result.modelUsed;
        writeEvent({
          type: 'provider',
          provider: result.providerUsed,
          model: result.modelUsed,
        });
        accumulated = result.text;
        executionData = result.execution;
        if (executionData) {
          writeEvent({ type: 'execution', execution: executionData });
        }
        if (accumulated) {
          writeEvent({ type: 'chunk', text: accumulated });
        }
      } else {
        const textStream = streamMultiProviderChat({
          ownerKey,
          history: rawHistory,
          mode: decision.effectiveMode,
          language,
          userMemories,
          preferredProvider,
          groqModel,
          geminiModel: model,
          reasoningLevel,
          signal: abortController.signal,
          onStatus: (message) => writeEvent({ type: 'status', message }),
          onProviderSelected: ({ provider: selectedProv, model: selectedMod }) => {
            actualProviderUsed = selectedProv;
            actualModelUsed = selectedMod;
            writeEvent({ type: 'provider', provider: selectedProv, model: selectedMod });
          },
          onUsage: (u) => {
            usageStats = u;
            writeEvent({ type: 'usage', usage: u });
          },
        });

        for await (const chunk of textStream) {
          if (abortController.signal.aborted) break;
          accumulated += chunk;
          writeEvent({ type: 'chunk', text: chunk });
        }

        // Combined operation: e.g. analyze CSV/DOCX and also export a downloadable file
        if (decision.secondaryExportFormat && !abortController.signal.aborted && ownerKey) {
          try {
            const secondary = await runDocumentExport(
              decision.secondaryExportFormat,
              [extraAnalysisContext, accumulated].filter(Boolean).join('\n\n')
            );
            collectedFiles = [secondary.artifact];
            writeEvent({ type: 'files', files: collectedFiles });
          } catch (secondaryErr) {
            if (decision.secondaryExportFormat === 'pdf' && accumulated.trim()) {
              const tables = (collectedCharts ?? []).map((ds) => ({
                datasetTitle: ds.title,
                headers: ['Column', 'Type', 'Count', 'Missing', 'Summary'],
                rows: (ds.columnStats ?? []).map((col) => [
                  col.name,
                  col.type,
                  String(col.nonNullCount),
                  String(col.missingCount),
                  col.type === 'numeric'
                    ? `min ${col.min} | mean ${col.mean} | med ${col.median} | max ${col.max}`
                    : `${col.uniqueCount ?? 0} unique`,
                ]),
              }));
              const directPdf = await generateDirectPdfFromAnalysis({
                ownerKey,
                conversationId: activeConversationId,
                title: collectedCharts?.[0]?.title || 'MIR.AI Analysis Report',
                analysisMarkdown: accumulated,
                columnStatTables: tables,
              });
              collectedFiles = [directPdf];
              writeEvent({ type: 'files', files: collectedFiles });
            } else {
              const note =
                secondaryErr instanceof ManagedAiError
                  ? secondaryErr.message
                  : 'Additional file export could not be completed right now.';
              const suffix = `\n\n*Export note: ${note}*`;
              accumulated += suffix;
              writeEvent({ type: 'chunk', text: suffix });
            }
          }
        }
      }

      const finalText = accumulated.trim();
      const assistantMessage: ChatMessage = {
        id: assistantMsgId,
        conversationId: activeConversationId,
        role: 'assistant',
        content:
          finalText ||
          (abortController.signal.aborted
            ? ''
            : 'I could not generate a response. Please try again.'),
        sources: collectedSources,
        generatedFiles: collectedFiles,
        chartData: collectedCharts,
        execution: executionData,
        routeUsed: decision.route,
        provider: actualProviderUsed,
        model: actualModelUsed,
        usage: usageStats,
        createdAt: assistantCreatedAt,
      };

      if (req.userId && assistantMessage.content) {
        addMessage(req.userId, assistantMessage);
        activeConversation = getConversation(req.userId, activeConversationId);
      }

      if (!abortController.signal.aborted) {
        writeEvent({
          type: 'done',
          assistantMessage,
          conversation: activeConversation,
        });
      }
    } catch (error) {
      if (!abortController.signal.aborted) {
        const normalized = normalizeGeminiError(error);
        writeEvent({
          type: 'error',
          status: normalized.status,
          message: normalized.message,
          diagnostics: normalized.diagnostics,
        });
      }
    } finally {
      if (!res.writableEnded) {
        res.end();
      }
    }
  });

  // --- Vite / Static Frontend Serving ---
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(port, '0.0.0.0', () => {
    console.log(`MIR.AI server running on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start MIR.AI server:', err);
  process.exit(1);
});
