export type AIModeId =
  | 'general'
  | 'study'
  | 'coding'
  | 'writing'
  | 'translator'
  | 'math'
  | 'creative'
  | 'business'
  | 'data'
  | 'document'
  | 'image'
  | 'vision'
  | 'search'
  | 'pdf'
  | 'docx'
  | 'xlsx'
  | 'pptx';

export type TaskRouteKind =
  | 'general'
  | 'image_generation'
  | 'web_search'
  | 'code_execution'
  | 'coding'
  | 'math'
  | 'document_analysis'
  | 'image_analysis'
  | 'translation'
  | 'writing'
  | 'creative'
  | 'study'
  | 'data_analysis'
  | 'pdf_generation'
  | 'docx_generation'
  | 'xlsx_generation'
  | 'pptx_generation';

export type AIProviderId = 'auto' | 'groq' | 'gemini';

export type ConcreteProviderId = 'groq' | 'gemini';

export type ImageProviderId = 'auto' | 'cloudflare' | 'nvidia' | 'pollinations' | 'gemini_paid';

export type ConcreteImageProviderId = 'cloudflare' | 'nvidia' | 'pollinations' | 'gemini_paid';

export type GeminiModelId = 'gemini-4-hydrogen' | 'gemini-3.1-flash-lite';

export type ModelId = GeminiModelId | string;

export type ImageAspectRatio = '1:1' | '16:9' | '9:16' | '4:3' | '3:4';

export type ImageStylePreset =
  | 'auto'
  | 'photorealistic'
  | '3d'
  | 'anime'
  | 'digital_art'
  | 'logo'
  | 'product'
  | 'landscape'
  | 'portrait';

export type ReasoningLevel = 'low' | 'medium' | 'high';

export type UILanguage = 'auto' | 'en' | 'ru' | 'tg';

export type ThemeMode = 'dark' | 'light';

export type GeneratedFileFormat = 'pdf' | 'docx' | 'xlsx' | 'pptx';

export interface AIModeDefinition {
  id: AIModeId;
  name: string;
  shortDesc: string;
  starterPrompt: string;
  featuredInTools?: boolean;
}

export interface MessageAttachment {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  kind: 'image' | 'pdf' | 'document' | 'spreadsheet' | 'text';
  dataBase64?: string;
  previewUrl?: string;
  extractedSummary?: string;
}

export interface SearchSource {
  title: string;
  uri: string;
}

export interface GeneratedImageAsset {
  id: string;
  mimeType: string;
  dataUrl: string;
  prompt: string;
  aspectRatio: ImageAspectRatio;
  style?: ImageStylePreset;
  provider?: ConcreteImageProviderId;
  model?: string;
  createdAt?: number;
}

export interface ImageProviderSummary {
  id: ConcreteImageProviderId;
  name: string;
  freeTierNote: string;
  creditCardRequired: boolean;
  configured: boolean;
  keySource: 'env' | 'saved' | 'public_free' | 'none';
  keyMask: string | null;
  accountMask?: string | null;
  model: string;
  setupUrl: string;
}

export interface ImageProvidersStatusResponse {
  imageGenEnabled: boolean;
  preferredImageProvider: ImageProviderId;
  activeProvider: ConcreteImageProviderId | null;
  providers: ImageProviderSummary[];
  setupGuide: string;
}

export interface GeneratedFileArtifact {
  id: string;
  fileName: string;
  format: GeneratedFileFormat;
  mimeType: string;
  sizeBytes: number;
  title: string;
  summary?: string;
  previewOutline?: string[];
  downloadUrl: string;
  createdAt: number;
}

export interface DataAnalysisColumnStat {
  name: string;
  type: 'numeric' | 'categorical' | 'date';
  nonNullCount: number;
  missingCount: number;
  min?: number;
  max?: number;
  mean?: number;
  median?: number;
  uniqueCount?: number;
  topValues?: Array<{ value: string; count: number }>;
}

