import crypto from 'node:crypto';
import mammoth from 'mammoth';
import type {
  MessageAttachment,
  ProviderModelInfo,
  ProviderRateLimitInfo,
  TokenUsageStats,
} from '../../src/types/mirai.ts';

export const DEFAULT_GROQ_ENDPOINT = 'https://api.groq.com/openai/v1';

const ALLOWED_GROQ_HOSTS = new Set(['api.groq.com']);

const NON_CHAT_MODEL_PATTERN =
  /whisper|tts|orpheus|guard|safeguard|embed|rerank|moderation/i;
const VISION_MODEL_PATTERN = /llama-4|vision|maverick|scout/i;

const MODEL_PRIORITY_HINTS: Array<[RegExp, number]> = [
  [/^llama-3\.3-70b-versatile$/i, 100],
  [/^openai\/gpt-oss-120b$/i, 95],
  [/^qwen\/qwen3-32b$/i, 90],
  [/^meta-llama\/llama-4-scout/i, 85],
  [/^meta-llama\/llama-4-maverick/i, 84],
  [/^llama-3\.1-8b-instant$/i, 80],
  [/^openai\/gpt-oss-20b$/i, 78],
  [/^gemma2-9b-it$/i, 70],
];

const MODEL_CACHE_TTL_MS = 5 * 60 * 1000;
const modelCache = new Map<
  string,
  { models: ProviderModelInfo[]; rateLimit?: ProviderRateLimitInfo; fetchedAt: number }
>();

export class GroqHttpError extends Error {
  status: number;
  retryAfterMs?: number;
  rateLimit?: ProviderRateLimitInfo;
  code?: string;

  constructor(params: {
    message: string;
    status: number;
    retryAfterMs?: number;
    rateLimit?: ProviderRateLimitInfo;
    code?: string;
  }) {
    super(params.message);
    this.status = params.status;
    this.retryAfterMs = params.retryAfterMs;
    this.rateLimit = params.rateLimit;
    this.code = params.code;
  }
}

export function redactProviderSecrets(text: string): string {
  return text
    .replace(/gsk_[0-9A-Za-z_-]{10,}/g, '[REDACTED_KEY]')
    .replace(/AIza[0-9A-Za-z_-]{15,}/g, '[REDACTED_KEY]')
    .replace(/Bearer\s+[0-9A-Za-z._-]{12,}/gi, 'Bearer [REDACTED_KEY]');
}

export function validateGroqEndpoint(rawEndpoint?: string): string {
  const candidate = (rawEndpoint ?? DEFAULT_GROQ_ENDPOINT).trim() || DEFAULT_GROQ_ENDPOINT;
  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    throw new Error('Invalid Groq API endpoint URL. Expected https://api.groq.com/openai/v1');
  }

  if (parsed.protocol !== 'https:') {
    throw new Error('Groq API endpoint must use HTTPS.');
  }
  if (parsed.username || parsed.password) {
    throw new Error('Endpoint URL must not embed credentials.');
  }

  const host = parsed.hostname.toLowerCase();
  if (!ALLOWED_GROQ_HOSTS.has(host)) {
    throw new Error(
      `Unsupported Groq API host "${host}". Only official host api.groq.com is permitted.`
    );
  }

  const normalizedPath = parsed.pathname.replace(/\/+$/, '') || '/openai/v1';
  if (normalizedPath !== '/openai/v1') {
    throw new Error('Groq API endpoint path must be /openai/v1.');
  }

  return `https://${host}${normalizedPath}`;
}

