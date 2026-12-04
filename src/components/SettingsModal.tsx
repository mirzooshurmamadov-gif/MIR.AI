import React, { useEffect, useState } from 'react';
import {
  Activity,
  Brain,
  CheckCircle2,
  Cpu,
  KeyRound,
  Loader2,
  Monitor,
  Moon,
  Plus,
  RefreshCw,
  Sun,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import { MODEL_OPTIONS } from '../constants/modes';
import {
  addMemoryApi,
  clearMemoriesApi,
  clearProviderKeyApi,
  deleteMemoryApi,
  fetchProviderStatus,
  listMemoriesApi,
  saveProviderConfigApi,
  testProviderConnectionApi,
} from '../services/api';
import { listAvailableVoices } from '../services/voiceService';
import type {
  AIProviderId,
  ConcreteProviderId,
  GeminiModelId,
  ProviderSettingsResponse,
  ProviderTestResult,
  ReasoningLevel,
  UILanguage,
  UserMemoryItem,
  UserSettings,
} from '../types/mirai';
import { MiraiLogo } from './MiraiLogo';

interface SettingsModalProps {
  isOpen: boolean;
  settings: UserSettings;
  imageGenEnabled: boolean;
  providerStatus: ProviderSettingsResponse | null;
  onProviderStatusChange: (next: ProviderSettingsResponse) => void;
  onClose: () => void;
  onUpdateSettings: (next: UserSettings) => void;
  onClearAllConversations: () => void;
}

function formatStatusLabel(status: string): { label: string; colorClass: string } {
  switch (status) {
    case 'connected':
      return {
        label: 'Connected',
        colorClass: 'bg-emerald-500/12 text-emerald-600 dark:text-emerald-400 border-emerald-500/25',
      };
    case 'ready':
      return {
        label: 'Configured',
        colorClass: 'bg-indigo-500/12 text-indigo-600 dark:text-indigo-400 border-indigo-500/25',
      };
    case 'quota_exhausted':
      return {
        label: 'Quota Limit Reached',
        colorClass: 'bg-amber-500/12 text-amber-600 dark:text-amber-400 border-amber-500/25',
      };
    case 'auth_error':
      return {
        label: 'Invalid API Key',
        colorClass: 'bg-red-500/12 text-red-600 dark:text-red-400 border-red-500/25',
      };
    case 'degraded':
      return {
        label: 'Temporarily Busy',
        colorClass: 'bg-amber-500/12 text-amber-600 dark:text-amber-400 border-amber-500/25',
      };
    default:
      return {
        label: 'Not Configured',
        colorClass: 'bg-slate-500/10 text-slate-600 dark:text-slate-400 border-slate-500/20',
      };
  }
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  isOpen,
  settings,
  imageGenEnabled,
  providerStatus,
  onProviderStatusChange,
  onClose,
  onUpdateSettings,
  onClearAllConversations,
}) => {
  const [confirmClear, setConfirmClear] = useState(false);

  const [preferredProvider, setPreferredProvider] = useState<AIProviderId>(
    providerStatus?.preferredProvider ?? settings.provider ?? 'auto'
  );
  const [groqEndpoint, setGroqEndpoint] = useState(
    providerStatus?.groqEndpoint || 'https://api.groq.com/openai/v1'
  );
  const [groqModel, setGroqModel] = useState(
    providerStatus?.groqModel || settings.groqModel || ''
  );
  const [groqKeyInput, setGroqKeyInput] = useState('');
  const [geminiKeyInput, setGeminiKeyInput] = useState('');
  const [geminiModel, setGeminiModel] = useState<GeminiModelId>(
    providerStatus?.geminiModel || settings.model
  );

  const [savingProvider, setSavingProvider] = useState(false);
  const [refreshingModels, setRefreshingModels] = useState(false);
  const [testingProvider, setTestingProvider] = useState<ConcreteProviderId | null>(null);
  const [providerFeedback, setProviderFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);
  const [testResult, setTestResult] = useState<ProviderTestResult | null>(null);
  const [availableVoices, setAvailableVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [memories, setMemories] = useState<UserMemoryItem[]>([]);
  const [memoryInput, setMemoryInput] = useState('');
  const [savingMemory, setSavingMemory] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setProviderFeedback(null);
    fetchProviderStatus(false)
      .then((summary) => {
        onProviderStatusChange(summary);
        setPreferredProvider(summary.preferredProvider);
        setGroqEndpoint(summary.groqEndpoint);
        setGroqModel(summary.groqModel);
        setGeminiModel(summary.geminiModel);
      })
      .catch(() => {
        // Non-fatal
      });

    listMemoriesApi()
      .then((res) => setMemories(res.memories))
      .catch(() => {
        // Non-fatal
      });

    const loadVoices = () => setAvailableVoices(listAvailableVoices());
    loadVoices();
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.addEventListener?.('voiceschanged', loadVoices);
      return () => {
        window.speechSynthesis.removeEventListener?.('voiceschanged', loadVoices);
      };
    }
  }, [isOpen]);

  const handleAddMemory = async () => {
    const fact = memoryInput.trim();
    if (!fact || savingMemory) return;
    setSavingMemory(true);
    try {
      const res = await addMemoryApi(fact);
      setMemories((prev) => [res.memory, ...prev]);
      setMemoryInput('');
    } catch {
      // Ignore transient error
    } finally {
      setSavingMemory(false);
    }
  };

  const handleDeleteMemory = async (id: string) => {
    try {
      await deleteMemoryApi(id);
      setMemories((prev) => prev.filter((m) => m.id !== id));
    } catch {
      // Ignore
    }
  };

  const handleClearMemories = async () => {
    try {
      await clearMemoriesApi();
      setMemories([]);
    } catch {
      // Ignore
    }
  };

  if (!isOpen) return null;

  const update = <K extends keyof UserSettings>(key: K, value: UserSettings[K]) => {
    onUpdateSettings({
      ...settings,
      [key]: value,
    });
  };

  const handleSaveProviderSettings = async (): Promise<ProviderSettingsResponse | null> => {
    setSavingProvider(true);
    setProviderFeedback(null);
    try {
      const saved = await saveProviderConfigApi({
        preferredProvider,
        groqEndpoint,
        groqModel,
        groqApiKey: groqKeyInput.trim() || undefined,
        geminiModel,
        geminiApiKey: geminiKeyInput.trim() || undefined,
      });
      onProviderStatusChange(saved);
      setGroqKeyInput('');
      setGeminiKeyInput('');
      setGroqModel(saved.groqModel);
      onUpdateSettings({
        ...settings,
        provider: saved.preferredProvider,
        groqModel: saved.groqModel,
        model: saved.geminiModel,
      });
      setProviderFeedback({
        type: 'success',
        message: 'AI Provider settings saved securely on the server.',
      });
      return saved;
    } catch (err) {
      setProviderFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Unable to save provider settings.',
      });
      return null;
    } finally {
      setSavingProvider(false);
    }
  };

  const handleRefreshGroqModels = async () => {
    setRefreshingModels(true);
    setProviderFeedback(null);
    try {
      const saved = await saveProviderConfigApi({
        preferredProvider,
        groqEndpoint,
        groqApiKey: groqKeyInput.trim() || undefined,
      });
      if (groqKeyInput.trim()) setGroqKeyInput('');
      const refreshed = await fetchProviderStatus(true);
      onProviderStatusChange(refreshed);
      if (refreshed.groqModel && !groqModel) {
        setGroqModel(refreshed.groqModel);
      }
      if (refreshed.discoveredGroqModels.length > 0) {
        setProviderFeedback({
          type: 'success',
          message: `Retrieved ${refreshed.discoveredGroqModels.length} active models from Groq.`,
        });
      } else if (saved.providers.groq.configured) {
        setProviderFeedback({
          type: 'error',
          message:
            saved.providers.groq.lastError ||
            'Could not retrieve models from Groq. Verify your API key and endpoint.',
        });
      } else {
        setProviderFeedback({
          type: 'error',
          message: 'Enter a Groq API key first to load available models.',
        });
      }
    } catch (err) {
      setProviderFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Unable to load Groq models.',
      });
    } finally {
      setRefreshingModels(false);
    }
  };

  const handleTestConnection = async (target: ConcreteProviderId) => {
    setTestingProvider(target);
    setTestResult(null);
    setProviderFeedback(null);
    try {
      // Save any pending key/endpoint/model edits first so test matches current configuration
      const saved = await handleSaveProviderSettings();
      const { result, summary } = await testProviderConnectionApi({
        provider: target,
        endpoint: target === 'groq' ? groqEndpoint : undefined,
        model: target === 'groq' ? saved?.groqModel || groqModel : geminiModel,
      });
      onProviderStatusChange(summary);
      setTestResult(result);
    } catch (err) {
      setTestResult({
        ok: false,
        provider: target,
        latencyMs: 0,
        freeAccessNote: 'Test request failed.',
        error: err instanceof Error ? err.message : 'Unable to test connection.',
      });
    } finally {
      setTestingProvider(null);
    }
  };

  const handleClearKey = async (target: ConcreteProviderId) => {
    setProviderFeedback(null);
    try {
      const next = await clearProviderKeyApi(target);
      onProviderStatusChange(next);
      setProviderFeedback({
        type: 'success',
        message: `Cleared saved ${target === 'groq' ? 'Groq' : 'Gemini'} API key.`,
      });
    } catch (err) {
      setProviderFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Unable to clear API key.',
      });
    }
  };

  const groqSummary = providerStatus?.providers.groq;
  const geminiSummary = providerStatus?.providers.gemini;
  const groqBadge = formatStatusLabel(groqSummary?.status ?? 'unconfigured');
  const geminiBadge = formatStatusLabel(geminiSummary?.status ?? 'unconfigured');
  const discoveredModels = providerStatus?.discoveredGroqModels ?? [];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/65 backdrop-blur-xs">
      <div
        className="w-full max-w-2xl max-h-[90vh] flex flex-col rounded-2xl border border-slate-200 dark:border-white/12 bg-white dark:bg-[#0B1120] text-slate-900 dark:text-slate-100 shadow-2xl overflow-hidden"
        role="dialog"
        aria-modal="true"
        aria-labelledby="settings-title"
      >
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-white/10">
          <h2 id="settings-title" className="font-display text-lg font-semibold">
            Settings
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-white/10"
            aria-label="Close settings"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 overflow-y-auto space-y-7">
          {/* AI Provider Settings */}
          <section className="space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Cpu className="w-4 h-4 text-indigo-500" />
                <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                  AI Provider Settings
                </h3>
              </div>
              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                Server-side encrypted storage
              </span>
            </div>

            {/* Provider Mode Selection */}
            <div>
              <label
                htmlFor="provider-routing-mode"
                className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5"
              >
                Active Provider Routing
              </label>
              <select
                id="provider-routing-mode"
                value={preferredProvider}
                onChange={(e) => setPreferredProvider(e.target.value as AIProviderId)}
                className="w-full px-3 py-2.5 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-[#111827] text-xs font-medium text-slate-900 dark:text-slate-100 focus:outline-none focus:border-indigo-500"
              >
                <option value="auto">Auto — Groq Primary (Free) → Gemini Backup Fallback</option>
                <option value="groq">Groq API Primary (with Gemini Fallback if configured)</option>
                <option value="gemini">Google Gemini API (with Groq Fallback if configured)</option>
              </select>
            </div>

            {/* Provider Status Overview Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="p-3.5 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-white/[0.02] space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold">Provider 1: Groq API</span>
                  <span
                    className={`px-2 py-0.5 rounded-md border text-[11px] font-medium ${groqBadge.colorClass}`}
                  >
                    {groqBadge.label}
                  </span>
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  Key:{' '}
                  {groqSummary?.configured ? (
                    <span className="font-mono text-slate-700 dark:text-slate-200">
                      {groqSummary.keyMask} ({groqSummary.keySource})
                    </span>
                  ) : (
                    'Not configured'
                  )}
                </div>
                {groqSummary?.rateLimit && (
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                    Quota: {groqSummary.rateLimit.requestsRemaining ?? '?'} /{' '}
                    {groqSummary.rateLimit.requestsLimit ?? '?'} req ·{' '}
                    {groqSummary.rateLimit.tokensRemaining ?? '?'} /{' '}
                    {groqSummary.rateLimit.tokensLimit ?? '?'} tok
                  </div>
                )}
                {groqSummary && groqSummary.sessionRequests > 0 && (
                  <div className="text-[11px] text-indigo-500 tabular-nums">
                    Session: {groqSummary.sessionRequests} req · {groqSummary.sessionTokens} tokens
                  </div>
                )}
              </div>

              <div className="p-3.5 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-white/[0.02] space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold">Provider 2: Google Gemini</span>
                  <span
                    className={`px-2 py-0.5 rounded-md border text-[11px] font-medium ${geminiBadge.colorClass}`}
                  >
                    {geminiBadge.label}
                  </span>
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  Key:{' '}
                  {geminiSummary?.configured ? (
                    <span className="font-mono text-slate-700 dark:text-slate-200">
                      {geminiSummary.keyMask} ({geminiSummary.keySource})
                    </span>
                  ) : (
                    'Not configured'
                  )}
                </div>
                {geminiSummary && geminiSummary.sessionRequests > 0 && (
                  <div className="text-[11px] text-indigo-500 tabular-nums">
                    Session: {geminiSummary.sessionRequests} req · {geminiSummary.sessionTokens}{' '}
                    tokens
                  </div>
                )}
              </div>
            </div>

            {/* Groq Configuration Inputs */}
            <div className="p-4 rounded-xl border border-slate-200 dark:border-white/10 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold flex items-center gap-1.5">
                  <KeyRound className="w-3.5 h-3.5 text-indigo-500" />
                  <span>Groq Configuration (Primary Free Text AI)</span>
                </span>
                {groqSummary?.keySource === 'saved' && (
                  <button
                    type="button"
                    onClick={() => void handleClearKey('groq')}
                    className="text-[11px] text-red-500 hover:underline"
                  >
                    Clear saved key
                  </button>
                )}
              </div>

              {!groqSummary?.configured && (
                <div className="p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/25 text-[11px] text-amber-700 dark:text-amber-300 leading-relaxed">
                  No Groq API key is active yet. Obtain a free API key from{' '}
                  <a
                    href="https://console.groq.com/keys"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="underline font-semibold"
                  >
                    console.groq.com/keys
                  </a>{' '}
                  (no credit card required for free developer tier), paste it below, and click{' '}
                  <strong>Save &amp; Test Groq</strong>.
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="groq-api-key"
                    className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1"
                  >
                    Groq API Key {groqSummary?.keyMask ? `(Saved: ${groqSummary.keyMask})` : ''}
                  </label>
                  <input
                    id="groq-api-key"
                    type="password"
                    autoComplete="off"
                    value={groqKeyInput}
                    onChange={(e) => setGroqKeyInput(e.target.value)}
                    placeholder={
                      groqSummary?.configured
                        ? 'Enter new key to replace saved key'
                        : 'Paste gsk_... key'
                    }
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-[#111827] text-xs font-mono focus:outline-none focus:border-indigo-500"
                  />
                </div>

                <div>
                  <label
                    htmlFor="groq-endpoint"
                    className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1"
                  >
                    Groq API Endpoint
                  </label>
                  <input
                    id="groq-endpoint"
                    type="url"
                    value={groqEndpoint}
                    onChange={(e) => setGroqEndpoint(e.target.value)}
                    placeholder="https://api.groq.com/openai/v1"
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-[#111827] text-xs font-mono focus:outline-none focus:border-indigo-500"
                  />
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label
                    htmlFor="groq-model-select"
                    className="block text-[11px] font-medium text-slate-600 dark:text-slate-400"
                  >
                    Available Groq Model (from /openai/v1/models)
                  </label>
                  <button
                    type="button"
                    onClick={() => void handleRefreshGroqModels()}
                    disabled={refreshingModels}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-indigo-500 hover:text-indigo-400 disabled:opacity-50"
                  >
                    <RefreshCw
                      className={`w-3 h-3 ${refreshingModels ? 'animate-spin' : ''}`}
                    />
                    <span>Refresh Models</span>
                  </button>
                </div>
                <select
                  id="groq-model-select"
                  value={groqModel}
                  onChange={(e) => setGroqModel(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-[#111827] text-xs font-medium focus:outline-none focus:border-indigo-500"
                >
                  {discoveredModels.length === 0 ? (
                    <option value="">Auto-discover active model on connect</option>
                  ) : (
                    discoveredModels.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.id}
                        {m.contextWindow ? ` (${Math.round(m.contextWindow / 1000)}k ctx)` : ''}
                        {m.supportsVision ? ' · Vision' : ''}
                      </option>
                    ))
                  )}
                </select>
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => void handleSaveProviderSettings()}
                  disabled={savingProvider}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold disabled:opacity-50"
                >
                  {savingProvider && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>Save Provider Settings</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleTestConnection('groq')}
                  disabled={testingProvider !== null}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 dark:border-white/15 hover:bg-slate-100 dark:hover:bg-white/10 text-xs font-semibold disabled:opacity-50"
                >
                  {testingProvider === 'groq' ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Activity className="w-3.5 h-3.5 text-emerald-500" />
                  )}
                  <span>Save &amp; Test Groq</span>
                </button>
              </div>
            </div>

            {/* Gemini Configuration (Secondary Provider) */}
            <div className="p-4 rounded-xl border border-slate-200 dark:border-white/10 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold">
                  Gemini Configuration (Secondary Backup &amp; Multimodal)
                </span>
                {geminiSummary?.keySource === 'saved' && (
                  <button
                    type="button"
                    onClick={() => void handleClearKey('gemini')}
                    className="text-[11px] text-red-500 hover:underline"
                  >
                    Clear saved key
                  </button>
                )}
              </div>

              <div>
                <label
                  htmlFor="gemini-api-key"
                  className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1"
                >
                  Gemini API Key{' '}
                  {geminiSummary?.keyMask ? `(Saved: ${geminiSummary.keyMask})` : '(Optional)'}
                </label>
                <input
                  id="gemini-api-key"
                  type="password"
                  autoComplete="off"
                  value={geminiKeyInput}
                  onChange={(e) => setGeminiKeyInput(e.target.value)}
                  placeholder={
                    geminiSummary?.configured
                      ? 'Enter new Gemini key to override'
                      : 'Optional Gemini API key (AIza...)'
                  }
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-[#111827] text-xs font-mono focus:outline-none focus:border-indigo-500"
                />
              </div>

              <div className="space-y-2">
                {MODEL_OPTIONS.map((opt) => {
                  const selected = geminiModel === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => {
                        setGeminiModel(opt.id);
                        update('model', opt.id);
                      }}
                      className={`w-full text-left p-3 rounded-xl border transition-colors ${
                        selected
                          ? 'border-indigo-500 bg-indigo-500/8'
                          : 'border-slate-200 dark:border-white/10 hover:border-slate-300 dark:hover:border-white/20'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold">{opt.label}</span>
                        {selected && (
                          <span className="text-[11px] font-medium text-indigo-500">Selected</span>
                        )}
                      </div>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                        {opt.subtitle}
                      </p>
                    </button>
                  );
                })}
              </div>

              {geminiModel === 'gemini-4-hydrogen' && (
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                    Gemini Reasoning Depth
                  </label>
                  <div className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-slate-100 dark:bg-white/[0.04] border border-slate-200 dark:border-white/10">
                    {(['low', 'medium', 'high'] as ReasoningLevel[]).map((level) => (
                      <button
                        key={level}
                        type="button"
                        onClick={() => update('reasoningLevel', level)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-medium capitalize transition-colors ${
                          settings.reasoningLevel === level
                            ? 'bg-indigo-600 text-white'
                            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                        }`}
                      >
                        {level}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div>
                <button
                  type="button"
                  onClick={() => void handleTestConnection('gemini')}
                  disabled={testingProvider !== null}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-white/15 hover:bg-slate-100 dark:hover:bg-white/10 text-xs font-medium disabled:opacity-50"
                >
                  {testingProvider === 'gemini' ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Activity className="w-3.5 h-3.5 text-indigo-500" />
                  )}
                  <span>Test Gemini Connection</span>
                </button>
              </div>
            </div>

            {providerFeedback && (
              <div
                className={`p-3 rounded-xl border text-xs ${
                  providerFeedback.type === 'success'
                    ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                    : 'border-red-500/30 bg-red-500/10 text-red-700 dark:text-red-300'
                }`}
              >
                {providerFeedback.message}
              </div>
            )}

            {testResult && (
              <div
                className={`p-3.5 rounded-xl border text-xs space-y-1.5 ${
                  testResult.ok
                    ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-800 dark:text-emerald-200'
                    : 'border-red-500/30 bg-red-500/10 text-red-800 dark:text-red-200'
                }`}
              >
                <div className="flex items-center justify-between gap-2 font-semibold">
                  <span className="inline-flex items-center gap-1.5">
                    {testResult.ok ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-500" />
                    ) : (
                      <XCircle className="w-4 h-4 text-red-500" />
                    )}
                    <span>
                      {testResult.provider.toUpperCase()} Test{' '}
                      {testResult.ok ? 'Succeeded' : 'Failed'}
                    </span>
                  </span>
                  {testResult.latencyMs > 0 && (
                    <span className="font-mono text-[11px] tabular-nums">
                      {testResult.latencyMs}ms
                    </span>
                  )}
                </div>
                {testResult.modelUsed && (
                  <div>
                    Model Selected: <code className="font-mono">{testResult.modelUsed}</code>
                  </div>
                )}
                <div>{testResult.freeAccessNote}</div>
                {testResult.usage?.totalTokens && (
                  <div className="tabular-nums">
                    Token Usage: {testResult.usage.totalTokens} tokens (
                    {testResult.usage.promptTokens ?? 0} prompt +{' '}
                    {testResult.usage.completionTokens ?? 0} completion)
                  </div>
                )}
                {testResult.responsePreview && (
                  <div className="p-2.5 rounded-lg bg-black/10 dark:bg-black/30 text-[11px] leading-relaxed max-h-28 overflow-y-auto">
                    {testResult.responsePreview}
                  </div>
                )}
                {testResult.error && <div className="font-medium">{testResult.error}</div>}
                {testResult.missingSetupInstructions && (
                  <div className="text-[11px] opacity-90">
                    {testResult.missingSetupInstructions}
                  </div>
                )}
              </div>
            )}

            <div className="p-3.5 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-white/[0.02] text-xs text-slate-600 dark:text-slate-300 space-y-1">
              <div className="font-semibold">Free-First Image Generation Service (Separate from Groq)</div>
              <p>
                Groq handles text and reasoning AI. Image generation uses a free-first architecture
                powered by <strong>Pollinations.ai</strong> (works immediately without an API key or
                credit card), with optional <strong>Cloudflare Workers AI</strong> or{' '}
                <strong>NVIDIA NIM</strong> only if explicitly selected. Paid Gemini image
                generation is disabled (<code className="font-mono">ENABLE_PAID_IMAGE_GENERATION=false</code>).
                Status: <strong>{imageGenEnabled ? 'Enabled and ready' : 'Optional provider missing credentials'}</strong>.
              </p>
            </div>
          </section>

          <hr className="border-slate-200 dark:border-white/10" />

          {/* Theme & Language */}
          <section className="space-y-4">
            <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
              Appearance & Language
            </h3>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-2">
                  Theme
                </label>
                <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-slate-100 dark:bg-white/[0.04] border border-slate-200 dark:border-white/10">
                  <button
                    type="button"
                    onClick={() => update('theme', 'dark')}
                    className={`flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium transition-colors ${
                      settings.theme === 'dark'
                        ? 'bg-slate-900 text-white shadow-sm'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    <Moon className="w-3.5 h-3.5" />
                    <span>Dark Mode</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => update('theme', 'light')}
                    className={`flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium transition-colors ${
                      settings.theme === 'light'
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    <Sun className="w-3.5 h-3.5" />
                    <span>Light Mode</span>
                  </button>
                </div>
              </div>

              <div>
                <label
                  htmlFor="settings-language"
                  className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-2"
                >
                  Interface & Preferred Language
                </label>
                <select
                  id="settings-language"
                  value={settings.language}
                  onChange={(e) => update('language', e.target.value as UILanguage)}
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-[#111827] text-xs font-medium text-slate-900 dark:text-slate-100 focus:outline-none focus:border-indigo-500"
                >
                  <option value="auto">Auto-detect (English UI)</option>
                  <option value="en">English</option>
                  <option value="ru">Русский (Russian)</option>
                  <option value="tg">Тоҷикӣ (Tajik)</option>
                </select>
              </div>
            </div>
          </section>

          <hr className="border-slate-200 dark:border-white/10" />

          {/* Chat & Voice Preferences */}
          <section className="space-y-4">
            <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
              Chat & Voice Preferences
            </h3>

            <div className="space-y-3">
              <label className="flex items-center justify-between gap-4 cursor-pointer">
                <div>
                  <div className="text-xs font-medium">Send message with Enter</div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    Use Shift + Enter to insert a new line.
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={settings.sendOnEnter}
                  onChange={(e) => update('sendOnEnter', e.target.checked)}
                  className="w-4 h-4 accent-indigo-600 rounded"
                />
              </label>

              <label className="flex items-center justify-between gap-4 cursor-pointer">
                <div>
                  <div className="text-xs font-medium">Show message timestamps</div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    Display time metadata beside messages.
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={settings.showTimestamps}
                  onChange={(e) => update('showTimestamps', e.target.checked)}
                  className="w-4 h-4 accent-indigo-600 rounded"
                />
              </label>

              <label className="flex items-center justify-between gap-4 cursor-pointer">
                <div>
                  <div className="text-xs font-medium">Voice Conversation Mode</div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    Send dictated speech automatically and read MIR.AI responses aloud.
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={settings.voiceConversationMode}
                  onChange={(e) =>
                    onUpdateSettings({
                      ...settings,
                      voiceConversationMode: e.target.checked,
                      autoSpeak: e.target.checked ? true : settings.autoSpeak,
                    })
                  }
                  className="w-4 h-4 accent-indigo-600 rounded"
                />
              </label>

              <label className="flex items-center justify-between gap-4 cursor-pointer">
                <div>
                  <div className="text-xs font-medium">Auto-speak responses</div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    Automatically read completed MIR.AI answers aloud.
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={settings.autoSpeak}
                  onChange={(e) => update('autoSpeak', e.target.checked)}
                  className="w-4 h-4 accent-indigo-600 rounded"
                />
              </label>

              <div>
                <div className="flex items-center justify-between text-xs font-medium mb-1.5">
                  <span>Voice playback speed</span>
                  <span className="font-mono tabular-nums text-indigo-500">
                    {settings.voiceRate.toFixed(1)}x
                  </span>
                </div>
                <input
                  type="range"
                  min={0.7}
                  max={1.5}
                  step={0.1}
                  value={settings.voiceRate}
                  onChange={(e) => update('voiceRate', Number(e.target.value))}
                  className="w-full accent-indigo-600"
                />
              </div>

              <div>
                <label
                  htmlFor="tts-voice-select"
                  className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5"
                >
                  Spoken Output Voice
                </label>
                <select
                  id="tts-voice-select"
                  value={settings.voiceName || ''}
                  onChange={(e) => update('voiceName', e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-[#111827] text-xs font-medium text-slate-900 dark:text-slate-100 focus:outline-none focus:border-indigo-500"
                >
                  <option value="">System Default Voice</option>
                  {availableVoices.map((voice) => (
                    <option key={`${voice.name}-${voice.lang}`} value={voice.name}>
                      {voice.name} ({voice.lang})
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </section>

          <hr className="border-slate-200 dark:border-white/10" />

          {/* Personal Memory Manager */}
          <section className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Brain className="w-4 h-4 text-indigo-500" />
                <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                  Personal Memory
                </h3>
              </div>
              {memories.length > 0 && (
                <button
                  type="button"
                  onClick={() => void handleClearMemories()}
                  className="text-[11px] text-red-500 hover:underline"
                >
                  Clear All
                </button>
              )}
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              Save personal preferences or facts (e.g., preferred language, role, or style) so MIR.AI remembers them across chats.
            </p>
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={memoryInput}
                onChange={(e) => setMemoryInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    void handleAddMemory();
                  }
                }}
                placeholder="Add a memory (e.g., Always explain code with C++ examples)"
                className="flex-1 px-3 py-2 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-[#111827] text-xs focus:outline-none focus:border-indigo-500"
              />
              <button
                type="button"
                onClick={() => void handleAddMemory()}
                disabled={savingMemory || !memoryInput.trim()}
                className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-45 text-white text-xs font-semibold shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Save</span>
              </button>
            </div>
            {memories.length > 0 && (
              <ul className="space-y-1.5 max-h-36 overflow-y-auto">
                {memories.map((mem) => (
                  <li
                    key={mem.id}
                    className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50/70 dark:bg-white/[0.02] text-xs"
                  >
                    <span className="text-slate-700 dark:text-slate-200 break-words">
                      {mem.fact}
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleDeleteMemory(mem.id)}
                      className="p-1 text-slate-400 hover:text-red-500 shrink-0"
                      aria-label="Delete memory"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <hr className="border-slate-200 dark:border-white/10" />

          {/* Data & Privacy */}
          <section className="space-y-3">
            <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
              Privacy & History
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              Your conversations and encrypted provider API keys stay strictly on the server and are
              never exposed to the browser after saving.
            </p>

            {confirmClear ? (
              <div className="flex items-center justify-between gap-3 p-3 rounded-xl border border-red-500/30 bg-red-500/10">
                <span className="text-xs font-medium text-red-600 dark:text-red-300">
                  Permanently delete all conversations?
                </span>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      onClearAllConversations();
                      setConfirmClear(false);
                    }}
                    className="px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-500 text-white text-xs font-medium"
                  >
                    Confirm Clear
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmClear(false)}
                    className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-white/15 text-xs font-medium"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmClear(true)}
                className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border border-red-500/30 text-red-600 dark:text-red-400 hover:bg-red-500/10 text-xs font-medium transition-colors"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Clear conversation history</span>
              </button>
            )}
          </section>

          <hr className="border-slate-200 dark:border-white/10" />

          {/* About MIR.AI */}
          <section className="flex items-start gap-4">
            <MiraiLogo size={40} showWordmark={false} />
            <div className="space-y-1">
              <div className="font-display text-sm font-semibold">
                MIR.AI — MIR Artificial Intelligence
              </div>
              <div className="text-xs text-indigo-600 dark:text-indigo-400 font-medium">
                Your Intelligence. Your Future. · One Platform. Unlimited Possibilities.
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                A multilingual personal AI assistant powered by Groq &amp; Gemini, supporting Tajik,
                Russian, English, programming assistance, document analysis, and voice interaction.
              </p>
            </div>
          </section>
        </div>

        <div className="flex items-center justify-end px-6 py-3.5 border-t border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-white/[0.02]">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold transition-colors"
          >
            <Monitor className="w-3.5 h-3.5" />
            <span>Done</span>
          </button>
        </div>
      </div>
    </div>
  );
};
