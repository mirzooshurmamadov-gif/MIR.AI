import crypto from 'node:crypto';
import type {
  ConcreteImageProviderId,
  GeneratedImageAsset,
  ImageAspectRatio,
  ImageProviderId,
  ImageProvidersStatusResponse,
  ImageProviderSummary,
  ImageStylePreset,
} from '../../src/types/mirai.ts';
import { getProviderConfigRecord, maskApiKey } from '../db.ts';
import { createGeminiClient } from './geminiService.ts';

export interface ImageGenerationResult {
  available: boolean;
  provider?: ConcreteImageProviderId;
  model?: string;
  images: GeneratedImageAsset[];
  caption?: string;
  notice?: string;
}

export interface ImageProviderTestResult {
  ok: boolean;
  provider: ConcreteImageProviderId;
  model?: string;
  latencyMs: number;
  freeAccessNote: string;
  imagePreviewUrl?: string;
  error?: string;
}

interface EffectiveImageConfig {
  preferredImageProvider: ImageProviderId;
  cloudflare: {
    accountId: string | null;
    apiToken: string | null;
    accountMask: string | null;
    keyMask: string | null;
    keySource: 'env' | 'saved' | 'none';
    configured: boolean;
  };
  nvidia: {
    apiKey: string | null;
    keyMask: string | null;
    keySource: 'env' | 'saved' | 'none';
    configured: boolean;
  };
  pollinations: {
    apiKey: string | null;
    keyMask: string | null;
    keySource: 'env' | 'saved' | 'public_free';
    configured: boolean;
  };
  geminiPaid: {
    enabled: boolean;
    apiKey: string | null;
    keyMask: string | null;
    keySource: 'env' | 'saved' | 'none';
    configured: boolean;
  };
}

const STYLE_PROMPT_GUIDES: Record<ImageStylePreset, string> = {
  auto: '',
  photorealistic: 'photorealistic photography, natural lighting, sharp detail, realistic textures',
  '3d': 'clean 3D studio render, physically based lighting, smooth sculptural surfaces, octane render quality',
  anime: 'high-craft anime illustration, expressive linework, vibrant cel-shaded lighting, rich background',
  digital_art: 'refined digital concept art, atmospheric depth, painterly brushwork, rich composition',
  logo: 'minimalist modern vector logo mark, clean geometric silhouette, balanced negative space, crisp edges',
  product: 'commercial studio product photography on a neutral surface, soft diffused rim lighting, crisp detail',
  landscape: 'cinematic wide landscape composition, golden hour illumination, atmospheric depth, crisp detail',
  portrait: 'editorial studio portrait, soft directional lighting, natural skin textures, shallow depth of field',
};

const ASPECT_DIMENSIONS: Record<ImageAspectRatio, { width: number; height: number }> = {
  '1:1': { width: 1024, height: 1024 },
  '16:9': { width: 1024, height: 576 },
  '9:16': { width: 576, height: 1024 },
  '4:3': { width: 1024, height: 768 },
  '3:4': { width: 768, height: 1024 },
};

export const FREE_IMAGE_SETUP_GUIDE = [
  'MIR.AI uses a free-first image architecture powered by Pollinations.ai (no API key or credit card required).',
  'Optional providers such as Cloudflare Workers AI or NVIDIA NIM are only needed if you explicitly select them in Image Studio.',
].join(' ');

export function isPaidImageGenerationEnabled(): boolean {
  return process.env.ENABLE_PAID_IMAGE_GENERATION === 'true';
}

export function buildStyledImagePrompt(prompt: string, style?: ImageStylePreset): string {
  const trimmed = prompt.trim();
  if (!style || style === 'auto') return trimmed;
  const guide = STYLE_PROMPT_GUIDES[style];
  return guide ? `${trimmed} — Style: ${guide}` : trimmed;
}

