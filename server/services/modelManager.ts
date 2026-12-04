import { GoogleGenAI, ThinkingLevel, type Content } from '@google/genai';
import type { ModelId, ReasoningLevel, TokenUsageStats } from '../../src/types/mirai.ts';

export type ErrorCategory =
  | 'auth'
  | 'rate_limit'
  | 'quota_exhausted'
  | 'overload'
  | 'timeout'
  | 'unsupported'
  | 'bad_request'
  | 'unknown';

export interface ClassifiedError {
  category: ErrorCategory;
  status: number;
  retryable: boolean;
  shouldFallback: boolean;
  retryAfterMs?: number;
  userMessage: string;
  diagnostics: string;
}

export interface ModelHealthState {
  model: ModelId;
  degradedUntil: number;
  consecutiveFailures: number;
  lastErrorCategory?: ErrorCategory;
}

export const VERIFIED_TEXT_MODELS: readonly ModelId[] = [
  'gemini-3.1-flash-lite',
  'gemini-4-hydrogen',
] as const;

const MAX_RETRIES_PRIMARY = 1; // 1 retry with backoff+jitter before switching to fallback
const MAX_RETRIES_FALLBACK = 1;
const BASE_BACKOFF_MS = 650;
const MAX_BACKOFF_MS = 4500;
const REQUEST_TIMEOUT_MS = 45_000;
const DEGRADED_COOLDOWN_MS = 45_000;

const modelHealthMap = new Map<ModelId, ModelHealthState>();

