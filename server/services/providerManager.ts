import crypto from 'node:crypto';
import type {
  AIModeId,
  AIProviderId,
  ConcreteProviderId,
  GeminiModelId,
  MessageAttachment,
  ProviderHealthSummary,
  ProviderModelInfo,
  ProviderRateLimitInfo,
  ProviderSettingsResponse,
  ProviderTestResult,
  ReasoningLevel,
  TokenUsageStats,
  UILanguage,
} from '../../src/types/mirai.ts';
import {
  getProviderConfigRecord,
  maskApiKey,
  type StoredProviderConfig,
} from '../db.ts';
import { buildSystemInstruction } from '../modes.ts';
import { buildGeminiContents, type IncomingHistoryMessage } from './geminiService.ts';
import {
  buildGroqMessages,
  DEFAULT_GROQ_ENDPOINT,
  fetchGroqModels,
  generateGroqChatCompletion,
  GroqHttpError,
  redactProviderSecrets,
  streamGroqChatCompletion,
  validateGroqEndpoint,
} from './groqService.ts';
import {
  classifyGeminiError,
  generateWithModelFallback,
  getModelHealthSnapshot,
  ManagedAiError,
  resolveSupportedTextModel,
  sleepWithAbort,
  streamWithModelFallback,
} from './modelManager.ts';

export const CONNECTION_TEST_PROMPT =
  'Hello MIR.AI. Explain what artificial intelligence is.';

export interface EffectiveProviderConfig {
  preferredProvider: AIProviderId;
  groq: {
    apiKey: string | null;
    keySource: 'env' | 'saved' | 'none';
    keyMask: string | null;
    endpoint: string;
    selectedModel: string;
  };
  gemini: {
    apiKey: string | null;
    keySource: 'env' | 'saved' | 'none';
    keyMask: string | null;
    selectedModel: GeminiModelId;
  };
}

interface ProviderRuntimeMetrics {
  status: ProviderHealthSummary['status'];
  degradedUntil: number;
  lastError?: string;
  lastKeyFingerprint?: string;
  sessionRequests: number;
  sessionTokens: number;
  verifiedConnected: boolean;
  rateLimit?: ProviderRateLimitInfo;
}

const runtimeMetrics: Record<ConcreteProviderId, ProviderRuntimeMetrics> = {
  groq: {
    status: 'ready',
    degradedUntil: 0,
    sessionRequests: 0,
    sessionTokens: 0,
    verifiedConnected: false,
  },
  gemini: {
    status: 'ready',
    degradedUntil: 0,
    sessionRequests: 0,
    sessionTokens: 0,
    verifiedConnected: false,
  },
};

function keyFingerprint(key: string | null): string {
  if (!key) return '';
  return crypto.createHash('sha256').update(key).digest('hex').slice(0, 12);
}

function resetMetricsIfKeyChanged(provider: ConcreteProviderId, key: string | null): void {
  const fp = keyFingerprint(key);
  const m = runtimeMetrics[provider];
  if (m.lastKeyFingerprint !== fp) {
    m.lastKeyFingerprint = fp;
    m.degradedUntil = 0;
    m.lastError = undefined;
    m.verifiedConnected = false;
    m.status = key ? 'ready' : 'unconfigured';
  }
}

// --- Per-Provider Request Queue (Concurrency Control & Cancellable FIFO) ---
class ProviderRequestQueue {
  private active = 0;
  private readonly maxConcurrent: number;
  private readonly minSpacingMs: number;
  private lastStartAt = 0;
  private readonly waiters: Array<() => void> = [];

  constructor(maxConcurrent = 2, minSpacingMs = 100) {
    this.maxConcurrent = maxConcurrent;
    this.minSpacingMs = minSpacingMs;
  }

  async acquire(signal?: AbortSignal): Promise<() => void> {
    if (signal?.aborted) {
      throw Object.assign(new Error('ABORTED'), { name: 'AbortError' });
    }

    if (this.active >= this.maxConcurrent) {
      await new Promise<void>((resolve, reject) => {
        const entry = () => {
          signal?.removeEventListener('abort', onAbort);
          resolve();
        };
        const onAbort = () => {
          const idx = this.waiters.indexOf(entry);
          if (idx >= 0) this.waiters.splice(idx, 1);
          reject(Object.assign(new Error('ABORTED'), { name: 'AbortError' }));
        };
        signal?.addEventListener('abort', onAbort, { once: true });
        this.waiters.push(entry);
      });
    }

    this.active += 1;
    const elapsed = Date.now() - this.lastStartAt;
    if (elapsed < this.minSpacingMs) {
      try {
        await sleepWithAbort(this.minSpacingMs - elapsed, signal);
      } catch (err) {
        this.release();
        throw err;
      }
    }
    this.lastStartAt = Date.now();

    let released = false;
    return () => {
      if (!released) {
        released = true;
        this.release();
      }
    };
  }

  private release(): void {
    this.active = Math.max(0, this.active - 1);
    const next = this.waiters.shift();
    if (next) next();
  }
}

const providerQueues: Record<ConcreteProviderId, ProviderRequestQueue> = {
  groq: new ProviderRequestQueue(2, 120),
  gemini: new ProviderRequestQueue(2, 120),
};