function detectImageMimeFromBuffer(buf: Buffer): string | null {
  if (buf.length < 12) return null;
  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  // PNG: 89 50 4E 47
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return 'image/png';
  // WEBP: RIFF....WEBP
  if (buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP') {
    return 'image/webp';
  }
  return null;
}

function resolveEffectiveImageConfig(ownerKey?: string | null): EffectiveImageConfig {
  const stored = ownerKey ? getProviderConfigRecord(ownerKey) : null;

  const envCfAccount = process.env.CLOUDFLARE_ACCOUNT_ID?.trim() || null;
  const envCfToken = process.env.CLOUDFLARE_API_TOKEN?.trim() || null;
  const cfAccount = stored?.cloudflareAccountId || envCfAccount;
  const cfToken = stored?.cloudflareApiToken || envCfToken;
  const cfSource: 'env' | 'saved' | 'none' =
    stored?.cloudflareAccountId && stored?.cloudflareApiToken
      ? 'saved'
      : envCfAccount && envCfToken
        ? 'env'
        : 'none';

  const envNvidia = process.env.NVIDIA_API_KEY?.trim() || null;
  const nvidiaKey = stored?.nvidiaApiKey || envNvidia;
  const nvidiaSource: 'env' | 'saved' | 'none' = stored?.nvidiaApiKey
    ? 'saved'
    : envNvidia
      ? 'env'
      : 'none';

  const envPoll = process.env.POLLINATIONS_API_KEY?.trim() || null;
  const pollKey = stored?.pollinationsApiKey || envPoll;
  const pollSource: 'env' | 'saved' | 'public_free' = stored?.pollinationsApiKey
    ? 'saved'
    : envPoll
      ? 'env'
      : 'public_free';

  const envGemini = process.env.GEMINI_API_KEY?.trim() || null;
  const geminiKey = stored?.geminiApiKey || envGemini;
  const geminiSource: 'env' | 'saved' | 'none' = stored?.geminiApiKey
    ? 'saved'
    : envGemini
      ? 'env'
      : 'none';
  const paidEnabled = isPaidImageGenerationEnabled();

  return {
    preferredImageProvider: stored?.preferredImageProvider ?? 'auto',
    cloudflare: {
      accountId: cfAccount,
      apiToken: cfToken,
      accountMask: cfAccount ? stored?.cloudflareAccountMask || maskApiKey(cfAccount) : null,
      keyMask: cfToken ? stored?.cloudflareTokenMask || maskApiKey(cfToken) : null,
      keySource: cfSource,
      configured: Boolean(cfAccount && cfToken),
    },
    nvidia: {
      apiKey: nvidiaKey,
      keyMask: nvidiaKey ? stored?.nvidiaKeyMask || maskApiKey(nvidiaKey) : null,
      keySource: nvidiaSource,
      configured: Boolean(nvidiaKey),
    },
    pollinations: {
      apiKey: pollKey,
      keyMask: pollKey ? stored?.pollinationsKeyMask || maskApiKey(pollKey) : null,
      keySource: pollSource,
      // Pollinations public endpoint works without an API key (1 image / 45s)
      configured: true,
    },
    geminiPaid: {
      enabled: paidEnabled,
      apiKey: geminiKey,
      keyMask: geminiKey ? stored?.geminiKeyMask || maskApiKey(geminiKey) : null,
      keySource: geminiSource,
      configured: Boolean(paidEnabled && geminiKey),
    },
  };
}

