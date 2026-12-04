import React, { useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Download,
  ExternalLink,
  Image as ImageIcon,
  KeyRound,
  Loader2,
  RotateCcw,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { IMAGE_ASPECT_RATIOS, IMAGE_STYLE_OPTIONS } from '../constants/modes';
import {
  clearImageProviderKeyApi,
  fetchImageProvidersStatus,
  generateStudioImageApi,
  saveImageProvidersConfigApi,
  testImageProviderApi,
} from '../services/api';
import type {
  ConcreteImageProviderId,
  GeneratedImageAsset,
  ImageAspectRatio,
  ImageProviderId,
  ImageProvidersStatusResponse,
  ImageStylePreset,
} from '../types/mirai';

interface ImageStudioModalProps {
  isOpen: boolean;
  onImageStatusChange?: (enabled: boolean) => void;
  onClose: () => void;
}

const STUDIO_HISTORY_KEY = 'mirai_image_studio_history_v1';

export const ImageStudioModal: React.FC<ImageStudioModalProps> = ({
  isOpen,
  onImageStatusChange,
  onClose,
}) => {
  const [prompt, setPrompt] = useState('');
  const [style, setStyle] = useState<ImageStylePreset>('photorealistic');
  const [aspectRatio, setAspectRatio] = useState<ImageAspectRatio>('1:1');
  const [selectedProvider, setSelectedProvider] = useState<ImageProviderId>('auto');
  const [providerStatus, setProviderStatus] = useState<ImageProvidersStatusResponse | null>(null);
  const [showSetup, setShowSetup] = useState(false);

  const [cfAccountId, setCfAccountId] = useState('');
  const [cfApiToken, setCfApiToken] = useState('');
  const [nvidiaKey, setNvidiaKey] = useState('');
  const [pollinationsKey, setPollinationsKey] = useState('');

  const [savingSetup, setSavingSetup] = useState(false);
  const [testingId, setTestingId] = useState<ConcreteImageProviderId | null>(null);
  const [setupFeedback, setSetupFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  const [generating, setGenerating] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [activeImage, setActiveImage] = useState<GeneratedImageAsset | null>(null);
  const [history, setHistory] = useState<GeneratedImageAsset[]>(() => {
    try {
      const raw = localStorage.getItem(STUDIO_HISTORY_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem(STUDIO_HISTORY_KEY, JSON.stringify(history.slice(0, 12)));
    } catch {
      // Ignore storage quota errors
    }
  }, [history]);

  useEffect(() => {
    if (!isOpen) return;
    setSetupFeedback(null);
    fetchImageProvidersStatus()
      .then((status) => {
        setProviderStatus(status);
        setSelectedProvider(status.preferredImageProvider);
        onImageStatusChange?.(status.imageGenEnabled);
      })
      .catch(() => {
        // Non-fatal
      });
  }, [isOpen]);

  if (!isOpen) return null;

  const handleSaveProviders = async () => {
    setSavingSetup(true);
    setSetupFeedback(null);
    try {
      const next = await saveImageProvidersConfigApi({
        preferredImageProvider: selectedProvider,
        cloudflareAccountId: cfAccountId.trim() || undefined,
        cloudflareApiToken: cfApiToken.trim() || undefined,
        nvidiaApiKey: nvidiaKey.trim() || undefined,
        pollinationsApiKey: pollinationsKey.trim() || undefined,
      });
      setProviderStatus(next);
      onImageStatusChange?.(next.imageGenEnabled);
      setCfAccountId('');
      setCfApiToken('');
      setNvidiaKey('');
      setPollinationsKey('');
      setNotice(null);
      setSetupFeedback({
        type: 'success',
        message: 'Free image provider credentials saved securely on the server.',
      });
    } catch (err) {
      setSetupFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Unable to save image provider configuration.',
      });
    } finally {
      setSavingSetup(false);
    }
  };

  const handleTestProvider = async (target: ConcreteImageProviderId) => {
    setTestingId(target);
    setSetupFeedback(null);
    try {
      if (cfAccountId.trim() || cfApiToken.trim() || nvidiaKey.trim() || pollinationsKey.trim()) {
        await saveImageProvidersConfigApi({
          preferredImageProvider: selectedProvider,
          cloudflareAccountId: cfAccountId.trim() || undefined,
          cloudflareApiToken: cfApiToken.trim() || undefined,
          nvidiaApiKey: nvidiaKey.trim() || undefined,
          pollinationsApiKey: pollinationsKey.trim() || undefined,
        });
        setCfAccountId('');
        setCfApiToken('');
        setNvidiaKey('');
        setPollinationsKey('');
      }
      const { result, status } = await testImageProviderApi(target);
      setProviderStatus(status);
      onImageStatusChange?.(status.imageGenEnabled);
      if (result.ok) {
        setSetupFeedback({
          type: 'success',
          message: `${target.toUpperCase()} verified (${result.latencyMs}ms · ${result.model}). ${result.freeAccessNote}`,
        });
        if (result.imagePreviewUrl && !activeImage) {
          setActiveImage({
            id: crypto.randomUUID(),
            mimeType: 'image/jpeg',
            dataUrl: result.imagePreviewUrl,
            prompt: 'Provider verification preview',
            aspectRatio: '1:1',
            provider: target,
            model: result.model,
            createdAt: Date.now(),
          });
        }
      } else {
        setSetupFeedback({
          type: 'error',
          message: result.error || 'Provider verification failed.',
        });
      }
    } catch (err) {
      setSetupFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Unable to verify image provider.',
      });
    } finally {
      setTestingId(null);
    }
  };

  const handleClearProvider = async (target: 'cloudflare' | 'nvidia' | 'pollinations') => {
    setSetupFeedback(null);
    try {
      const next = await clearImageProviderKeyApi(target);
      setProviderStatus(next);
      onImageStatusChange?.(next.imageGenEnabled);
      setSetupFeedback({
        type: 'success',
        message: `Cleared saved ${target} credentials.`,
      });
    } catch (err) {
      setSetupFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Unable to clear credentials.',
      });
    }
  };

  const handleGenerate = async (promptOverride?: string) => {
    const targetPrompt = (promptOverride ?? prompt).trim();
    if (!targetPrompt || generating) return;

    setGenerating(true);
    setNotice(null);
    setErrorMsg(null);

    try {
      const res = await generateStudioImageApi({
        prompt: targetPrompt,
        aspectRatio,
        style,
        provider: selectedProvider,
      });

      if (!res.available) {
        setNotice(res.notice || providerStatus?.setupGuide || 'No image generation provider is configured.');
        setShowSetup(true);
        return;
      }

      if (res.images.length > 0) {
        const first = res.images[0];
        setActiveImage(first);
        setHistory((prev) => [first, ...prev.filter((item) => item.id !== first.id)].slice(0, 12));
      } else if (res.notice) {
        setNotice(res.notice);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to generate image.');
    } finally {
      setGenerating(false);
    }
  };

  const handleDownload = (img: GeneratedImageAsset) => {
    const a = document.createElement('a');
    a.href = img.dataUrl;
    a.download = `mirai-studio-${img.id.slice(0, 8)}.png`;
    a.click();
  };

  const imageGenEnabled = providerStatus?.imageGenEnabled ?? true;
  const cfInfo = providerStatus?.providers.find((p) => p.id === 'cloudflare');
  const nvidiaInfo = providerStatus?.providers.find((p) => p.id === 'nvidia');
  const pollInfo = providerStatus?.providers.find((p) => p.id === 'pollinations');

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/65 backdrop-blur-xs">
      <div
        className="w-full max-w-5xl max-h-[92vh] flex flex-col rounded-2xl border border-slate-200 dark:border-white/12 bg-white dark:bg-[#0B1120] text-slate-900 dark:text-slate-100 shadow-2xl overflow-hidden"
        role="dialog"
        aria-modal="true"
        aria-labelledby="image-studio-title"
      >
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-white/10">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-indigo-500/15 flex items-center justify-center">
              <ImageIcon className="w-4 h-4 text-indigo-500" />
            </div>
            <div>
              <h2 id="image-studio-title" className="font-display text-lg font-semibold">
                MIR.AI Image Studio
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Free-first AI image generation via Pollinations.ai (no API key required) — separate from Groq chat.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-white/10"
            aria-label="Close Image Studio"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 overflow-y-auto grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left Controls */}
          <div className="lg:col-span-5 space-y-4">
            {/* Active Free-First Image Provider Banner */}
            <div
              className={`p-3 rounded-xl border text-xs leading-relaxed ${
                imageGenEnabled
                  ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                  : 'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 font-semibold">
                  {imageGenEnabled ? (
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                  ) : (
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                  )}
                  <span>
                    {imageGenEnabled
                      ? providerStatus?.activeProvider === 'pollinations' &&
                        pollInfo?.keySource === 'public_free'
                        ? 'Free-First Ready (Pollinations · No Key Required)'
                        : `Image Provider Ready (${providerStatus?.activeProvider?.toUpperCase()})`
                      : 'Credentials Needed for Selected Provider'}
                  </span>
                </span>
                <button
                  type="button"
                  onClick={() => setShowSetup((prev) => !prev)}
                  className="inline-flex items-center gap-1 font-semibold underline shrink-0"
                >
                  <span>{showSetup ? 'Hide Options' : 'Optional Providers'}</span>
                  {showSetup ? (
                    <ChevronUp className="w-3.5 h-3.5" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5" />
                  )}
                </button>
              </div>
              <p className="mt-1 text-[11px] opacity-90">
                {imageGenEnabled
                  ? 'Pollinations generates images immediately with zero API keys (1 image / 45s public tier). Cloudflare & NVIDIA are optional.'
                  : 'You explicitly selected an optional provider that needs credentials below, or switch back to Auto (Free-First).'}
              </p>
            </div>

            {showSetup && (
              <div className="p-3.5 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50/70 dark:bg-white/[0.02] space-y-3 text-xs">
                <div className="flex items-center gap-1.5 font-semibold text-slate-800 dark:text-slate-100">
                  <KeyRound className="w-3.5 h-3.5 text-indigo-500" />
                  <span>Optional Provider Keys (Not Required for Default Free Use)</span>
                </div>

                {/* Cloudflare Workers AI */}
                <div className="p-2.5 rounded-lg border border-slate-200 dark:border-white/10 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <a
                      href="https://dash.cloudflare.com"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 font-semibold text-indigo-600 dark:text-indigo-400 hover:underline"
                    >
                      <span>1. Cloudflare Workers AI (10k Neurons/day Free)</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                    {cfInfo?.keySource === 'saved' && (
                      <button
                        type="button"
                        onClick={() => void handleClearProvider('cloudflare')}
                        className="text-[11px] text-red-500 hover:underline"
                      >
                        Clear
                      </button>
                    )}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <input
                      type="text"
                      value={cfAccountId}
                      onChange={(e) => setCfAccountId(e.target.value)}
                      placeholder={
                        cfInfo?.accountMask
                          ? `Account: ${cfInfo.accountMask}`
                          : 'CLOUDFLARE_ACCOUNT_ID'
                      }
                      className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-white/10 bg-white dark:bg-[#111827] text-[11px] font-mono focus:outline-none focus:border-indigo-500"
                    />
                    <input
                      type="password"
                      value={cfApiToken}
                      onChange={(e) => setCfApiToken(e.target.value)}
                      placeholder={
                        cfInfo?.keyMask ? `Token: ${cfInfo.keyMask}` : 'CLOUDFLARE_API_TOKEN'
                      }
                      className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-white/10 bg-white dark:bg-[#111827] text-[11px] font-mono focus:outline-none focus:border-indigo-500"
                    />
                  </div>
                </div>

                {/* NVIDIA NIM */}
                <div className="p-2.5 rounded-lg border border-slate-200 dark:border-white/10 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <a
                      href="https://build.nvidia.com"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 font-semibold text-indigo-600 dark:text-indigo-400 hover:underline"
                    >
                      <span>2. NVIDIA NIM Free Tier (FLUX.1 Schnell)</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                    {nvidiaInfo?.keySource === 'saved' && (
                      <button
                        type="button"
                        onClick={() => void handleClearProvider('nvidia')}
                        className="text-[11px] text-red-500 hover:underline"
                      >
                        Clear
                      </button>
                    )}
                  </div>
                  <input
                    type="password"
                    value={nvidiaKey}
                    onChange={(e) => setNvidiaKey(e.target.value)}
                    placeholder={
                      nvidiaInfo?.keyMask ? `Saved: ${nvidiaInfo.keyMask}` : 'NVIDIA_API_KEY (nvapi-...)'
                    }
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-white/10 bg-white dark:bg-[#111827] text-[11px] font-mono focus:outline-none focus:border-indigo-500"
                  />
                </div>

                {/* Pollinations */}
                <div className="p-2.5 rounded-lg border border-slate-200 dark:border-white/10 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <a
                      href="https://enter.pollinations.ai/keys"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 font-semibold text-indigo-600 dark:text-indigo-400 hover:underline"
                    >
                      <span>3. Pollinations.ai Free Quest Key</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                    {pollInfo?.keySource === 'saved' && (
                      <button
                        type="button"
                        onClick={() => void handleClearProvider('pollinations')}
                        className="text-[11px] text-red-500 hover:underline"
                      >
                        Clear
                      </button>
                    )}
                  </div>
                  <input
                    type="password"
                    value={pollinationsKey}
                    onChange={(e) => setPollinationsKey(e.target.value)}
                    placeholder={
                      pollInfo?.keyMask
                        ? `Saved: ${pollInfo.keyMask}`
                        : 'POLLINATIONS_API_KEY (plln_sk_...)'
                    }
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-white/10 bg-white dark:bg-[#111827] text-[11px] font-mono focus:outline-none focus:border-indigo-500"
                  />
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleSaveProviders()}
                    disabled={savingSetup}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-[11px] font-semibold disabled:opacity-50"
                  >
                    {savingSetup && <Loader2 className="w-3 h-3 animate-spin" />}
                    <span>Save Optional Keys</span>
                  </button>
                  {(['pollinations', 'cloudflare', 'nvidia'] as const).map((pid) => (
                    <button
                      key={pid}
                      type="button"
                      onClick={() => void handleTestProvider(pid)}
                      disabled={testingId !== null}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-white/15 hover:bg-slate-100 dark:hover:bg-white/10 text-[11px] font-medium capitalize disabled:opacity-50"
                    >
                      {testingId === pid ? (
                        <Loader2 className="w-3 h-3 animate-spin" />
                      ) : (
                        <Activity className="w-3 h-3 text-emerald-500" />
                      )}
                      <span>Test {pid}</span>
                    </button>
                  ))}
                </div>

                {setupFeedback && (
                  <div
                    className={`p-2.5 rounded-lg border text-[11px] ${
                      setupFeedback.type === 'success'
                        ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                        : 'border-red-500/30 bg-red-500/10 text-red-700 dark:text-red-300'
                    }`}
                  >
                    {setupFeedback.message}
                  </div>
                )}
              </div>
            )}

            <div>
              <label
                htmlFor="studio-prompt"
                className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5"
              >
                Image Prompt
              </label>
              <textarea
                id="studio-prompt"
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                rows={4}
                placeholder="Describe the scene, lighting, subject, and composition..."
                className="w-full px-3 py-2.5 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-[#111827] text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-indigo-500 resize-y"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div>
                <label
                  htmlFor="studio-provider"
                  className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5"
                >
                  Provider
                </label>
                <select
                  id="studio-provider"
                  value={selectedProvider}
                  onChange={(e) => setSelectedProvider(e.target.value as ImageProviderId)}
                  className="w-full px-2.5 py-2 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-[#111827] text-xs font-medium focus:outline-none focus:border-indigo-500"
                >
                  <option value="auto">Auto (Free-First)</option>
                  <option value="pollinations">Pollinations.ai (No API Key)</option>
                  <option value="cloudflare">Cloudflare FLUX.1 (Optional Key)</option>
                  <option value="nvidia">NVIDIA NIM (Optional Key)</option>
                </select>
              </div>

              <div>
                <label
                  htmlFor="studio-style"
                  className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5"
                >
                  Style Preset
                </label>
                <select
                  id="studio-style"
                  value={style}
                  onChange={(e) => setStyle(e.target.value as ImageStylePreset)}
                  className="w-full px-2.5 py-2 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-[#111827] text-xs font-medium focus:outline-none focus:border-indigo-500"
                >
                  {IMAGE_STYLE_OPTIONS.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="studio-ratio"
                  className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5"
                >
                  Aspect Ratio
                </label>
                <select
                  id="studio-ratio"
                  value={aspectRatio}
                  onChange={(e) => setAspectRatio(e.target.value as ImageAspectRatio)}
                  className="w-full px-2.5 py-2 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-[#111827] text-xs font-medium focus:outline-none focus:border-indigo-500"
                >
                  {IMAGE_ASPECT_RATIOS.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <button
              type="button"
              onClick={() => void handleGenerate()}
              disabled={generating || !prompt.trim()}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-45 text-white text-xs font-semibold transition-colors"
            >
              {generating ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Sparkles className="w-4 h-4" />
              )}
              <span>{generating ? 'Generating Image...' : 'Generate Image'}</span>
            </button>

            {notice && (
              <div className="p-3 rounded-xl border border-amber-500/30 bg-amber-500/10 text-xs text-amber-700 dark:text-amber-300 leading-relaxed whitespace-pre-wrap">
                {notice}
              </div>
            )}

            {errorMsg && (
              <div className="p-3 rounded-xl border border-red-500/30 bg-red-500/10 text-xs text-red-600 dark:text-red-300 leading-relaxed">
                {errorMsg}
              </div>
            )}
          </div>

          {/* Right Preview & History */}
          <div className="lg:col-span-7 space-y-4">
            <div className="rounded-2xl border border-slate-200 dark:border-white/10 bg-slate-950 min-h-[300px] flex flex-col items-center justify-center overflow-hidden">
              {activeImage ? (
                <>
                  <img
                    src={activeImage.dataUrl}
                    alt={activeImage.prompt}
                    referrerPolicy="no-referrer"
                    className="w-full max-h-[380px] object-contain"
                  />
                  <div className="w-full flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 border-t border-white/10 text-xs text-slate-300">
                    <span className="truncate max-w-[280px]">
                      {activeImage.provider ? `${activeImage.provider} · ` : ''}
                      {activeImage.aspectRatio}
                      {activeImage.style ? ` · ${activeImage.style}` : ''}
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void handleGenerate(activeImage.prompt)}
                        disabled={generating}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg hover:bg-white/10 text-white"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>Regenerate</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDownload(activeImage)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>Download</span>
                      </button>
                    </div>
                  </div>
                </>
              ) : (
                <div className="p-8 text-center text-xs text-slate-400 space-y-2">
                  <ImageIcon className="w-8 h-8 mx-auto text-slate-600" />
                  <p>Generated AI image previews will appear here.</p>
                </div>
              )}
            </div>

            {history.length > 0 && (
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                    Recent Studio History
                  </span>
                  <button
                    type="button"
                    onClick={() => setHistory([])}
                    className="inline-flex items-center gap-1 text-[11px] text-slate-500 hover:text-red-500"
                  >
                    <Trash2 className="w-3 h-3" />
                    <span>Clear History</span>
                  </button>
                </div>
                <div className="grid grid-cols-4 sm:grid-cols-6 gap-2">
                  {history.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setActiveImage(item);
                        setPrompt(item.prompt);
                      }}
                      className={`overflow-hidden rounded-lg border transition-colors ${
                        activeImage?.id === item.id
                          ? 'border-indigo-500'
                          : 'border-slate-200 dark:border-white/10 hover:border-indigo-400'
                      }`}
                      title={item.prompt}
                    >
                      <img
                        src={item.dataUrl}
                        alt={item.prompt}
                        referrerPolicy="no-referrer"
                        className="w-full h-14 object-cover"
                      />
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