export function resolveEffectiveProviderConfig(
  ownerKey?: string | null,
  overrides?: {
    preferredProvider?: AIProviderId;
    groqModel?: string;
    geminiModel?: GeminiModelId;
  }
): EffectiveProviderConfig {
  const stored: StoredProviderConfig | null = ownerKey
    ? getProviderConfigRecord(ownerKey)
    : null;

  const envGroqKey = process.env.GROQ_API_KEY?.trim() || null;
  const envGeminiKey = process.env.GEMINI_API_KEY?.trim() || null;

  const groqKey = stored?.groqApiKey || envGroqKey;
  const groqSource: 'env' | 'saved' | 'none' = stored?.groqApiKey
    ? 'saved'
    : envGroqKey
      ? 'env'
      : 'none';
  const groqMask = stored?.groqApiKey
    ? stored.groqKeyMask || maskApiKey(stored.groqApiKey)
    : envGroqKey
      ? maskApiKey(envGroqKey)
      : null;

  const geminiKey = stored?.geminiApiKey || envGeminiKey;
  const geminiSource: 'env' | 'saved' | 'none' = stored?.geminiApiKey
    ? 'saved'
    : envGeminiKey
      ? 'env'
      : 'none';
  const geminiMask = stored?.geminiApiKey
    ? stored.geminiKeyMask || maskApiKey(stored.geminiApiKey)
    : envGeminiKey
      ? maskApiKey(envGeminiKey)
      : null;

  let endpoint = DEFAULT_GROQ_ENDPOINT;
  if (stored?.groqEndpoint) {
    try {
      endpoint = validateGroqEndpoint(stored.groqEndpoint);
    } catch {
      endpoint = DEFAULT_GROQ_ENDPOINT;
    }
  }

  resetMetricsIfKeyChanged('groq', groqKey);
  resetMetricsIfKeyChanged('gemini', geminiKey);

  return {
    preferredProvider: overrides?.preferredProvider ?? stored?.preferredProvider ?? 'auto',
    groq: {
      apiKey: groqKey,
      keySource: groqSource,
      keyMask: groqMask,
      endpoint,
      selectedModel: overrides?.groqModel ?? stored?.groqModel ?? '',
    },
    gemini: {
      apiKey: geminiKey,
      keySource: geminiSource,
      keyMask: geminiMask,
      selectedModel: resolveSupportedTextModel(
        overrides?.geminiModel ?? stored?.geminiModel
      ) as GeminiModelId,
    },
  };
}

function buildProviderHealthSummary(
  provider: ConcreteProviderId,
  cfg: EffectiveProviderConfig
): ProviderHealthSummary {
  const m = runtimeMetrics[provider];
  const now = Date.now();
  const isGroq = provider === 'groq';
  const configured = isGroq ? Boolean(cfg.groq.apiKey) : Boolean(cfg.gemini.apiKey);

  let status: ProviderHealthSummary['status'] = 'unconfigured';
  if (configured) {
    if (m.status === 'auth_error') {
      status = 'auth_error';
    } else if (m.degradedUntil > now) {
      status = m.status === 'quota_exhausted' ? 'quota_exhausted' : 'degraded';
    } else if (m.verifiedConnected) {
      status = 'connected';
    } else {
      status = 'ready';
    }
  }

  return {
    provider,
    configured,
    keySource: isGroq ? cfg.groq.keySource : cfg.gemini.keySource,
    keyMask: isGroq ? cfg.groq.keyMask : cfg.gemini.keyMask,
    endpoint: isGroq ? cfg.groq.endpoint : 'https://generativelanguage.googleapis.com',
    selectedModel: isGroq ? cfg.groq.selectedModel || 'Auto-select active model' : cfg.gemini.selectedModel,
    status,
    degradedUntil: m.degradedUntil > now ? m.degradedUntil : 0,
    lastError: m.lastError,
    sessionRequests: m.sessionRequests,
    sessionTokens: m.sessionTokens,
    rateLimit: m.rateLimit,
  };
}

export async function getProviderSettingsSummary(params: {
  ownerKey?: string | null;
  refreshModels?: boolean;
}): Promise<ProviderSettingsResponse> {
  const cfg = resolveEffectiveProviderConfig(params.ownerKey);
  let discoveredGroqModels: ProviderModelInfo[] = [];

  if (cfg.groq.apiKey) {
    try {
      const res = await fetchGroqModels({
        apiKey: cfg.groq.apiKey,
        endpoint: cfg.groq.endpoint,
        forceRefresh: params.refreshModels,
      });
      discoveredGroqModels = res.models;
      if (res.rateLimit) {
        runtimeMetrics.groq.rateLimit = res.rateLimit;
      }
      if (runtimeMetrics.groq.status === 'auth_error') {
        runtimeMetrics.groq.status = 'ready';
        runtimeMetrics.groq.lastError = undefined;
      }
      runtimeMetrics.groq.verifiedConnected = true;
    } catch (err) {
      if (err instanceof GroqHttpError && (err.status === 401 || err.status === 403)) {
        runtimeMetrics.groq.status = 'auth_error';
        runtimeMetrics.groq.lastError = 'Invalid or unauthorized Groq API key.';
      }
    }
  }

  return {
    preferredProvider: cfg.preferredProvider,
    groqEndpoint: cfg.groq.endpoint,
    groqModel: cfg.groq.selectedModel || discoveredGroqModels[0]?.id || '',
    geminiModel: cfg.gemini.selectedModel,
    providers: {
      groq: buildProviderHealthSummary('groq', cfg),
      gemini: buildProviderHealthSummary('gemini', cfg),
    },
    discoveredGroqModels,
  };
}