function getOrderedProviders(
  cfg: EffectiveImageConfig,
  override?: ImageProviderId
): ConcreteImageProviderId[] {
  const pref = override && override !== 'auto' ? override : cfg.preferredImageProvider;

  if (pref === 'cloudflare') {
    return cfg.cloudflare.configured ? ['cloudflare'] : [];
  }
  if (pref === 'nvidia') {
    return cfg.nvidia.configured ? ['nvidia'] : [];
  }
  if (pref === 'pollinations') {
    return ['pollinations'];
  }
  if (pref === 'gemini_paid') {
    return cfg.geminiPaid.configured ? ['gemini_paid'] : [];
  }

  // Free-first 'auto' routing:
  // Use any explicitly configured optional providers first, then always fall back to keyless Pollinations
  const ordered: ConcreteImageProviderId[] = [];
  if (cfg.cloudflare.configured) ordered.push('cloudflare');
  if (cfg.nvidia.configured) ordered.push('nvidia');
  ordered.push('pollinations');
  if (cfg.geminiPaid.configured) ordered.push('gemini_paid');
  return ordered;
}

function getMissingSelectionNotice(target: ImageProviderId): string {
  if (target === 'cloudflare') {
    return [
      'Cloudflare Workers AI was explicitly selected, but CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN are not configured.',
      'Either add them under Optional Providers or switch Provider back to "Auto (Free-First)" / "Pollinations.ai (No API Key)".',
    ].join(' ');
  }
  if (target === 'nvidia') {
    return [
      'NVIDIA NIM was explicitly selected, but NVIDIA_API_KEY is not configured.',
      'Either add your key under Optional Providers or switch Provider back to "Auto (Free-First)" / "Pollinations.ai (No API Key)".',
    ].join(' ');
  }
  if (target === 'gemini_paid') {
    return 'Paid Gemini image generation is disabled (ENABLE_PAID_IMAGE_GENERATION=false). Use Auto (Free-First) or Pollinations.ai instead.';
  }
  return FREE_IMAGE_SETUP_GUIDE;
}

export function getImageProvidersStatus(ownerKey?: string | null): ImageProvidersStatusResponse {
  const cfg = resolveEffectiveImageConfig(ownerKey);
  const ordered = getOrderedProviders(cfg);

  const providers: ImageProviderSummary[] = [
    {
      id: 'pollinations',
      name: 'Pollinations.ai (Free-First)',
      freeTierNote: cfg.pollinations.apiKey
        ? 'Authenticated Pollinations tier (optional key configured)'
        : 'Works immediately without an API key (1 image / 45s public tier)',
      creditCardRequired: false,
      configured: true,
      keySource: cfg.pollinations.keySource,
      keyMask: cfg.pollinations.keyMask,
      model: cfg.pollinations.apiKey ? 'flux' : 'pollinations-public',
      setupUrl: 'https://pollinations.ai',
    },
    {
      id: 'cloudflare',
      name: 'Cloudflare Workers AI (Optional)',
      freeTierNote: 'Optional: 10,000 Neurons/day free (~150+ FLUX.1 images/day)',
      creditCardRequired: false,
      configured: cfg.cloudflare.configured,
      keySource: cfg.cloudflare.keySource,
      keyMask: cfg.cloudflare.keyMask,
      accountMask: cfg.cloudflare.accountMask,
      model: '@cf/black-forest-labs/flux-1-schnell',
      setupUrl: 'https://dash.cloudflare.com',
    },
    {
      id: 'nvidia',
      name: 'NVIDIA NIM (Optional)',
      freeTierNote: 'Optional: Free NVIDIA Developer Program prototyping tier',
      creditCardRequired: false,
      configured: cfg.nvidia.configured,
      keySource: cfg.nvidia.keySource,
      keyMask: cfg.nvidia.keyMask,
      model: 'black-forest-labs/flux.1-schnell',
      setupUrl: 'https://build.nvidia.com',
    },
  ];

  if (cfg.geminiPaid.enabled) {
    providers.push({
      id: 'gemini_paid',
      name: 'Google Gemini Image (Paid)',
      freeTierNote: 'Requires billing-enabled GEMINI_API_KEY',
      creditCardRequired: true,
      configured: cfg.geminiPaid.configured,
      keySource: cfg.geminiPaid.keySource,
      keyMask: cfg.geminiPaid.keyMask,
      model: 'gemini-3.1-flash-lite-image',
      setupUrl: 'https://aistudio.google.com',
    });
  }

  return {
    imageGenEnabled: ordered.length > 0,
    preferredImageProvider: cfg.preferredImageProvider,
    activeProvider: ordered[0] ?? null,
    providers,
    setupGuide: FREE_IMAGE_SETUP_GUIDE,
  };
}

