import type {
  AIModeId,
  AIProviderId,
  ChartDataset,
  ChatMessage,
  CodeExecutionData,
  ConcreteImageProviderId,
  ConcreteProviderId,
  Conversation,
  GeminiModelId,
  GeneratedFileArtifact,
  GeneratedImageAsset,
  ImageAspectRatio,
  ImageProviderId,
  ImageProvidersStatusResponse,
  ImageStylePreset,
  MessageAttachment,
  ModelId,
  ProviderHealthSummary,
  ProviderModelInfo,
  ProviderRateLimitInfo,
  ProviderSettingsResponse,
  ProviderTestResult,
  ReasoningLevel,
  SearchSource,
  TaskRouteKind,
  TokenUsageStats,
  UILanguage,
  UserMemoryItem,
  UserProfile,
  UserSettings,
} from '../types/mirai';

let authToken: string | null = null;
let workspaceToken: string | null = null;

export function setAuthToken(token: string | null): void {
  authToken = token;
}

export function getAuthToken(): string | null {
  return authToken;
}

export async function ensureWorkspaceSession(): Promise<void> {
  if (authToken || workspaceToken) return;
  try {
    const res = await fetch('/api/workspace/session', { method: 'POST' });
    if (res.ok) {
      const data = (await res.json()) as { workspaceToken?: string };
      if (data.workspaceToken) {
        workspaceToken = data.workspaceToken;
      }
    }
  } catch {
    // Non-fatal
  }
}

function buildAuthHeaders(extra?: HeadersInit): Headers {
  const headers = new Headers(extra);
  if (authToken) {
    headers.set('Authorization', `Bearer ${authToken}`);
  } else if (workspaceToken) {
    headers.set('X-Mirai-Workspace', workspaceToken);
  }
  return headers;
}

export class ApiError extends Error {
  diagnostics?: string;
  constructor(message: string, diagnostics?: string) {
    super(message);
    this.diagnostics = diagnostics;
  }
}

async function apiFetch<T>(url: string, options: RequestInit = {}): Promise<T> {
  const headers = buildAuthHeaders(options.headers);
  if (!headers.has('Content-Type') && options.body) {
    headers.set('Content-Type', 'application/json');
  }

  const response = await fetch(url, { ...options, headers });
  const contentType = response.headers.get('content-type') || '';
  const data = contentType.includes('application/json') ? await response.json() : null;

  if (!response.ok) {
    const message =
      data && typeof data.error === 'string'
        ? data.error
        : 'Something went wrong. Please try again.';
    const diagnostics = data && typeof data.diagnostics === 'string' ? data.diagnostics : undefined;
    throw new ApiError(message, diagnostics);
  }

  return data as T;
}

export async function downloadGeneratedFileApi(
  downloadUrl: string,
  fileName: string
): Promise<void> {
  await ensureWorkspaceSession();
  const headers = buildAuthHeaders();
  const response = await fetch(downloadUrl, { headers });
  if (!response.ok) {
    const ct = response.headers.get('content-type') || '';
    const errJson = ct.includes('application/json') ? await response.json() : null;
    throw new ApiError(
      errJson && typeof errJson.error === 'string'
        ? errJson.error
        : 'Unable to download generated file.'
    );
  }
  const blob = await response.blob();
  const objectUrl = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = objectUrl;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1500);
}

export async function fetchHealth(): Promise<{
  status: string;
  aiConfigured: boolean;
  groqConfigured?: boolean;
  geminiConfigured?: boolean;
  preferredProvider?: AIProviderId;
  imageGenEnabled?: boolean;
  activeImageProvider?: ConcreteImageProviderId | null;
  paidImageGenEnabled: boolean;
  models: string[];
  providers?: {
    groq: ProviderHealthSummary;
    gemini: ProviderHealthSummary;
  };
  modelHealth?: Array<{
    model: string;
    degradedUntil: number;
    consecutiveFailures: number;
    lastErrorCategory?: string;
  }>;
}> {
  return apiFetch('/api/health');
}

export async function fetchProviderStatus(
  refreshModels = false
): Promise<ProviderSettingsResponse> {
  await ensureWorkspaceSession();
  return apiFetch(`/api/providers/status${refreshModels ? '?refresh=1' : ''}`);
}