function classifyGroqError(error: unknown): {
  category: 'auth' | 'rate_limit' | 'quota_exhausted' | 'overload' | 'timeout' | 'unsupported' | 'bad_request' | 'unknown';
  status: number;
  retryable: boolean;
  shouldTryNextModel: boolean;
  shouldFallbackProvider: boolean;
  retryAfterMs?: number;
  userMessage: string;
  diagnostics: string;
} {
  if (error instanceof GroqHttpError) {
    const msg = redactProviderSecrets(error.message);
    const lower = msg.toLowerCase();

    if (error.status === 401 || error.status === 403) {
      return {
        category: 'auth',
        status: error.status,
        retryable: false,
        shouldTryNextModel: false,
        shouldFallbackProvider: true, // Try secondary provider if it has its own valid credentials
        userMessage:
          'Groq authentication failed. Please verify your GROQ_API_KEY in Settings > AI Provider Settings.',
        diagnostics: msg.slice(0, 350),
      };
    }

    if (error.status === 429) {
      const isDailyOrOrgExhausted =
        lower.includes('tokens per day') ||
        lower.includes('requests per day') ||
        lower.includes('tpd') ||
        lower.includes('rpd') ||
        lower.includes('insufficient_quota') ||
        lower.includes('exceeded your current quota');

      if (isDailyOrOrgExhausted) {
        return {
          category: 'quota_exhausted',
          status: 429,
          retryable: false,
          shouldTryNextModel: false,
          shouldFallbackProvider: true,
          retryAfterMs: error.retryAfterMs,
          userMessage:
            'Groq free-tier quota limit reached for this window. Please wait for reset or check Provider Settings.',
          diagnostics: msg.slice(0, 350),
        };
      }

      return {
        category: 'rate_limit',
        status: 429,
        retryable: true,
        shouldTryNextModel: false,
        shouldFallbackProvider: true,
        retryAfterMs: error.retryAfterMs,
        userMessage:
          'Groq rate limit reached. Please wait a moment and try again.',
        diagnostics: msg.slice(0, 350),
      };
    }

    if (
      error.status === 404 ||
      error.code === 'model_not_found' ||
      lower.includes('decommissioned') ||
      lower.includes('model not found') ||
      lower.includes('does not exist')
    ) {
      return {
        category: 'unsupported',
        status: 404,
        retryable: false,
        shouldTryNextModel: true,
        shouldFallbackProvider: true,
        userMessage: 'Selected Groq model is unavailable for this account.',
        diagnostics: msg.slice(0, 350),
      };
    }

    if (error.status === 400) {
      return {
        category: 'bad_request',
        status: 400,
        retryable: false,
        shouldTryNextModel: false,
        shouldFallbackProvider: false,
        userMessage: 'The request could not be processed. Please check your message or attachment.',
        diagnostics: msg.slice(0, 350),
      };
    }

    if (error.status >= 500) {
      return {
        category: 'overload',
        status: error.status,
        retryable: true,
        shouldTryNextModel: true,
        shouldFallbackProvider: true,
        userMessage: 'Groq service is temporarily busy. Please try again shortly.',
        diagnostics: msg.slice(0, 350),
      };
    }
  }

  const raw = redactProviderSecrets(error instanceof Error ? error.message : String(error));
  const lower = raw.toLowerCase();
  if (
    lower.includes('timeout') ||
    lower.includes('timed out') ||
    lower.includes('fetch failed') ||
    lower.includes('econnreset')
  ) {
    return {
      category: 'timeout',
      status: 504,
      retryable: true,
      shouldTryNextModel: false,
      shouldFallbackProvider: true,
      userMessage: 'Connection to the AI provider timed out. Please try again.',
      diagnostics: raw.slice(0, 350),
    };
  }

  return {
    category: 'unknown',
    status: 500,
    retryable: false,
    shouldTryNextModel: false,
    shouldFallbackProvider: true,
    userMessage: 'Unable to reach Groq right now. Please try again.',
    diagnostics: raw.slice(0, 350),
  };
}