async function generateWithCloudflare(params: {
  accountId: string;
  apiToken: string;
  rawPrompt: string;
  styledPrompt: string;
  aspectRatio: ImageAspectRatio;
  style: ImageStylePreset;
  signal?: AbortSignal;
}): Promise<GeneratedImageAsset> {
  const cleanAccountId = params.accountId.trim();
  if (!/^[a-f0-9-]{16,64}$/i.test(cleanAccountId)) {
    throw new Error('Invalid Cloudflare Account ID format.');
  }

  const dims = ASPECT_DIMENSIONS[params.aspectRatio] || ASPECT_DIMENSIONS['1:1'];
  const model = '@cf/black-forest-labs/flux-1-schnell';
  const url = `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(cleanAccountId)}/ai/run/${model}`;

  const response = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${params.apiToken.trim()}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      prompt: params.styledPrompt,
      steps: 4,
      width: dims.width,
      height: dims.height,
    }),
    signal: params.signal ?? AbortSignal.timeout(45_000),
  });

  const contentType = (response.headers.get('content-type') || '').toLowerCase();
  if (contentType.startsWith('image/')) {
    if (!response.ok) {
      throw new Error(`Cloudflare Workers AI returned HTTP ${response.status}`);
    }
    const buf = Buffer.from(await response.arrayBuffer());
    const detectedMime = detectImageMimeFromBuffer(buf);
    if (!detectedMime || buf.length < 512) {
      throw new Error('Cloudflare Workers AI returned invalid image data.');
    }
    return {
      id: crypto.randomUUID(),
      mimeType: detectedMime,
      dataUrl: `data:${detectedMime};base64,${buf.toString('base64')}`,
      prompt: params.rawPrompt,
      aspectRatio: params.aspectRatio,
      style: params.style,
      provider: 'cloudflare',
      model,
      createdAt: Date.now(),
    };
  }

  const json = (await response.json().catch(() => null)) as {
    success?: boolean;
    result?: { image?: string };
    errors?: Array<{ message?: string; code?: number }>;
  } | null;

  if (!response.ok || !json?.success || !json.result?.image) {
    const errMsg =
      json?.errors?.map((e) => e.message).filter(Boolean).join('; ') ||
      `Cloudflare Workers AI failed with HTTP ${response.status}.`;
    throw new Error(errMsg);
  }

  const buf = Buffer.from(json.result.image, 'base64');
  const detectedMime = detectImageMimeFromBuffer(buf) || 'image/jpeg';
  if (buf.length < 512) {
    throw new Error('Cloudflare Workers AI returned an empty image.');
  }

  return {
    id: crypto.randomUUID(),
    mimeType: detectedMime,
    dataUrl: `data:${detectedMime};base64,${buf.toString('base64')}`,
    prompt: params.rawPrompt,
    aspectRatio: params.aspectRatio,
    style: params.style,
    provider: 'cloudflare',
    model,
    createdAt: Date.now(),
  };
}