export async function fetchGroqModelsApi(refresh = false): Promise<{
  configured: boolean;
  models: ProviderModelInfo[];
  rateLimit?: ProviderRateLimitInfo;
}> {
  await ensureWorkspaceSession();
  return apiFetch(`/api/providers/models${refresh ? '?refresh=1' : ''}`);
}

export async function saveProviderConfigApi(params: {
  preferredProvider?: AIProviderId;
  groqEndpoint?: string;
  groqModel?: string;
  groqApiKey?: string;
  geminiModel?: GeminiModelId;
  geminiApiKey?: string;
}): Promise<ProviderSettingsResponse> {
  await ensureWorkspaceSession();
  return apiFetch('/api/providers/config', {
    method: 'PUT',
    body: JSON.stringify(params),
  });
}

export async function clearProviderKeyApi(
  provider: ConcreteProviderId
): Promise<ProviderSettingsResponse> {
  await ensureWorkspaceSession();
  return apiFetch(`/api/providers/key/${encodeURIComponent(provider)}`, {
    method: 'DELETE',
  });
}

export async function testProviderConnectionApi(params: {
  provider: ConcreteProviderId;
  apiKey?: string;
  endpoint?: string;
  model?: string;
}): Promise<{ result: ProviderTestResult; summary: ProviderSettingsResponse }> {
  await ensureWorkspaceSession();
  return apiFetch('/api/providers/test', {
    method: 'POST',
    body: JSON.stringify(params),
  });
}

export async function registerAccount(params: {
  name: string;
  email: string;
  password: string;
}): Promise<{ token: string; user: UserProfile; settings: UserSettings }> {
  return apiFetch('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify(params),
  });
}

export async function loginAccount(params: {
  email: string;
  password: string;
}): Promise<{ token: string; user: UserProfile; settings: UserSettings }> {
  return apiFetch('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify(params),
  });
}

export async function logoutAccount(): Promise<void> {
  try {
    await apiFetch('/api/auth/logout', { method: 'POST' });
  } finally {
    authToken = null;
  }
}

export async function updateProfileName(name: string): Promise<{ user: UserProfile }> {
  return apiFetch('/api/auth/profile', {
    method: 'PATCH',
    body: JSON.stringify({ name }),
  });
}

export async function saveSettingsApi(settings: UserSettings): Promise<{ settings: UserSettings }> {
  return apiFetch('/api/settings', {
    method: 'PUT',
    body: JSON.stringify(settings),
  });
}

export async function listMemoriesApi(): Promise<{ memories: UserMemoryItem[] }> {
  await ensureWorkspaceSession();
  return apiFetch('/api/memories');
}

export async function addMemoryApi(fact: string): Promise<{ memory: UserMemoryItem }> {
  await ensureWorkspaceSession();
  return apiFetch('/api/memories', {
    method: 'POST',
    body: JSON.stringify({ fact }),
  });
}