export function parseGroqRateLimitHeaders(headers: Headers): ProviderRateLimitInfo | undefined {
  const reqLimit = Number(headers.get('x-ratelimit-limit-requests'));
  const reqRem = Number(headers.get('x-ratelimit-remaining-requests'));
  const reqReset = headers.get('x-ratelimit-reset-requests') ?? undefined;
  const tokLimit = Number(headers.get('x-ratelimit-limit-tokens'));
  const tokRem = Number(headers.get('x-ratelimit-remaining-tokens'));
  const tokReset = headers.get('x-ratelimit-reset-tokens') ?? undefined;

  const hasAny =
    Number.isFinite(reqLimit) ||
    Number.isFinite(reqRem) ||
    Number.isFinite(tokLimit) ||
    Number.isFinite(tokRem);

  if (!hasAny) return undefined;

  return {
    requestsLimit: Number.isFinite(reqLimit) ? reqLimit : undefined,
    requestsRemaining: Number.isFinite(reqRem) ? reqRem : undefined,
    requestsReset: reqReset,
    tokensLimit: Number.isFinite(tokLimit) ? tokLimit : undefined,
    tokensRemaining: Number.isFinite(tokRem) ? tokRem : undefined,
    tokensReset: tokReset,
    updatedAt: Date.now(),
  };
}

function parseRetryAfterMs(headers: Headers, bodyText: string): number | undefined {
  const retryHeader = headers.get('retry-after');
  if (retryHeader) {
    const sec = Number(retryHeader);
    if (Number.isFinite(sec) && sec > 0) {
      return Math.min(sec * 1000, 15_000);
    }
  }
  const match = bodyText.match(/try again in\s+(\d+(?:\.\d+)?)(ms|s|m)/i);
  if (match) {
    const val = Number(match[1]);
    const unit = match[2].toLowerCase();
    if (Number.isFinite(val) && val > 0) {
      const ms = unit === 'ms' ? val : unit === 'm' ? val * 60_000 : val * 1000;
      return Math.min(ms, 15_000);
    }
  }
  return undefined;
}

function scoreGroqModel(id: string): number {
  for (const [pattern, score] of MODEL_PRIORITY_HINTS) {
    if (pattern.test(id)) return score;
  }
  if (/70b|120b/i.test(id)) return 65;
  if (/32b|20b|17b/i.test(id)) return 55;
  if (/8b|9b/i.test(id)) return 45;
  return 30;
}

function cacheKeyFor(endpoint: string, apiKey: string): string {
  const digest = crypto.createHash('sha256').update(apiKey).digest('hex').slice(0, 12);
  return `${endpoint}::${digest}`;
}