async function generateWithNvidia(params: {
  apiKey: string;
  rawPrompt: string;
  styledPrompt: string;
  aspectRatio: ImageAspectRatio;
  style: ImageStylePreset;
  signal?: AbortSignal;
}): Promise<GeneratedImageAsset> {
  const dims = ASPECT_DIMENSIONS[params.aspectRatio] || ASPECT_DIMENSIONS['1:1'];
  const model = 'black-forest-labs/flux.1-schnell';
  const url = `https://ai.api.nvidia.com/v1/genai/${model}`;

  const response = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${params.apiKey.trim()}`,
      Accept: 'application/json',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      prompt: params.styledPrompt,
      width: dims.width,
      height: dims.height,
      steps: 4,
      seed: Math.floor(Math.random() * 100_000),
    }),
    signal: params.signal ?? AbortSignal.timeout(45_000),
  });

  const json = (await response.json().catch(() => null)) as {
    artifacts?: Array<{ base64?: string }>;
    detail?: string;
    message?: string;
    title?: string;
  } | null;

  const rawBase64 = json?.artifacts?.[0]?.base64;
  if (!response.ok || !rawBase64) {
    const errMsg =
      json?.detail || json?.message || json?.title || `NVIDIA NIM failed with HTTP ${response.status}.`;
    throw new Error(errMsg);
  }

  const buf = Buffer.from(rawBase64, 'base64');
  const detectedMime = detectImageMimeFromBuffer(buf);
  if (!detectedMime || buf.length < 512) {
    throw new Error('NVIDIA NIM returned invalid image bytes.');
  }

  return {
    id: crypto.randomUUID(),
    mimeType: detectedMime,
    dataUrl: `data:${detectedMime};base64,${buf.toString('base64')}`,
    prompt: params.rawPrompt,
    aspectRatio: params.aspectRatio,
    style: params.style,
    provider: 'nvidia',
    model,
    createdAt: Date.now(),
  };
}

async function generateWithPollinations(params: {
  apiKey: string | null;
  rawPrompt: string;
  styledPrompt: string;
  aspectRatio: ImageAspectRatio;
  style: ImageStylePreset;
  signal?: AbortSignal;
}): Promise<GeneratedImageAsset> {
  const dims = ASPECT_DIMENSIONS[params.aspectRatio] || ASPECT_DIMENSIONS['1:1'];
  const seed = Math.floor(Math.random() * 1_000_000);
  const hasKey = Boolean(params.apiKey?.trim());
  const model = hasKey ? 'flux' : 'pollinations-public';

  // Free-first routing:
  // - If no API key is configured, use Pollinations' public keyless endpoint
  // - If an optional POLLINATIONS_API_KEY is configured, use gen.pollinations.ai
  const url = hasKey
    ? `https://gen.pollinations.ai/image/${encodeURIComponent(params.styledPrompt)}?model=flux&width=${dims.width}&height=${dims.height}&nologo=true&seed=${seed}`
    : `https://image.pollinations.ai/prompt/${encodeURIComponent(params.styledPrompt)}?width=${dims.width}&height=${dims.height}&nologo=true&seed=${seed}`;

  const response = await fetch(url, {
    method: 'GET',
    headers: hasKey ? { Authorization: `Bearer ${params.apiKey!.trim()}` } : undefined,
    signal: params.signal ?? AbortSignal.timeout(45_000),
  });

  const contentType = (response.headers.get('content-type') || '').toLowerCase();
  if (!response.ok || !contentType.startsWith('image/')) {
    const bodyText = await response.text().catch(() => '');
    let errCode = '';
    let parsedMsg = '';
    try {
      const parsed = JSON.parse(bodyText) as {
        error?: { code?: string; message?: string } | string;
      };
      if (typeof parsed.error === 'string') {
        parsedMsg = parsed.error;
      } else {
        errCode = parsed.error?.code || '';
        parsedMsg = parsed.error?.message || '';
      }
    } catch {
      parsedMsg = bodyText.slice(0, 200);
    }

    if (response.status === 402 && errCode === 'FREE_LIMIT') {
      const retryMatch = parsedMsg.match(/Retry after\s+(\d+s)/i);
      const waitHint = retryMatch ? ` Please wait ${retryMatch[1]} and try again.` : ' Please wait ~45s and try again.';
      throw new Error(
        `Pollinations public free tier allows 1 image every 45 seconds without an API key.${waitHint}`
      );
    }

    throw new Error(parsedMsg || `Pollinations.ai failed with HTTP ${response.status}.`);
  }

  const buf = Buffer.from(await response.arrayBuffer());
  const detectedMime = detectImageMimeFromBuffer(buf);
  if (!detectedMime || buf.length < 512) {
    throw new Error('Pollinations.ai returned an invalid or empty image.');
  }

  return {
    id: crypto.randomUUID(),
    mimeType: detectedMime,
    dataUrl: `data:${detectedMime};base64,${buf.toString('base64')}`,
    prompt: params.rawPrompt,
    aspectRatio: params.aspectRatio,
    style: params.style,
    provider: 'pollinations',
    model,
    createdAt: Date.now(),
  };
}