function getOrderedProviders(
  cfg: EffectiveProviderConfig,
  attachments?: MessageAttachment[]
): ConcreteProviderId[] {
  const hasGroq = Boolean(cfg.groq.apiKey);
  const hasGemini = Boolean(cfg.gemini.apiKey);
  const now = Date.now();

  const hasBinaryPdf = Boolean(
    attachments?.some((a) => a.kind === 'pdf' && !a.extractedSummary)
  );

  // Build base preference order: Groq is Provider 1 (primary), Gemini is Provider 2 (secondary)
  let candidates: ConcreteProviderId[];
  if (cfg.preferredProvider === 'gemini') {
    candidates = ['gemini', 'groq'];
  } else {
    candidates = ['groq', 'gemini'];
  }

  // Filter strictly to providers that actually have valid API credentials configured
  const configured = candidates.filter((p) => (p === 'groq' ? hasGroq : hasGemini));
  if (configured.length === 0) return [];

  // If binary PDF requires native PDF reader and Gemini is configured & healthy, prefer Gemini first
  if (hasBinaryPdf && hasGemini && runtimeMetrics.gemini.degradedUntil <= now) {
    return ['gemini', ...configured.filter((p) => p !== 'gemini')];
  }

  // Prioritize providers that are NOT currently in auth_error or cooldown
  const healthy: ConcreteProviderId[] = [];
  const degraded: ConcreteProviderId[] = [];
  for (const p of configured) {
    const m = runtimeMetrics[p];
    if (m.status === 'auth_error') {
      // Do not keep retrying invalid keys unless it's the only configured provider (to surface clear auth error)
      degraded.push(p);
    } else if (m.degradedUntil > now) {
      degraded.push(p);
    } else {
      healthy.push(p);
    }
  }

  // Never retry a provider marked auth_error if a healthy provider is available
  if (healthy.length > 0) {
    const nonAuthDegraded = degraded.filter((p) => runtimeMetrics[p].status !== 'auth_error');
    return [...healthy, ...nonAuthDegraded];
  }
  return degraded;
}

export function buildMissingProviderError(): ManagedAiError {
  return new ManagedAiError({
    category: 'auth',
    status: 503,
    retryable: false,
    shouldFallback: false,
    userMessage:
      'No AI provider API key is configured yet.\n\nTo enable free AI chat in MIR.AI:\n1. Create a free Groq API key at **https://console.groq.com/keys**.\n2. Open **Settings → AI Provider Settings** and paste your Groq API key (or set `GROQ_API_KEY` in environment secrets).\n3. Click **Test Connection** and start chatting.',
    diagnostics: 'Neither GROQ_API_KEY nor GEMINI_API_KEY is configured.',
  });
}

async function resolveGroqModelCandidates(params: {
  apiKey: string;
  endpoint: string;
  preferredModel?: string;
  hasImageAttachment?: boolean;
  signal?: AbortSignal;
}): Promise<ProviderModelInfo[]> {
  const { models, rateLimit } = await fetchGroqModels({
    apiKey: params.apiKey,
    endpoint: params.endpoint,
    signal: params.signal,
  });
  if (rateLimit) {
    runtimeMetrics.groq.rateLimit = rateLimit;
  }
  if (models.length === 0) {
    throw new GroqHttpError({
      message: 'No active chat-completion models were returned by Groq /models.',
      status: 404,
    });
  }

  const ordered = [...models];
  if (params.hasImageAttachment) {
    ordered.sort((a, b) => Number(Boolean(b.supportsVision)) - Number(Boolean(a.supportsVision)));
  }

  if (params.preferredModel) {
    const idx = ordered.findIndex((m) => m.id === params.preferredModel);
    if (idx > 0) {
      const [chosen] = ordered.splice(idx, 1);
      ordered.unshift(chosen);
    }
  }

  return ordered;
}