export async function fetchGroqModels(params: {
  apiKey: string;
  endpoint?: string;
  forceRefresh?: boolean;
  signal?: AbortSignal;
}): Promise<{ models: ProviderModelInfo[]; rateLimit?: ProviderRateLimitInfo }> {
  const endpoint = validateGroqEndpoint(params.endpoint);
  const key = params.apiKey.trim();
  if (!key) {
    throw new GroqHttpError({ message: 'MISSING_GROQ_API_KEY', status: 401 });
  }

  const cKey = cacheKeyFor(endpoint, key);
  const cached = modelCache.get(cKey);
  if (!params.forceRefresh && cached && Date.now() - cached.fetchedAt < MODEL_CACHE_TTL_MS) {
    return { models: cached.models, rateLimit: cached.rateLimit };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15_000);
  const onParentAbort = () => controller.abort();
  params.signal?.addEventListener('abort', onParentAbort, { once: true });

  try {
    const response = await fetch(`${endpoint}/models`, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${key}`,
        Accept: 'application/json',
      },
      signal: controller.signal,
    });

    const rateLimit = parseGroqRateLimitHeaders(response.headers);
    const rawText = await response.text();

    if (!response.ok) {
      let errMsg = rawText;
      let code: string | undefined;
      try {
        const parsed = JSON.parse(rawText) as { error?: { message?: string; code?: string } };
        errMsg = parsed.error?.message || rawText;
        code = parsed.error?.code;
      } catch {
        // Keep rawText
      }
      throw new GroqHttpError({
        message: redactProviderSecrets(errMsg || `Groq models error HTTP ${response.status}`),
        status: response.status,
        retryAfterMs: parseRetryAfterMs(response.headers, rawText),
        rateLimit,
        code,
      });
    }

    const payload = JSON.parse(rawText) as {
      data?: Array<{
        id?: string;
        active?: boolean;
        owned_by?: string;
        context_window?: number;
      }>;
    };

    const rawModels = Array.isArray(payload.data) ? payload.data : [];
    const filtered: ProviderModelInfo[] = rawModels
      .filter((m) => {
        if (!m.id) return false;
        if (m.active === false) return false;
        if (NON_CHAT_MODEL_PATTERN.test(m.id)) return false;
        return true;
      })
      .map((m) => ({
        id: m.id!,
        ownedBy: m.owned_by,
        contextWindow: typeof m.context_window === 'number' ? m.context_window : undefined,
        supportsVision: VISION_MODEL_PATTERN.test(m.id!),
        active: m.active !== false,
      }))
      .sort((a, b) => scoreGroqModel(b.id) - scoreGroqModel(a.id));

    modelCache.set(cKey, { models: filtered, rateLimit, fetchedAt: Date.now() });
    return { models: filtered, rateLimit };
  } finally {
    clearTimeout(timer);
    params.signal?.removeEventListener('abort', onParentAbort);
  }
}

export interface GroqHistoryTurn {
  role: 'user' | 'assistant';
  content: string;
  attachments?: MessageAttachment[];
}

type GroqMessageContent =
  | string
  | Array<
      | { type: 'text'; text: string }
      | { type: 'image_url'; image_url: { url: string } }
    >;

interface GroqChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: GroqMessageContent;
}

async function attachmentToGroqSegments(
  attachment: MessageAttachment,
  supportsVision: boolean
): Promise<{ text?: string; imageUrl?: string; requiresMultimodalFallback?: boolean }> {
  const mime = attachment.mimeType.toLowerCase();

  if (attachment.kind === 'image' && attachment.dataBase64) {
    if (supportsVision) {
      const normalizedMime = mime === 'image/jpg' ? 'image/jpeg' : mime;
      return { imageUrl: `data:${normalizedMime};base64,${attachment.dataBase64}` };
    }
    return {
      requiresMultimodalFallback: true,
      text: `[Attached Image: ${attachment.name} (${attachment.mimeType}) — active text model does not accept raw image bytes]`,
    };
  }

  if (attachment.kind === 'pdf') {
    if (attachment.extractedSummary) {
      return {
        text: `[Attached PDF: ${attachment.name}]\n${attachment.extractedSummary}`,
      };
    }
    return {
      requiresMultimodalFallback: true,
      text: `[Attached PDF Document: ${attachment.name} — binary PDF requires multimodal PDF reader]`,
    };
  }

  if (
    attachment.dataBase64 &&
    (attachment.kind === 'spreadsheet' ||
      attachment.name.toLowerCase().endsWith('.xlsx') ||
      mime === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
  ) {
    const { extractXlsxText } = await import('./fileProcessingService.ts');
    const extracted = await extractXlsxText(attachment.dataBase64, attachment.name);
    return { text: extracted.slice(0, 60_000) };
  }

  if (
    attachment.kind === 'document' &&
    attachment.dataBase64 &&
    (mime === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
      attachment.name.toLowerCase().endsWith('.docx'))
  ) {
    try {
      const buffer = Buffer.from(attachment.dataBase64, 'base64');
      const result = await mammoth.extractRawText({ buffer });
      const extracted = result.value.trim().slice(0, 60_000);
      return {
        text: `[Attached DOCX Document: ${attachment.name}]\n${extracted || '(Document appears empty)'}`,
      };
    } catch {
      return {
        text: `[Attached DOCX Document: ${attachment.name} — Unable to extract text]`,
      };
    }
  }

  if (attachment.kind === 'text' && attachment.dataBase64) {
    try {
      const text = Buffer.from(attachment.dataBase64, 'base64').toString('utf8').slice(0, 60_000);
      return { text: `[Attached File: ${attachment.name}]\n\`\`\`\n${text}\n\`\`\`` };
    } catch {
      return { text: `[Attached File: ${attachment.name}]` };
    }
  }

  if (attachment.extractedSummary) {
    return {
      text: `[Previously Attached File: ${attachment.name}]\n${attachment.extractedSummary}`,
    };
  }

  return { text: `[Attached File: ${attachment.name} (${attachment.mimeType})]` };
}