async function generateWithGeminiPaid(params: {
  apiKey: string;
  rawPrompt: string;
  styledPrompt: string;
  aspectRatio: ImageAspectRatio;
  style: ImageStylePreset;
}): Promise<{ images: GeneratedImageAsset[]; caption?: string }> {
  const ai = createGeminiClient(params.apiKey);
  const model = 'gemini-3.1-flash-lite-image';
  const response = await ai.models.generateContent({
    model,
    contents: {
      parts: [{ text: params.styledPrompt }],
    },
    config: {
      imageConfig: {
        aspectRatio: params.aspectRatio,
      },
    },
  });

  const images: GeneratedImageAsset[] = [];
  let caption = '';
  for (const part of response.candidates?.[0]?.content?.parts ?? []) {
    if (part.inlineData?.data) {
      const mimeType = part.inlineData.mimeType || 'image/png';
      images.push({
        id: crypto.randomUUID(),
        mimeType,
        dataUrl: `data:${mimeType};base64,${part.inlineData.data}`,
        prompt: params.rawPrompt,
        aspectRatio: params.aspectRatio,
        style: params.style,
        provider: 'gemini_paid',
        model,
        createdAt: Date.now(),
      });
    } else if (part.text) {
      caption += part.text;
    }
  }

  if (images.length === 0) {
    throw new Error('Gemini Image did not return an image.');
  }

  return { images, caption: caption.trim() || undefined };
}