export async function* streamMultiProviderChat(params: {
  ownerKey?: string | null;
  history: IncomingHistoryMessage[];
  mode: AIModeId;
  language: UILanguage;
  userMemories?: string[];
  preferredProvider?: AIProviderId;
  groqModel?: string;
  geminiModel?: GeminiModelId;
  reasoningLevel?: ReasoningLevel;
  signal?: AbortSignal;
  onStatus?: (message: string) => void;
  onProviderSelected?: (info: { provider: ConcreteProviderId; model: string }) => void;
  onUsage?: (usage: TokenUsageStats) => void;
}): AsyncGenerator<string, { provider: ConcreteProviderId; model: string; usage?: TokenUsageStats }, unknown> {
  const cfg = resolveEffectiveProviderConfig(params.ownerKey, {
    preferredProvider: params.preferredProvider,
    groqModel: params.groqModel,
    geminiModel: params.geminiModel,
  });

  const providerChain = getOrderedProviders(cfg, params.history[params.history.length - 1]?.attachments);
  if (providerChain.length === 0) {
    throw buildMissingProviderError();
  }

  const systemInstruction = buildSystemInstruction(
    params.mode,
    params.language,
    params.userMemories
  );
  let lastError: ManagedAiError | null = null;

  for (let pIdx = 0; pIdx < providerChain.length; pIdx += 1) {
    const provider = providerChain[pIdx];
    const isBackupProvider = pIdx > 0;

    if (isBackupProvider) {
      params.onStatus?.(
        `MIR.AI is temporarily experiencing high demand. Connecting to ${provider === 'gemini' ? 'Gemini backup provider' : 'Groq AI provider'}...`
      );
    }

    if (provider === 'groq') {
      const releaseQueue = await providerQueues.groq.acquire(params.signal);
      let groqYieldedAny = false;
      let capturedUsage: TokenUsageStats | undefined;

      try {
        const hasImages = params.history.some((h) =>
          h.attachments?.some((a) => a.kind === 'image')
        );
        const candidates = await resolveGroqModelCandidates({
          apiKey: cfg.groq.apiKey!,
          endpoint: cfg.groq.endpoint,
          preferredModel: cfg.groq.selectedModel,
          hasImageAttachment: hasImages,
          signal: params.signal,
        });

        const modelsToTry = candidates.slice(0, 3);
        let selectedGroqModel = modelsToTry[0].id;

        for (let mIdx = 0; mIdx < modelsToTry.length; mIdx += 1) {
          const modelInfo = modelsToTry[mIdx];
          selectedGroqModel = modelInfo.id;

          const { messages, needsMultimodalProvider } = await buildGroqMessages({
            history: params.history,
            systemInstruction,
            supportsVision: Boolean(modelInfo.supportsVision),
          });

          // If binary PDF/non-vision image requires Gemini and Gemini is available, fail over cleanly
          if (needsMultimodalProvider && cfg.gemini.apiKey && pIdx < providerChain.length - 1) {
            break;
          }

          for (let attempt = 0; attempt <= 1; attempt += 1) {
            if (params.signal?.aborted) {
              throw Object.assign(new Error('ABORTED'), { name: 'AbortError' });
            }

            const attemptController = new AbortController();
            const timeoutId = setTimeout(() => attemptController.abort(), 45_000);
            const onParentAbort = () => attemptController.abort();
            params.signal?.addEventListener('abort', onParentAbort, { once: true });

            try {
              params.onProviderSelected?.({ provider: 'groq', model: modelInfo.id });

              const stream = streamGroqChatCompletion({
                apiKey: cfg.groq.apiKey!,
                endpoint: cfg.groq.endpoint,
                model: modelInfo.id,
                messages,
                signal: attemptController.signal,
                onRateLimit: (rl) => {
                  runtimeMetrics.groq.rateLimit = rl;
                },
                onUsage: (u) => {
                  capturedUsage = u;
                  params.onUsage?.(u);
                },
              });

              for await (const chunk of stream) {
                if (params.signal?.aborted) {
                  throw Object.assign(new Error('ABORTED'), { name: 'AbortError' });
                }
                groqYieldedAny = true;
                yield chunk;
              }

              runtimeMetrics.groq.status = 'connected';
              runtimeMetrics.groq.verifiedConnected = true;
              runtimeMetrics.groq.degradedUntil = 0;
              runtimeMetrics.groq.lastError = undefined;
              runtimeMetrics.groq.sessionRequests += 1;
              runtimeMetrics.groq.sessionTokens += capturedUsage?.totalTokens ?? 0;

              return { provider: 'groq', model: modelInfo.id, usage: capturedUsage };
            } catch (err) {
              if (params.signal?.aborted) {
                throw Object.assign(new Error('ABORTED'), { name: 'AbortError' });
              }
              const normalizedErr = attemptController.signal.aborted
                ? new Error('Groq request timed out after 45s')
                : err;
              const classified = classifyGroqError(normalizedErr);

              if (groqYieldedAny) {
                throw new ManagedAiError({
                  category: classified.category,
                  status: classified.status,
                  retryable: false,
                  shouldFallback: false,
                  userMessage: classified.userMessage,
                  diagnostics: classified.diagnostics,
                });
              }

              if (classified.category === 'auth') {
                runtimeMetrics.groq.status = 'auth_error';
                runtimeMetrics.groq.lastError = classified.userMessage;
                lastError = new ManagedAiError({
                  category: 'auth',
                  status: classified.status,
                  retryable: false,
                  shouldFallback: false,
                  userMessage: classified.userMessage,
                  diagnostics: classified.diagnostics,
                });
                break; // Break out to try secondary provider if configured
              }

              if (classified.category === 'quota_exhausted') {
                runtimeMetrics.groq.status = 'quota_exhausted';
                runtimeMetrics.groq.degradedUntil = Date.now() + 60_000;
                runtimeMetrics.groq.lastError = classified.userMessage;
                lastError = new ManagedAiError({
                  category: 'quota_exhausted',
                  status: 429,
                  retryable: false,
                  shouldFallback: true,
                  userMessage: classified.userMessage,
                  diagnostics: classified.diagnostics,
                });
                break; // Do NOT repeatedly retry exhausted quota
              }

              if (classified.retryable && attempt < 1) {
                const waitMs = classified.retryAfterMs ?? 700 + Math.floor(Math.random() * 400);
                params.onStatus?.(
                  'MIR.AI is temporarily experiencing high demand. Connecting to another available AI model...'
                );
                await sleepWithAbort(waitMs, params.signal);
                continue;
              }

              runtimeMetrics.groq.status = 'degraded';
              runtimeMetrics.groq.degradedUntil = Date.now() + 45_000;
              runtimeMetrics.groq.lastError = classified.diagnostics;
              lastError = new ManagedAiError({
                category: classified.category,
                status: classified.status,
                retryable: false,
                shouldFallback: true,
                userMessage: classified.userMessage,
                diagnostics: classified.diagnostics,
              });

              if (classified.shouldTryNextModel && mIdx < modelsToTry.length - 1) {
                params.onStatus?.(
                  'MIR.AI is temporarily experiencing high demand. Connecting to another available AI model...'
                );
                break; // next Groq model in inner mIdx loop
              }
              break;
            } finally {
              clearTimeout(timeoutId);
              params.signal?.removeEventListener('abort', onParentAbort);
            }
          }

          if (
            runtimeMetrics.groq.status === 'auth_error' ||
            runtimeMetrics.groq.status === 'quota_exhausted'
          ) {
            break;
          }
        }
      } catch (outerErr) {
        if ((outerErr as { name?: string }).name === 'AbortError') {
          throw outerErr;
        }
        const classified = classifyGroqError(outerErr);
        if (classified.category === 'auth') {
          runtimeMetrics.groq.status = 'auth_error';
          runtimeMetrics.groq.lastError = classified.userMessage;
        }
        lastError = new ManagedAiError({
          category: classified.category,
          status: classified.status,
          retryable: false,
          shouldFallback: classified.shouldFallbackProvider,
          userMessage: classified.userMessage,
          diagnostics: classified.diagnostics,
        });
      } finally {
        releaseQueue();
      }
    } else if (provider === 'gemini') {
      const releaseQueue = await providerQueues.gemini.acquire(params.signal);
      let capturedUsage: TokenUsageStats | undefined;

      try {
        const contents = await buildGeminiContents(params.history);
        let usedGeminiModel: string = cfg.gemini.selectedModel;

        const stream = streamWithModelFallback({
          primaryModel: cfg.gemini.selectedModel,
          apiKey: cfg.gemini.apiKey!,
          contents,
          systemInstruction,
          reasoningLevel: params.reasoningLevel,
          signal: params.signal,
          onStatus: params.onStatus,
          onModelSelected: (m) => {
            usedGeminiModel = m;
            params.onProviderSelected?.({ provider: 'gemini', model: m });
          },
          onUsage: (u) => {
            capturedUsage = u;
            params.onUsage?.(u);
          },
        });

        for await (const chunk of stream) {
          if (params.signal?.aborted) {
            throw Object.assign(new Error('ABORTED'), { name: 'AbortError' });
          }
          yield chunk;
        }

        runtimeMetrics.gemini.status = 'connected';
        runtimeMetrics.gemini.verifiedConnected = true;
        runtimeMetrics.gemini.degradedUntil = 0;
        runtimeMetrics.gemini.lastError = undefined;
        runtimeMetrics.gemini.sessionRequests += 1;
        runtimeMetrics.gemini.sessionTokens += capturedUsage?.totalTokens ?? 0;

        return { provider: 'gemini', model: usedGeminiModel, usage: capturedUsage };
      } catch (err) {
        if ((err as { name?: string }).name === 'AbortError') {
          throw err;
        }
        const classified =
          err instanceof ManagedAiError
            ? err
            : new ManagedAiError(classifyGeminiError(err));

        if (classified.category === 'auth') {
          runtimeMetrics.gemini.status = 'auth_error';
          runtimeMetrics.gemini.lastError = classified.message;
        } else if (classified.category === 'quota_exhausted') {
          runtimeMetrics.gemini.status = 'quota_exhausted';
          runtimeMetrics.gemini.degradedUntil = Date.now() + 60_000;
          runtimeMetrics.gemini.lastError = classified.message;
        } else {
          runtimeMetrics.gemini.status = 'degraded';
          runtimeMetrics.gemini.degradedUntil = Date.now() + 45_000;
          runtimeMetrics.gemini.lastError = classified.diagnostics;
        }
        lastError = classified;
      } finally {
        releaseQueue();
      }
    }
  }

  if (lastError) {
    if (providerChain.length > 1 && lastError.category !== 'bad_request' && lastError.category !== 'auth') {
      throw new ManagedAiError({
        category: lastError.category,
        status: lastError.status,
        retryable: false,
        shouldFallback: false,
        userMessage:
          'All currently available AI models are temporarily unavailable. Please try again shortly.',
        diagnostics: lastError.diagnostics,
      });
    }
    throw lastError;
  }

  throw buildMissingProviderError();
}