export function createGeminiClient(apiKeyOverride?: string): GoogleGenAI {
  const apiKey = (apiKeyOverride ?? process.env.GEMINI_API_KEY)?.trim();
  if (!apiKey) {
    throw new Error('MISSING_API_KEY');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

export function isGeminiConfigured(apiKeyOverride?: string): boolean {
  return Boolean((apiKeyOverride ?? process.env.GEMINI_API_KEY)?.trim());
}

export function resolveSupportedTextModel(requested?: string): ModelId {
  if (requested && VERIFIED_TEXT_MODELS.includes(requested as ModelId)) {
    return requested as ModelId;
  }
  return 'gemini-3.1-flash-lite';
}

function redactSecrets(text: string): string {
  return text.replace(/AIza[0-9A-Za-z_-]{20,}/g, '[REDACTED_KEY]');
}

function extractRetryAfterMs(error: unknown, rawText: string): number | undefined {
  // Check HTTP headers if present on ApiError-like object
  const errObj = error as {
    headers?: { get?: (k: string) => string | null } | Record<string, string>;
    retryDelay?: string;
  };
  if (errObj?.headers) {
    const headerVal =
      typeof errObj.headers.get === 'function'
        ? errObj.headers.get('retry-after')
        : (errObj.headers as Record<string, string>)['retry-after'];
    if (headerVal) {
      const sec = Number(headerVal);
      if (Number.isFinite(sec) && sec > 0) {
        return Math.min(sec * 1000, 10_000);
      }
    }
  }

  // Parse Google API JSON retryDelay e.g. "retryDelay": "4s" or "Please retry in 3.5s"
  const retryMatch =
    rawText.match(/"retryDelay"\s*:\s*"(\d+(?:\.\d+)?)s"/i) ||
    rawText.match(/retry in\s+(\d+(?:\.\d+)?)s/i);
  if (retryMatch) {
    const sec = Number(retryMatch[1]);
    if (Number.isFinite(sec) && sec > 0) {
      return Math.min(sec * 1000, 10_000);
    }
  }
  return undefined;
}

export function classifyGeminiError(error: unknown): ClassifiedError {
  const rawOriginal = error instanceof Error ? error.message : String(error);
  const raw = redactSecrets(rawOriginal);
  const lower = raw.toLowerCase();
  const statusProp = (error as { status?: number })?.status;

  if (
    raw === 'MISSING_API_KEY' ||
    statusProp === 401 ||
    statusProp === 403 ||
    lower.includes('api key not valid') ||
    lower.includes('api_key_invalid') ||
    lower.includes('invalid api key') ||
    lower.includes('permission_denied') ||
    lower.includes('unauthenticated') ||
    lower.includes('unauthorized')
  ) {
    return {
      category: 'auth',
      status: statusProp === 401 ? 401 : 403,
      retryable: false,
      shouldFallback: false,
      userMessage:
        'MIR.AI authentication failed. Please verify your GEMINI_API_KEY in Settings > Secrets.',
      diagnostics: raw.slice(0, 350),
    };
  }

  if (statusProp === 429 || lower.includes('429') || lower.includes('resource_exhausted')) {
    const retryAfterMs = extractRetryAfterMs(error, raw);
    const isHardQuotaZero =
      lower.includes('limit: 0') ||
      lower.includes('exceeded your current quota') ||
      lower.includes('billing');

    if (isHardQuotaZero && !retryAfterMs) {
      return {
        category: 'quota_exhausted',
        status: 429,
        retryable: false,
        shouldFallback: true, // Another free-tier model may still have quota
        userMessage:
          'This AI model reached its current quota limit. Switching to an available model or try again shortly.',
        diagnostics: raw.slice(0, 350),
      };
    }

    return {
      category: 'rate_limit',
      status: 429,
      retryable: true,
      shouldFallback: true,
      retryAfterMs,
      userMessage:
        'MIR.AI is receiving many requests right now. Please wait a moment and try again.',
      diagnostics: raw.slice(0, 350),
    };
  }

  if (
    statusProp === 503 ||
    statusProp === 500 ||
    statusProp === 502 ||
    statusProp === 504 ||
    lower.includes('503') ||
    lower.includes('unavailable') ||
    lower.includes('high demand') ||
    lower.includes('overloaded') ||
    lower.includes('service unavailable') ||
    lower.includes('internal error')
  ) {
    return {
      category: 'overload',
      status: 503,
      retryable: true,
      shouldFallback: true,
      userMessage:
        'All currently available AI models are temporarily unavailable. Please try again shortly.',
      diagnostics: raw.slice(0, 350),
    };
  }

  if (
    lower.includes('timeout') ||
    lower.includes('timed out') ||
    lower.includes('etimedout') ||
    lower.includes('econnreset') ||
    lower.includes('econnrefused') ||
    lower.includes('fetch failed') ||
    lower.includes('network')
  ) {
    return {
      category: 'timeout',
      status: 504,
      retryable: true,
      shouldFallback: true,
      userMessage:
        'Connection timed out while reaching the AI service. Please try again.',
      diagnostics: raw.slice(0, 350),
    };
  }

  if (statusProp === 404 || lower.includes('not_found') || lower.includes('not found')) {
    return {
      category: 'unsupported',
      status: 404,
      retryable: false,
      shouldFallback: true,
      userMessage: 'The requested model was unavailable. Trying another supported model.',
      diagnostics: raw.slice(0, 350),
    };
  }

  if (statusProp === 400 || lower.includes('invalid_argument')) {
    return {
      category: 'bad_request',
      status: 400,
      retryable: false,
      shouldFallback: false,
      userMessage: 'The request could not be processed. Please check your message or attachment.',
      diagnostics: raw.slice(0, 350),
    };
  }

  return {
    category: 'unknown',
    status: 500,
    retryable: false,
    shouldFallback: false,
    userMessage: 'Something went wrong while generating a response. Please try again.',
    diagnostics: raw.slice(0, 350),
  };
}

function getModelHealth(model: ModelId): ModelHealthState {
  let state = modelHealthMap.get(model);
  if (!state) {
    state = { model, degradedUntil: 0, consecutiveFailures: 0 };
    modelHealthMap.set(model, state);
  }
  return state;
}

export function markModelHealthy(model: ModelId): void {
  modelHealthMap.set(model, {
    model,
    degradedUntil: 0,
    consecutiveFailures: 0,
  });
}

export function markModelDegraded(model: ModelId, category: ErrorCategory): void {
  const prev = getModelHealth(model);
  const failures = prev.consecutiveFailures + 1;
  const cooldown = Math.min(DEGRADED_COOLDOWN_MS * failures, 120_000);
  modelHealthMap.set(model, {
    model,
    degradedUntil: Date.now() + cooldown,
    consecutiveFailures: failures,
    lastErrorCategory: category,
  });
}

export function resetModelHealth(): void {
  modelHealthMap.clear();
}

export function getModelHealthSnapshot(): ModelHealthState[] {
  const now = Date.now();
  return VERIFIED_TEXT_MODELS.map((m) => {
    const state = getModelHealth(m);
    return {
      ...state,
      degradedUntil: state.degradedUntil > now ? state.degradedUntil : 0,
    };
  });
}

export function buildOrderedModelChain(primaryRequested?: string): ModelId[] {
  const primary = resolveSupportedTextModel(primaryRequested);
  const others = VERIFIED_TEXT_MODELS.filter((m) => m !== primary);
  const now = Date.now();

  const healthy: ModelId[] = [];
  const degraded: ModelId[] = [];

  for (const m of [primary, ...others]) {
    const state = getModelHealth(m);
    if (state.degradedUntil > now) {
      degraded.push(m);
    } else {
      healthy.push(m);
    }
  }

  // Always preserve at least one attempt on primary or healthy models first
  return [...healthy, ...degraded];
}

function computeDelayWithJitter(attemptIndex: number, retryAfterMs?: number): number {
  if (retryAfterMs && retryAfterMs > 0) {
    const jitter = Math.floor(Math.random() * 250);
    return Math.min(retryAfterMs + jitter, 10_000);
  }
  const exp = Math.min(BASE_BACKOFF_MS * Math.pow(2, attemptIndex), MAX_BACKOFF_MS);
  const jitter = Math.floor(Math.random() * (exp * 0.35));
  return exp + jitter;
}

export async function sleepWithAbort(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(Object.assign(new Error('ABORTED'), { name: 'AbortError' }));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(Object.assign(new Error('ABORTED'), { name: 'AbortError' }));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function mapThinkingLevel(level: ReasoningLevel): ThinkingLevel {
  switch (level) {
    case 'low':
      return ThinkingLevel.LOW;
    case 'high':
      return ThinkingLevel.HIGH;
    case 'medium':
    default:
      return ThinkingLevel.MEDIUM;
  }
}

export function buildConfigForModel(params: {
  modelId: ModelId;
  systemInstruction: string;
  reasoningLevel?: ReasoningLevel;
  tools?: Array<Record<string, unknown>>;
}): Record<string, unknown> {
  const config: Record<string, unknown> = {
    systemInstruction: params.systemInstruction,
  };
  if (params.modelId === 'gemini-4-hydrogen' && !params.tools) {
    config.thinkingConfig = {
      thinkingLevel: mapThinkingLevel(params.reasoningLevel ?? 'medium'),
    };
  }
  if (params.tools && params.tools.length > 0) {
    config.tools = params.tools;
  }
  return config;
}

export class ManagedAiError extends Error {
  status: number;
  category: ErrorCategory;
  diagnostics: string;

  constructor(classified: ClassifiedError) {
    super(classified.userMessage);
    this.status = classified.status;
    this.category = classified.category;
    this.diagnostics = classified.diagnostics;
  }
}

export type StreamCallOverride = (params: {
  ai: GoogleGenAI;
  modelId: ModelId;
  contents: Content[];
  config: Record<string, unknown>;
  signal: AbortSignal;
}) => Promise<AsyncIterable<{ text?: string; candidates?: unknown[] }>>;

export type GenerateCallOverride = (params: {
  ai: GoogleGenAI;
  modelId: ModelId;
  contents: Content[] | string;
  config: Record<string, unknown>;
  signal: AbortSignal;
}) => Promise<{ text?: string; candidates?: unknown[] }>;

export async function* streamWithModelFallback(params: {
  primaryModel?: string;
  apiKey?: string;
  contents: Content[];
  systemInstruction: string;
  reasoningLevel?: ReasoningLevel;
  tools?: Array<Record<string, unknown>>;
  signal?: AbortSignal;
  onStatus?: (message: string) => void;
  onModelSelected?: (modelId: ModelId) => void;
  onChunkMeta?: (chunk: { candidates?: unknown[] }) => void;
  onUsage?: (usage: TokenUsageStats) => void;
  _streamOverride?: StreamCallOverride;
}): AsyncGenerator<string, ModelId, unknown> {
  const ai = params._streamOverride
    ? (null as unknown as GoogleGenAI)
    : createGeminiClient(params.apiKey);
  const chain = buildOrderedModelChain(params.primaryModel);
  let lastClassified: ClassifiedError | null = null;
  let switchedToFallback = false;

  for (let mIdx = 0; mIdx < chain.length; mIdx += 1) {
    const modelId = chain[mIdx];
    const maxRetries = mIdx === 0 ? MAX_RETRIES_PRIMARY : MAX_RETRIES_FALLBACK;

    if (mIdx > 0 && !switchedToFallback) {
      switchedToFallback = true;
      params.onStatus?.(
        'MIR.AI is temporarily experiencing high demand. Connecting to another available AI model...'
      );
    }

    for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
      if (params.signal?.aborted) {
        throw Object.assign(new Error('ABORTED'), { name: 'AbortError' });
      }

      const attemptController = new AbortController();
      const timeoutId = setTimeout(() => attemptController.abort(), REQUEST_TIMEOUT_MS);
      const onParentAbort = () => attemptController.abort();
      params.signal?.addEventListener('abort', onParentAbort, { once: true });

      let yieldedAny = false;

      try {
        const config = buildConfigForModel({
          modelId,
          systemInstruction: params.systemInstruction,
          reasoningLevel: params.reasoningLevel,
          tools: params.tools,
        });

        const stream = params._streamOverride
          ? await params._streamOverride({
              ai,
              modelId,
              contents: params.contents,
              config,
              signal: attemptController.signal,
            })
          : await ai.models.generateContentStream({
              model: modelId,
              contents: params.contents,
              config: { ...config, abortSignal: attemptController.signal },
            });

        params.onModelSelected?.(modelId);

        for await (const chunk of stream) {
          if (params.signal?.aborted) {
            throw Object.assign(new Error('ABORTED'), { name: 'AbortError' });
          }
          const usageMeta = (
            chunk as {
              usageMetadata?: {
                promptTokenCount?: number;
                candidatesTokenCount?: number;
                totalTokenCount?: number;
              };
            }
          ).usageMetadata;
          if (usageMeta) {
            params.onUsage?.({
              promptTokens: usageMeta.promptTokenCount,
              completionTokens: usageMeta.candidatesTokenCount,
              totalTokens: usageMeta.totalTokenCount,
            });
          }
          if (chunk.candidates) {
            params.onChunkMeta?.({ candidates: chunk.candidates });
          }
          if (chunk.text) {
            yieldedAny = true;
            yield chunk.text;
          }
        }

        markModelHealthy(modelId);
        return modelId;
      } catch (error) {
        if (params.signal?.aborted) {
          throw Object.assign(new Error('ABORTED'), { name: 'AbortError' });
        }

        // Convert timeout abort into timeout error
        const normalizedErr = attemptController.signal.aborted
          ? new Error('Request timed out after 45s')
          : error;

        const classified = classifyGeminiError(normalizedErr);
        lastClassified = classified;

        // If partial text already streamed to UI, do not retry/duplicate output
        if (yieldedAny) {
          throw new ManagedAiError(classified);
        }

        // Permanent errors (auth / invalid key / bad request) stop immediately
        if (!classified.shouldFallback && !classified.retryable) {
          throw new ManagedAiError(classified);
        }

        if (classified.category === 'overload' || classified.category === 'quota_exhausted') {
          markModelDegraded(modelId, classified.category);
        }

        const canRetrySameModel = classified.retryable && attempt < maxRetries;
        if (canRetrySameModel) {
          if (mIdx === 0 && attempt === 0) {
            params.onStatus?.(
              'MIR.AI is temporarily experiencing high demand. Connecting to another available AI model...'
            );
          }
          const delay = computeDelayWithJitter(attempt, classified.retryAfterMs);
          await sleepWithAbort(delay, params.signal);
          continue;
        }

        // Exhausted retries for this model -> move to next fallback model if allowed
        if (classified.shouldFallback && mIdx < chain.length - 1) {
          break;
        }

        throw new ManagedAiError(classified);
      } finally {
        clearTimeout(timeoutId);
        params.signal?.removeEventListener('abort', onParentAbort);
      }
    }
  }

  if (lastClassified) {
    throw new ManagedAiError({
      ...lastClassified,
      userMessage:
        lastClassified.category === 'auth' || lastClassified.category === 'bad_request'
          ? lastClassified.userMessage
          : 'All currently available AI models are temporarily unavailable. Please try again shortly.',
    });
  }

  throw new ManagedAiError({
    category: 'overload',
    status: 503,
    retryable: false,
    shouldFallback: false,
    userMessage:
      'All currently available AI models are temporarily unavailable. Please try again shortly.',
    diagnostics: 'No compatible models succeeded.',
  });
}

export async function generateWithModelFallback(params: {
  primaryModel?: string;
  apiKey?: string;
  contents: Content[] | string;
  systemInstruction: string;
  reasoningLevel?: ReasoningLevel;
  tools?: Array<Record<string, unknown>>;
  extraConfig?: Record<string, unknown>;
  signal?: AbortSignal;
  _generateOverride?: GenerateCallOverride;
}): Promise<{
  response: { text?: string; candidates?: unknown[]; usageMetadata?: unknown };
  modelUsed: ModelId;
}> {
  const ai = params._generateOverride
    ? (null as unknown as GoogleGenAI)
    : createGeminiClient(params.apiKey);
  const chain = buildOrderedModelChain(params.primaryModel);
  let lastClassified: ClassifiedError | null = null;

  for (let mIdx = 0; mIdx < chain.length; mIdx += 1) {
    const modelId = chain[mIdx];
    const maxRetries = mIdx === 0 ? MAX_RETRIES_PRIMARY : MAX_RETRIES_FALLBACK;

    for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
      if (params.signal?.aborted) {
        throw Object.assign(new Error('ABORTED'), { name: 'AbortError' });
      }

      const attemptController = new AbortController();
      const timeoutId = setTimeout(() => attemptController.abort(), REQUEST_TIMEOUT_MS);
      const onParentAbort = () => attemptController.abort();
      params.signal?.addEventListener('abort', onParentAbort, { once: true });

      try {
        const config = {
          ...buildConfigForModel({
            modelId,
            systemInstruction: params.systemInstruction,
            reasoningLevel: params.reasoningLevel,
            tools: params.tools,
          }),
          ...(params.extraConfig ?? {}),
        };

        const response = params._generateOverride
          ? await params._generateOverride({
              ai,
              modelId,
              contents: params.contents,
              config,
              signal: attemptController.signal,
            })
          : await ai.models.generateContent({
              model: modelId,
              contents: params.contents,
              config: { ...config, abortSignal: attemptController.signal },
            });

        markModelHealthy(modelId);
        return { response, modelUsed: modelId };
      } catch (error) {
        if (params.signal?.aborted) {
          throw Object.assign(new Error('ABORTED'), { name: 'AbortError' });
        }

        const normalizedErr = attemptController.signal.aborted
          ? new Error('Request timed out after 45s')
          : error;

        const classified = classifyGeminiError(normalizedErr);
        lastClassified = classified;

        if (!classified.shouldFallback && !classified.retryable) {
          throw new ManagedAiError(classified);
        }

        if (classified.category === 'overload' || classified.category === 'quota_exhausted') {
          markModelDegraded(modelId, classified.category);
        }

        if (classified.retryable && attempt < maxRetries) {
          const delay = computeDelayWithJitter(attempt, classified.retryAfterMs);
          await sleepWithAbort(delay, params.signal);
          continue;
        }

        if (classified.shouldFallback && mIdx < chain.length - 1) {
          break;
        }

        throw new ManagedAiError(classified);
      } finally {
        clearTimeout(timeoutId);
        params.signal?.removeEventListener('abort', onParentAbort);
      }
    }
  }

  throw new ManagedAiError(
    lastClassified ?? {
      category: 'overload',
      status: 503,
      retryable: false,
      shouldFallback: false,
      userMessage:
        'All currently available AI models are temporarily unavailable. Please try again shortly.',
      diagnostics: 'No compatible models succeeded.',
    }
  );
}