export async function buildGroqMessages(params: {
  history: GroqHistoryTurn[];
  systemInstruction: string;
  supportsVision: boolean;
}): Promise<{ messages: GroqChatMessage[]; needsMultimodalProvider: boolean }> {
  const messages: GroqChatMessage[] = [
    { role: 'system', content: params.systemInstruction },
  ];
  let needsMultimodalProvider = false;

  for (const turn of params.history) {
    const textChunks: string[] = [];
    const imageUrls: string[] = [];

    if (turn.attachments && turn.attachments.length > 0) {
      for (const att of turn.attachments) {
        const seg = await attachmentToGroqSegments(att, params.supportsVision);
        if (seg.requiresMultimodalFallback) {
          needsMultimodalProvider = true;
        }
        if (seg.text) textChunks.push(seg.text);
        if (seg.imageUrl) imageUrls.push(seg.imageUrl);
      }
    }

    if (turn.content.trim()) {
      textChunks.push(turn.content);
    } else if (textChunks.length === 0 && imageUrls.length > 0) {
      textChunks.push('Please analyze the attached image thoroughly.');
    }

    if (imageUrls.length > 0 && turn.role === 'user') {
      const parts: Array<
        { type: 'text'; text: string } | { type: 'image_url'; image_url: { url: string } }
      > = [];
      if (textChunks.length > 0) {
        parts.push({ type: 'text', text: textChunks.join('\n\n') });
      }
      for (const url of imageUrls) {
        parts.push({ type: 'image_url', image_url: { url } });
      }
      messages.push({ role: 'user', content: parts });
    } else if (textChunks.length > 0) {
      messages.push({
        role: turn.role,
        content: textChunks.join('\n\n'),
      });
    }
  }

  return { messages, needsMultimodalProvider };
}