export async function generateImageWithFreeProviders(params: {
  ownerKey?: string | null;
  prompt: string;
  aspectRatio?: ImageAspectRatio;
  style?: ImageStylePreset;
  providerOverride?: ImageProviderId;
  signal?: AbortSignal;
}): Promise<ImageGenerationResult> {
  const cfg = resolveEffectiveImageConfig(params.ownerKey);
  const effectivePref =
    params.providerOverride && params.providerOverride !== 'auto'
      ? params.providerOverride
      : cfg.preferredImageProvider;
  const candidates = getOrderedProviders(cfg, params.providerOverride);

  if (candidates.length === 0) {
    return {
      available: false,
      images: [],
      notice: getMissingSelectionNotice(effectivePref),
    };
  }

  const aspectRatio: ImageAspectRatio = params.aspectRatio || '1:1';
  const style: ImageStylePreset = params.style || 'auto';
  const styledPrompt = buildStyledImagePrompt(params.prompt, style);
  const failures: string[] = [];

  for (const providerId of candidates) {
    try {
      if (providerId === 'cloudflare' && cfg.cloudflare.accountId && cfg.cloudflare.apiToken) {
        const asset = await generateWithCloudflare({
          accountId: cfg.cloudflare.accountId,
          apiToken: cfg.cloudflare.apiToken,
          rawPrompt: params.prompt,
          styledPrompt,
          aspectRatio,
          style,
          signal: params.signal,
        });
        return {
          available: true,
          provider: 'cloudflare',
          model: asset.model,
          images: [asset],
          caption: `Generated with Cloudflare Workers AI (${asset.model}) for: "${params.prompt}"`,
        };
      }

      if (providerId === 'nvidia' && cfg.nvidia.apiKey) {
        const asset = await generateWithNvidia({
          apiKey: cfg.nvidia.apiKey,
          rawPrompt: params.prompt,
          styledPrompt,
          aspectRatio,
          style,
          signal: params.signal,
        });
        return {
          available: true,
          provider: 'nvidia',
          model: asset.model,
          images: [asset],
          caption: `Generated with NVIDIA NIM (${asset.model}) for: "${params.prompt}"`,
        };
      }

      if (providerId === 'pollinations') {
        const asset = await generateWithPollinations({
          apiKey: cfg.pollinations.apiKey,
          rawPrompt: params.prompt,
          styledPrompt,
          aspectRatio,
          style,
          signal: params.signal,
        });
        return {
          available: true,
          provider: 'pollinations',
          model: asset.model,
          images: [asset],
          caption: `Generated with Pollinations.ai (${asset.model}) for: "${params.prompt}"`,
        };
      }

      if (providerId === 'gemini_paid' && cfg.geminiPaid.enabled && cfg.geminiPaid.apiKey) {
        const gem = await generateWithGeminiPaid({
          apiKey: cfg.geminiPaid.apiKey,
          rawPrompt: params.prompt,
          styledPrompt,
          aspectRatio,
          style,
        });
        return {
          available: true,
          provider: 'gemini_paid',
          model: 'gemini-3.1-flash-lite-image',
          images: gem.images,
          caption: gem.caption || `Generated with Gemini Image for: "${params.prompt}"`,
        };
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      failures.push(`${providerId}: ${msg}`);
    }
  }

  throw new Error(failures.join(' | ') || 'Unable to generate image from available providers.');
}

export async function testImageProviderConnection(params: {
  ownerKey?: string | null;
  provider: ConcreteImageProviderId;
}): Promise<ImageProviderTestResult> {
  const started = Date.now();
  const cfg = resolveEffectiveImageConfig(params.ownerKey);

  const freeNotes: Record<ConcreteImageProviderId, string> = {
    pollinations: cfg.pollinations.apiKey
      ? 'Pollinations.ai Authenticated Free Tier: higher rate limits via optional API key.'
      : 'Pollinations.ai Free Public Tier: works without an API key (1 image / 45s per IP).',
    cloudflare: 'Cloudflare Workers AI Free Tier: 10,000 Neurons/day, no credit card required.',
    nvidia: 'NVIDIA NIM Developer Free Tier: prototyping rate limits, no credit card required.',
    gemini_paid: 'Google Gemini Image: requires billing-enabled Gemini API key.',
  };

  try {
    const res = await generateImageWithFreeProviders({
      ownerKey: params.ownerKey,
      prompt: 'Minimalist blue geometric cube on dark slate pedestal, clean studio lighting',
      aspectRatio: '1:1',
      style: '3d',
      providerOverride: params.provider,
    });

    if (!res.available || res.images.length === 0) {
      return {
        ok: false,
        provider: params.provider,
        latencyMs: Date.now() - started,
        freeAccessNote: freeNotes[params.provider],
        error: res.notice || `Credentials for ${params.provider} are not configured yet.`,
      };
    }

    return {
      ok: true,
      provider: params.provider,
      model: res.model,
      latencyMs: Date.now() - started,
      freeAccessNote: freeNotes[params.provider],
      imagePreviewUrl: res.images[0].dataUrl,
    };
  } catch (err) {
    const isConfigured =
      params.provider === 'pollinations' ||
      (params.provider === 'cloudflare' && cfg.cloudflare.configured) ||
      (params.provider === 'nvidia' && cfg.nvidia.configured) ||
      (params.provider === 'gemini_paid' && cfg.geminiPaid.configured);

    return {
      ok: false,
      provider: params.provider,
      latencyMs: Date.now() - started,
      freeAccessNote: freeNotes[params.provider],
      error: isConfigured
        ? err instanceof Error
          ? err.message
          : 'Connection test failed.'
        : `Credentials for ${params.provider} are not configured.`,
    };
  }
}