export async function generateMultiProviderText(params: {
  ownerKey?: string | null;
  prompt: string;
  systemInstruction: string;
  preferredProvider?: AIProviderId;
  groqModel?: string;
  geminiModel?: GeminiModelId;
  responseFormatJson?: boolean;
  signal?: AbortSignal;
}): Promise<{ text: string; provider: ConcreteProviderId; model: string; usage?: TokenUsageStats }> {
  const cfg = resolveEffectiveProviderConfig(params.ownerKey, {
    preferredProvider: params.preferredProvider,
    groqModel: params.groqModel,
    geminiModel: params.geminiModel,
  });

  const providerChain = getOrderedProviders(cfg);
  if (providerChain.length === 0) {
    throw buildMissingProviderError();
  }

  let lastErr: unknown = null;

  for (const provider of providerChain) {
    if (provider === 'groq') {
      const releaseQueue = await providerQueues.groq.acquire(params.signal);
      try {
        const candidates = await resolveGroqModelCandidates({
          apiKey: cfg.groq.apiKey!,
          endpoint: cfg.groq.endpoint,
          preferredModel: cfg.groq.selectedModel,
          signal: params.signal,
        });
        const chosen = candidates[0];
        const res = await generateGroqChatCompletion({
          apiKey: cfg.groq.apiKey!,
          endpoint: cfg.groq.endpoint,
          model: chosen.id,
          messages: [
            { role: 'system', content: params.systemInstruction },
            { role: 'user', content: params.prompt },
          ],
          signal: params.signal,
          responseFormatJson: params.responseFormatJson,
        });
        if (res.rateLimit) runtimeMetrics.groq.rateLimit = res.rateLimit;
        runtimeMetrics.groq.verifiedConnected = true;
        runtimeMetrics.groq.status = 'connected';
        runtimeMetrics.groq.sessionRequests += 1;
        runtimeMetrics.groq.sessionTokens += res.usage?.totalTokens ?? 0;
        return { text: res.text, provider: 'groq', model: chosen.id, usage: res.usage };
      } catch (err) {
        lastErr = err;
        const classified = classifyGroqError(err);
        if (classified.category === 'auth') {
          runtimeMetrics.groq.status = 'auth_error';
          runtimeMetrics.groq.lastError = classified.userMessage;
        } else if (classified.category === 'quota_exhausted') {
          runtimeMetrics.groq.status = 'quota_exhausted';
          runtimeMetrics.groq.degradedUntil = Date.now() + 60_000;
        }
      } finally {
        releaseQueue();
      }
    } else if (provider === 'gemini') {
      const releaseQueue = await providerQueues.gemini.acquire(params.signal);
      try {
        const res = await generateWithModelFallback({
          primaryModel: cfg.gemini.selectedModel,
          apiKey: cfg.gemini.apiKey!,
          contents: params.prompt,
          systemInstruction: params.systemInstruction,
          extraConfig: params.responseFormatJson
            ? { responseMimeType: 'application/json' }
            : undefined,
          signal: params.signal,
        });
        runtimeMetrics.gemini.verifiedConnected = true;
        runtimeMetrics.gemini.status = 'connected';
        runtimeMetrics.gemini.sessionRequests += 1;
        return {
          text: res.response.text ?? '',
          provider: 'gemini',
          model: res.modelUsed,
        };
      } catch (err) {
        lastErr = err;
      } finally {
        releaseQueue();
      }
    }
  }

  throw lastErr instanceof Error ? lastErr : buildMissingProviderError();
}