export async function* streamGroqChatCompletion(params: {
  apiKey: string;
  endpoint?: string;
  model: string;
  messages: GroqChatMessage[];
  signal?: AbortSignal;
  temperature?: number;
  maxTokens?: number;
  onRateLimit?: (rateLimit: ProviderRateLimitInfo) => void;
  onUsage?: (usage: TokenUsageStats) => void;
}): AsyncGenerator<string, void, unknown> {
  const endpoint = validateGroqEndpoint(params.endpoint);
  const key = params.apiKey.trim();
  if (!key) {
    throw new GroqHttpError({ message: 'MISSING_GROQ_API_KEY', status: 401 });
  }

  const body: Record<string, unknown> = {
    model: params.model,
    messages: params.messages,
    stream: true,
    stream_options: { include_usage: true },
  };
  if (typeof params.temperature === 'number') {
    body.temperature = params.temperature;
  }
  if (typeof params.maxTokens === 'number') {
    body.max_tokens = params.maxTokens;
  }

  const response = await fetch(`${endpoint}/chat/completions`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${key}`,
      'Content-Type': 'application/json',
      Accept: 'text/event-stream',
    },
    body: JSON.stringify(body),
    signal: params.signal,
  });

  const rateLimit = parseGroqRateLimitHeaders(response.headers);
  if (rateLimit) {
    params.onRateLimit?.(rateLimit);
  }

  if (!response.ok) {
    const rawText = await response.text();
    let errMsg = rawText;
    let code: string | undefined;
    try {
      const parsed = JSON.parse(rawText) as { error?: { message?: string; code?: string } };
      errMsg = parsed.error?.message || rawText;
      code = parsed.error?.code;
    } catch {
      // Keep rawText
    }
    throw new GroqHttpError({
      message: redactProviderSecrets(errMsg || `Groq HTTP ${response.status}`),
      status: response.status,
      retryAfterMs: parseRetryAfterMs(response.headers, rawText),
      rateLimit,
      code,
    });
  }

  if (!response.body) {
    throw new GroqHttpError({
      message: 'Groq returned an empty response stream.',
      status: 502,
      rateLimit,
    });
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';

      for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line || !line.startsWith('data:')) continue;
        const payload = line.slice(5).trim();
        if (!payload || payload === '[DONE]') continue;

        let parsed: {
          choices?: Array<{ delta?: { content?: string }; message?: { content?: string } }>;
          usage?: {
            prompt_tokens?: number;
            completion_tokens?: number;
            total_tokens?: number;
          };
          x_groq?: {
            usage?: {
              prompt_tokens?: number;
              completion_tokens?: number;
              total_tokens?: number;
            };
          };
          error?: { message?: string; code?: string };
        };
        try {
          parsed = JSON.parse(payload);
        } catch {
          continue;
        }

        if (parsed.error?.message) {
          throw new GroqHttpError({
            message: redactProviderSecrets(parsed.error.message),
            status: 502,
            code: parsed.error.code,
          });
        }

        const usageObj = parsed.usage || parsed.x_groq?.usage;
        if (usageObj) {
          params.onUsage?.({
            promptTokens: usageObj.prompt_tokens,
            completionTokens: usageObj.completion_tokens,
            totalTokens: usageObj.total_tokens,
          });
        }

        const deltaText = parsed.choices?.[0]?.delta?.content ?? parsed.choices?.[0]?.message?.content;
        if (typeof deltaText === 'string' && deltaText.length > 0) {
          yield deltaText;
        }
      }
    }
  } finally {
    reader.releaseLock();
  }
}

export async function generateGroqChatCompletion(params: {
  apiKey: string;
  endpoint?: string;
  model: string;
  messages: GroqChatMessage[];
  signal?: AbortSignal;
  responseFormatJson?: boolean;
}): Promise<{
  text: string;
  usage?: TokenUsageStats;
  rateLimit?: ProviderRateLimitInfo;
}> {
  const endpoint = validateGroqEndpoint(params.endpoint);
  const key = params.apiKey.trim();
  if (!key) {
    throw new GroqHttpError({ message: 'MISSING_GROQ_API_KEY', status: 401 });
  }

  const body: Record<string, unknown> = {
    model: params.model,
    messages: params.messages,
    stream: false,
  };
  if (params.responseFormatJson) {
    body.response_format = { type: 'json_object' };
  }

  const response = await fetch(`${endpoint}/chat/completions`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${key}`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify(body),
    signal: params.signal,
  });

  const rateLimit = parseGroqRateLimitHeaders(response.headers);
  const rawText = await response.text();

  if (!response.ok) {
    let errMsg = rawText;
    let code: string | undefined;
    try {
      const parsed = JSON.parse(rawText) as { error?: { message?: string; code?: string } };
      errMsg = parsed.error?.message || rawText;
      code = parsed.error?.code;
    } catch {
      // Keep rawText
    }
    throw new GroqHttpError({
      message: redactProviderSecrets(errMsg || `Groq HTTP ${response.status}`),
      status: response.status,
      retryAfterMs: parseRetryAfterMs(response.headers, rawText),
      rateLimit,
      code,
    });
  }

  const data = JSON.parse(rawText) as {
    choices?: Array<{ message?: { content?: string } }>;
    usage?: {
      prompt_tokens?: number;
      completion_tokens?: number;
      total_tokens?: number;
    };
  };

  const text = data.choices?.[0]?.message?.content ?? '';
  const usage: TokenUsageStats | undefined = data.usage
    ? {
        promptTokens: data.usage.prompt_tokens,
        completionTokens: data.usage.completion_tokens,
        totalTokens: data.usage.total_tokens,
      }
    : undefined;

  return { text, usage, rateLimit };
}