export async function deleteMemoryApi(id: string): Promise<void> {
  await ensureWorkspaceSession();
  await apiFetch(`/api/memories/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export async function clearMemoriesApi(): Promise<void> {
  await ensureWorkspaceSession();
  await apiFetch('/api/memories', { method: 'DELETE' });
}

export async function fetchImageProvidersStatus(): Promise<ImageProvidersStatusResponse> {
  await ensureWorkspaceSession();
  return apiFetch('/api/images/providers');
}

export async function saveImageProvidersConfigApi(params: {
  preferredImageProvider?: ImageProviderId;
  cloudflareAccountId?: string;
  cloudflareApiToken?: string;
  nvidiaApiKey?: string;
  pollinationsApiKey?: string;
}): Promise<ImageProvidersStatusResponse> {
  await ensureWorkspaceSession();
  return apiFetch('/api/images/providers/config', {
    method: 'PUT',
    body: JSON.stringify(params),
  });
}

export async function clearImageProviderKeyApi(
  provider: 'cloudflare' | 'nvidia' | 'pollinations'
): Promise<ImageProvidersStatusResponse> {
  await ensureWorkspaceSession();
  return apiFetch(`/api/images/providers/key/${encodeURIComponent(provider)}`, {
    method: 'DELETE',
  });
}

export async function testImageProviderApi(provider: ConcreteImageProviderId): Promise<{
  result: {
    ok: boolean;
    provider: ConcreteImageProviderId;
    model?: string;
    latencyMs: number;
    freeAccessNote: string;
    imagePreviewUrl?: string;
    error?: string;
  };
  status: ImageProvidersStatusResponse;
}> {
  await ensureWorkspaceSession();
  return apiFetch('/api/images/providers/test', {
    method: 'POST',
    body: JSON.stringify({ provider }),
  });
}

export async function generateStudioImageApi(params: {
  prompt: string;
  aspectRatio: ImageAspectRatio;
  style: ImageStylePreset;
  provider?: ImageProviderId;
}): Promise<{
  available: boolean;
  provider?: ConcreteImageProviderId;
  model?: string;
  images: GeneratedImageAsset[];
  caption?: string;
  notice?: string;
}> {
  await ensureWorkspaceSession();
  return apiFetch('/api/images/generate', {
    method: 'POST',
    body: JSON.stringify(params),
  });
}

export async function listConversationsApi(params?: {
  search?: string;
  savedOnly?: boolean;
}): Promise<{ conversations: Conversation[] }> {
  const qs = new URLSearchParams();
  if (params?.search) qs.set('search', params.search);
  if (params?.savedOnly) qs.set('saved', '1');
  const query = qs.toString();
  return apiFetch(`/api/conversations${query ? `?${query}` : ''}`);
}

export async function createConversationApi(params: {
  title?: string;
  mode: AIModeId;
  messages?: ChatMessage[];
}): Promise<{ conversation: Conversation; messages: ChatMessage[] }> {
  return apiFetch('/api/conversations', {
    method: 'POST',
    body: JSON.stringify(params),
  });
}

export async function getConversationApi(
  conversationId: string
): Promise<{ conversation: Conversation; messages: ChatMessage[] }> {
  return apiFetch(`/api/conversations/${encodeURIComponent(conversationId)}`);
}

export async function updateConversationApi(
  conversationId: string,
  updates: { title?: string; mode?: AIModeId; isSaved?: boolean }
): Promise<{ conversation: Conversation }> {
  return apiFetch(`/api/conversations/${encodeURIComponent(conversationId)}`, {
    method: 'PATCH',
    body: JSON.stringify(updates),
  });
}

export async function deleteConversationApi(conversationId: string): Promise<void> {
  await apiFetch(`/api/conversations/${encodeURIComponent(conversationId)}`, {
    method: 'DELETE',
  });
}

export async function clearAllConversationsApi(): Promise<void> {
  await apiFetch('/api/conversations', { method: 'DELETE' });
}

export async function deleteMessageApi(conversationId: string, messageId: string): Promise<void> {
  await apiFetch(
    `/api/conversations/${encodeURIComponent(conversationId)}/messages/${encodeURIComponent(messageId)}`,
    { method: 'DELETE' }
  );
}

export async function truncateMessagesApi(
  conversationId: string,
  fromCreatedAt: number
): Promise<void> {
  await apiFetch(`/api/conversations/${encodeURIComponent(conversationId)}/messages/truncate`, {
    method: 'POST',
    body: JSON.stringify({ fromCreatedAt }),
  });
}

export async function executePythonCodeApi(code: string): Promise<{ execution: CodeExecutionData }> {
  await ensureWorkspaceSession();
  return apiFetch('/api/code/execute', {
    method: 'POST',
    body: JSON.stringify({ code, language: 'python' }),
  });
}

export interface StreamChatParams {
  conversationId?: string;
  mode: AIModeId;
  language: UILanguage;
  provider?: AIProviderId;
  model: GeminiModelId;
  groqModel?: string;
  reasoningLevel: ReasoningLevel;
  webSearch?: boolean;
  imageAspectRatio?: ImageAspectRatio;
  imageStyle?: ImageStylePreset;
  isRegenerate?: boolean;
  isRetry?: boolean;
  userMessage?: {
    id: string;
    content: string;
    attachments?: MessageAttachment[];
    createdAt: number;
  };
  history: Array<{
    role: 'user' | 'assistant';
    content: string;
    attachments?: MessageAttachment[];
  }>;
  signal: AbortSignal;
  onMeta?: (meta: { routeUsed: TaskRouteKind; effectiveMode: AIModeId }) => void;
  onStatus?: (message: string) => void;
  onProvider?: (info: { provider: ConcreteProviderId; model: ModelId }) => void;
  onModel?: (model: ModelId) => void;
  onUsage?: (usage: TokenUsageStats) => void;
  onSources?: (sources: SearchSource[]) => void;
  onFiles?: (files: GeneratedFileArtifact[]) => void;
  onCharts?: (charts: ChartDataset[]) => void;
  onImages?: (images: GeneratedImageAsset[]) => void;
  onExecution?: (execution: CodeExecutionData) => void;
  onChunk: (chunk: string) => void;
  onDone: (payload: { assistantMessage: ChatMessage; conversation: Conversation | null }) => void;
}

export async function streamChatApi(params: StreamChatParams): Promise<void> {
  await ensureWorkspaceSession();
  const headers = buildAuthHeaders({
    'Content-Type': 'application/json',
  });

  const response = await fetch('/api/chat', {
    method: 'POST',
    headers,
    signal: params.signal,
    body: JSON.stringify({
      conversationId: params.conversationId,
      mode: params.mode,
      language: params.language,
      provider: params.provider,
      model: params.model,
      groqModel: params.groqModel,
      reasoningLevel: params.reasoningLevel,
      webSearch: params.webSearch,
      imageAspectRatio: params.imageAspectRatio,
      imageStyle: params.imageStyle,
      isRegenerate: params.isRegenerate,
      isRetry: params.isRetry,
      userMessage: params.userMessage,
      history: params.history,
    }),
  });

  if (!response.ok) {
    const contentType = response.headers.get('content-type') || '';
    const errJson = contentType.includes('application/json') ? await response.json() : null;
    const msg =
      errJson && typeof errJson.error === 'string'
        ? errJson.error
        : 'Something went wrong. Please try again.';
    const diag = errJson && typeof errJson.diagnostics === 'string' ? errJson.diagnostics : undefined;
    throw new ApiError(msg, diag);
  }

  if (!response.body) {
    throw new ApiError('Unable to read response stream.');
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;

    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n\n');
    buffer = lines.pop() ?? '';

    for (const block of lines) {
      const dataLines = block
        .split('\n')
        .filter((l) => l.startsWith('data:'))
        .map((l) => l.slice(5).trim());

      for (const rawJson of dataLines) {
        if (!rawJson) continue;
        let parsed: {
          type: string;
          text?: string;
          message?: string;
          provider?: ConcreteProviderId;
          model?: ModelId;
          usage?: TokenUsageStats;
          diagnostics?: string;
          routeUsed?: TaskRouteKind;
          effectiveMode?: AIModeId;
          sources?: SearchSource[];
          files?: GeneratedFileArtifact[];
          charts?: ChartDataset[];
          images?: GeneratedImageAsset[];
          execution?: CodeExecutionData;
          assistantMessage?: ChatMessage;
          conversation?: Conversation | null;
        };
        try {
          parsed = JSON.parse(rawJson);
        } catch {
          continue;
        }

        if (parsed.type === 'meta' && parsed.routeUsed && parsed.effectiveMode) {
          params.onMeta?.({ routeUsed: parsed.routeUsed, effectiveMode: parsed.effectiveMode });
        } else if (parsed.type === 'status' && typeof parsed.message === 'string') {
          params.onStatus?.(parsed.message);
        } else if (parsed.type === 'provider' && parsed.provider && parsed.model) {
          params.onProvider?.({ provider: parsed.provider, model: parsed.model });
        } else if (parsed.type === 'model' && parsed.model) {
          params.onModel?.(parsed.model);
        } else if (parsed.type === 'usage' && parsed.usage) {
          params.onUsage?.(parsed.usage);
        } else if (parsed.type === 'sources' && Array.isArray(parsed.sources)) {
          params.onSources?.(parsed.sources);
        } else if (parsed.type === 'files' && Array.isArray(parsed.files)) {
          params.onFiles?.(parsed.files);
        } else if (parsed.type === 'charts' && Array.isArray(parsed.charts)) {
          params.onCharts?.(parsed.charts);
        } else if (parsed.type === 'images' && Array.isArray(parsed.images)) {
          params.onImages?.(parsed.images);
        } else if (parsed.type === 'execution' && parsed.execution) {
          params.onExecution?.(parsed.execution);
        } else if (parsed.type === 'chunk' && typeof parsed.text === 'string') {
          params.onChunk(parsed.text);
        } else if (parsed.type === 'error') {
          throw new ApiError(
            parsed.message || 'Something went wrong. Please try again.',
            parsed.diagnostics
          );
        } else if (parsed.type === 'done' && parsed.assistantMessage) {
          params.onDone({
            assistantMessage: parsed.assistantMessage,
            conversation: parsed.conversation ?? null,
          });
        }
      }
    }
  }
}