export async function testProviderConnection(params: {
  ownerKey?: string | null;
  provider: ConcreteProviderId;
  apiKeyOverride?: string;
  endpointOverride?: string;
  modelOverride?: string;
}): Promise<ProviderTestResult> {
  const startedAt = Date.now();
  const cfg = resolveEffectiveProviderConfig(params.ownerKey);

  if (params.provider === 'groq') {
    const apiKey = params.apiKeyOverride?.trim() || cfg.groq.apiKey;
    if (!apiKey) {
      return {
        ok: false,
        provider: 'groq',
        latencyMs: Date.now() - startedAt,
        freeAccessNote: 'Not tested — no Groq API key configured.',
        error: 'No Groq API key is configured.',
        missingSetupInstructions:
          'Get a free Groq API key at https://console.groq.com/keys, paste it into the Groq API Key field above (or set GROQ_API_KEY in Secrets), and click Save & Test.',
      };
    }

    let endpoint: string;
    try {
      endpoint = validateGroqEndpoint(params.endpointOverride || cfg.groq.endpoint);
    } catch (err) {
      return {
        ok: false,
        provider: 'groq',
        latencyMs: Date.now() - startedAt,
        freeAccessNote: 'Endpoint validation failed.',
        error: err instanceof Error ? err.message : 'Invalid endpoint.',
      };
    }

    try {
      const modelsRes = await fetchGroqModels({
        apiKey,
        endpoint,
        forceRefresh: true,
      });
      if (modelsRes.models.length === 0) {
        return {
          ok: false,
          provider: 'groq',
          latencyMs: Date.now() - startedAt,
          freeAccessNote: 'No active chat models available on this account.',
          error: 'Groq returned zero active chat-completion models for this API key.',
        };
      }

      const requestedModel = params.modelOverride?.trim() || cfg.groq.selectedModel;
      const chosen =
        modelsRes.models.find((m) => m.id === requestedModel) ?? modelsRes.models[0];

      const completion = await generateGroqChatCompletion({
        apiKey,
        endpoint,
        model: chosen.id,
        messages: [
          {
            role: 'system',
            content:
              'You are MIR.AI. Answer clearly, accurately, and concisely in plain text or clean Markdown.',
          },
          { role: 'user', content: CONNECTION_TEST_PROMPT },
        ],
      });

      const rateLimit = completion.rateLimit ?? modelsRes.rateLimit;
      if (!params.apiKeyOverride) {
        runtimeMetrics.groq.verifiedConnected = true;
        runtimeMetrics.groq.status = 'connected';
        runtimeMetrics.groq.degradedUntil = 0;
        runtimeMetrics.groq.lastError = undefined;
        if (rateLimit) runtimeMetrics.groq.rateLimit = rateLimit;
        runtimeMetrics.groq.sessionRequests += 1;
        runtimeMetrics.groq.sessionTokens += completion.usage?.totalTokens ?? 0;
      }

      const limitSummary = rateLimit
        ? `Free/active quota confirmed via live headers (${rateLimit.requestsRemaining ?? '?'}/${rateLimit.requestsLimit ?? '?'} requests remaining, ${rateLimit.tokensRemaining ?? '?'}/${rateLimit.tokensLimit ?? '?'} tokens remaining).`
        : 'Live API authentication and model access succeeded without paid billing.';

      return {
        ok: true,
        provider: 'groq',
        modelUsed: chosen.id,
        latencyMs: Date.now() - startedAt,
        responsePreview: completion.text.trim(),
        usage: completion.usage,
        rateLimit,
        freeAccessNote: limitSummary,
      };
    } catch (err) {
      const classified = classifyGroqError(err);
      if (!params.apiKeyOverride) {
        runtimeMetrics.groq.status =
          classified.category === 'auth'
            ? 'auth_error'
            : classified.category === 'quota_exhausted'
              ? 'quota_exhausted'
              : 'degraded';
        runtimeMetrics.groq.lastError = classified.userMessage;
      }
      return {
        ok: false,
        provider: 'groq',
        latencyMs: Date.now() - startedAt,
        freeAccessNote:
          classified.category === 'quota_exhausted'
            ? 'Account rate/quota limit reached.'
            : 'Connection test failed before confirming free access.',
        error: `${classified.userMessage} (${classified.diagnostics})`,
      };
    }
  }

  // Gemini test
  const geminiKey = params.apiKeyOverride?.trim() || cfg.gemini.apiKey;
  if (!geminiKey) {
    return {
      ok: false,
      provider: 'gemini',
      latencyMs: Date.now() - startedAt,
      freeAccessNote: 'Not tested — no Gemini API key configured.',
      error: 'No Gemini API key is configured.',
      missingSetupInstructions:
        'Get a Gemini API key in Google AI Studio (aistudio.google.com/apikey) and enter it in Gemini settings or GEMINI_API_KEY in Secrets.',
    };
  }

  try {
    const requestedGemini =
      (params.modelOverride?.trim() as GeminiModelId | undefined) || cfg.gemini.selectedModel;
    const { response, modelUsed } = await generateWithModelFallback({
      primaryModel: requestedGemini,
      apiKey: geminiKey,
      contents: CONNECTION_TEST_PROMPT,
      systemInstruction: 'You are MIR.AI. Answer clearly and concisely.',
    });

    const usageMeta = response.usageMetadata as
      | {
          promptTokenCount?: number;
          candidatesTokenCount?: number;
          totalTokenCount?: number;
        }
      | undefined;
    const usage: TokenUsageStats | undefined = usageMeta
      ? {
          promptTokens: usageMeta.promptTokenCount,
          completionTokens: usageMeta.candidatesTokenCount,
          totalTokens: usageMeta.totalTokenCount,
        }
      : undefined;

    if (!params.apiKeyOverride) {
      runtimeMetrics.gemini.verifiedConnected = true;
      runtimeMetrics.gemini.status = 'connected';
      runtimeMetrics.gemini.degradedUntil = 0;
      runtimeMetrics.gemini.lastError = undefined;
      runtimeMetrics.gemini.sessionRequests += 1;
      runtimeMetrics.gemini.sessionTokens += usage?.totalTokens ?? 0;
    }

    return {
      ok: true,
      provider: 'gemini',
      modelUsed,
      latencyMs: Date.now() - startedAt,
      responsePreview: (response.text ?? '').trim(),
      usage,
      freeAccessNote: 'Live Gemini free-tier model responded successfully.',
    };
  } catch (err) {
    const classified =
      err instanceof ManagedAiError ? err : new ManagedAiError(classifyGeminiError(err));
    return {
      ok: false,
      provider: 'gemini',
      latencyMs: Date.now() - startedAt,
      freeAccessNote:
        classified.category === 'quota_exhausted'
          ? 'Gemini quota exhausted or unavailable for this request.'
          : 'Gemini connection test failed.',
      error: `${classified.message} (${classified.diagnostics})`,
    };
  }
}

export function getGlobalHealthSummary(ownerKey?: string | null) {
  const cfg = resolveEffectiveProviderConfig(ownerKey);
  const groqSummary = buildProviderHealthSummary('groq', cfg);
  const geminiSummary = buildProviderHealthSummary('gemini', cfg);
  return {
    groqConfigured: groqSummary.configured,
    geminiConfigured: geminiSummary.configured,
    aiConfigured: groqSummary.configured || geminiSummary.configured,
    preferredProvider: cfg.preferredProvider,
    providers: {
      groq: groqSummary,
      gemini: geminiSummary,
    },
    geminiModelHealth: getModelHealthSnapshot(),
  };
}