export interface ChartDataset {
  id: string;
  title: string;
  subtitle?: string;
  chartType: 'bar' | 'line' | 'pie';
  xKey: string;
  series: Array<{ key: string; label: string; color?: string }>;
  data: Array<Record<string, string | number>>;
  rowCount?: number;
  columnStats?: DataAnalysisColumnStat[];
}

export interface CodeExecutionData {
  language: string;
  code: string;
  output: string;
  outcome: 'OUTCOME_OK' | 'OUTCOME_FAILED' | 'OUTCOME_DEADLINE_EXCEEDED' | string;
  durationMs?: number;
}

export interface TokenUsageStats {
  promptTokens?: number;
  completionTokens?: number;
  totalTokens?: number;
}

export interface UserMemoryItem {
  id: string;
  fact: string;
  createdAt: number;
}

export interface ChatMessage {
  id: string;
  conversationId: string;
  role: 'user' | 'assistant';
  content: string;
  attachments?: MessageAttachment[];
  sources?: SearchSource[];
  generatedImages?: GeneratedImageAsset[];
  generatedFiles?: GeneratedFileArtifact[];
  chartData?: ChartDataset[];
  execution?: CodeExecutionData;
  routeUsed?: TaskRouteKind;
  diagnostics?: string;
  provider?: ConcreteProviderId;
  model?: ModelId;
  usage?: TokenUsageStats;
  createdAt: number;
  isError?: boolean;
  statusText?: string;
}

export interface ProviderModelInfo {
  id: string;
  ownedBy?: string;
  contextWindow?: number;
  supportsVision?: boolean;
  active: boolean;
}

export interface ProviderRateLimitInfo {
  requestsLimit?: number;
  requestsRemaining?: number;
  requestsReset?: string;
  tokensLimit?: number;
  tokensRemaining?: number;
  tokensReset?: string;
  updatedAt?: number;
}

export interface ProviderHealthSummary {
  provider: ConcreteProviderId;
  configured: boolean;
  keySource: 'env' | 'saved' | 'none';
  keyMask: string | null;
  endpoint: string;
  selectedModel: string;
  status: 'connected' | 'ready' | 'degraded' | 'quota_exhausted' | 'unconfigured' | 'auth_error';
  degradedUntil: number;
  lastError?: string;
  sessionRequests: number;
  sessionTokens: number;
  rateLimit?: ProviderRateLimitInfo;
}

export interface ProviderSettingsResponse {
  preferredProvider: AIProviderId;
  groqEndpoint: string;
  groqModel: string;
  geminiModel: GeminiModelId;
  providers: {
    groq: ProviderHealthSummary;
    gemini: ProviderHealthSummary;
  };
  discoveredGroqModels: ProviderModelInfo[];
}

export interface ProviderTestResult {
  ok: boolean;
  provider: ConcreteProviderId;
  modelUsed?: string;
  latencyMs: number;
  responsePreview?: string;
  usage?: TokenUsageStats;
  rateLimit?: ProviderRateLimitInfo;
  freeAccessNote: string;
  error?: string;
  missingSetupInstructions?: string;
}

export interface Conversation {
  id: string;
  title: string;
  mode: AIModeId;
  isSaved: boolean;
  createdAt: number;
  updatedAt: number;
  messageCount?: number;
}

export interface UserProfile {
  id: string;
  name: string;
  email: string;
  createdAt: number;
}

export interface UserSettings {
  language: UILanguage;
  theme: ThemeMode;
  provider: AIProviderId;
  model: GeminiModelId;
  groqModel: string;
  reasoningLevel: ReasoningLevel;
  voiceRate: number;
  voiceName?: string;
  autoSpeak: boolean;
  voiceConversationMode: boolean;
  sendOnEnter: boolean;
  showTimestamps: boolean;
}

export const DEFAULT_USER_SETTINGS: UserSettings = {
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
