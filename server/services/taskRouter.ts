import type {
  AIModeId,
  GeneratedFileFormat,
  MessageAttachment,
  TaskRouteKind,
} from '../../src/types/mirai.ts';
import { parseAiJsonResponse } from './jsonHelper.ts';
import { generateMultiProviderText } from './providerManager.ts';

export interface RouteDecision {
  route: TaskRouteKind;
  effectiveMode: AIModeId;
  secondaryExportFormat?: GeneratedFileFormat;
}

const VALID_ROUTES = new Set<TaskRouteKind>([
  'general',
  'image_generation',
  'web_search',
  'code_execution',
  'coding',
  'math',
  'document_analysis',
  'image_analysis',
  'translation',
  'writing',
  'creative',
  'study',
  'data_analysis',
  'pdf_generation',
  'docx_generation',
  'xlsx_generation',
  'pptx_generation',
]);

function detectExplicitExportFormat(lower: string): GeneratedFileFormat | undefined {
  if (
    /\b(pdf)\b/i.test(lower) &&
    /(create|generate|make|export|build|write|save|download|соз|сдел|экспорт|тайёр|сохт|эҷод|дар шакли)/i.test(
      lower
    )
  ) {
    return 'pdf';
  }
  if (
    /\b(docx|word\s+doc(?:ument)?|ms\s*word)\b/i.test(lower) &&
    /(create|generate|make|export|build|write|save|download|соз|сдел|экспорт|тайёр|сохт|эҷод)/i.test(
      lower
    )
  ) {
    return 'docx';
  }
  if (
    /\b(xlsx|excel|spreadsheet)\b/i.test(lower) &&
    /(create|generate|make|export|build|write|save|download|соз|сдел|экспорт|тайёр|сохт|эҷод|таблиц|ҷадвал)/i.test(
      lower
    )
  ) {
    return 'xlsx';
  }
  if (
    /\b(pptx|powerpoint|slides?|presentation|deck|презентац|слайд|презентатси)/i.test(lower) &&
    /(create|generate|make|export|build|write|save|download|prepare|соз|сдел|экспорт|тайёр|сохт|эҷод)/i.test(
      lower
    )
  ) {
    return 'pptx';
  }
  return undefined;
}

function mapExportFormatToDecision(fmt: GeneratedFileFormat): RouteDecision {
  switch (fmt) {
    case 'pdf':
      return { route: 'pdf_generation', effectiveMode: 'pdf' };
    case 'docx':
      return { route: 'docx_generation', effectiveMode: 'docx' };
    case 'xlsx':
      return { route: 'xlsx_generation', effectiveMode: 'xlsx' };
    case 'pptx':
      return { route: 'pptx_generation', effectiveMode: 'pptx' };
  }
}

function mapRouteToMode(route: TaskRouteKind, currentMode: AIModeId): AIModeId {
  switch (route) {
    case 'coding':
    case 'code_execution':
      return 'coding';
    case 'math':
      return 'math';
    case 'translation':
      return 'translator';
    case 'writing':
      return 'writing';
    case 'creative':
      return 'creative';
    case 'study':
      return 'study';
    case 'data_analysis':
      return 'data';
    case 'document_analysis':
      return 'document';
    case 'image_analysis':
      return 'vision';
    case 'image_generation':
      return 'image';
    case 'web_search':
      return 'search';
    case 'pdf_generation':
      return 'pdf';
    case 'docx_generation':
      return 'docx';
    case 'xlsx_generation':
      return 'xlsx';
    case 'pptx_generation':
      return 'pptx';
    case 'general':
    default:
      return currentMode;
  }
}

export async function routeUserTask(params: {
  text: string;
  attachments?: MessageAttachment[];
  selectedMode: AIModeId;
  forceWebSearch?: boolean;
  ownerKey?: string | null;
  signal?: AbortSignal;
}): Promise<RouteDecision> {
  const { text, attachments = [], selectedMode, forceWebSearch, ownerKey, signal } = params;
  const trimmed = text.trim();
  const lower = trimmed.toLowerCase();
  const explicitExport = detectExplicitExportFormat(lower);

  if (forceWebSearch || selectedMode === 'search') {
    return { route: 'web_search', effectiveMode: 'search' };
  }

  if (selectedMode === 'vision') {
    return { route: 'image_analysis', effectiveMode: 'vision' };
  }

  if (selectedMode === 'image') {
    const hasImg = attachments.some((a) => a.kind === 'image');
    return {
      route: hasImg ? 'image_analysis' : 'image_generation',
      effectiveMode: hasImg ? 'vision' : 'image',
    };
  }

  if (selectedMode === 'pdf') return { route: 'pdf_generation', effectiveMode: 'pdf' };
  if (selectedMode === 'docx') return { route: 'docx_generation', effectiveMode: 'docx' };
  if (selectedMode === 'xlsx') return { route: 'xlsx_generation', effectiveMode: 'xlsx' };
  if (selectedMode === 'pptx') return { route: 'pptx_generation', effectiveMode: 'pptx' };

  if (attachments.length > 0) {
    const hasImage = attachments.some((a) => a.kind === 'image');
    const hasData = attachments.some((a) => {
      const name = a.name.toLowerCase();
      return (
        a.kind === 'spreadsheet' ||
        name.endsWith('.csv') ||
        name.endsWith('.xlsx') ||
        name.endsWith('.json')
      );
    });
    if (hasData) {
      return {
        route: 'data_analysis',
        effectiveMode: 'data',
        secondaryExportFormat: explicitExport,
      };
    }
    if (hasImage && !attachments.some((a) => a.kind === 'pdf' || a.kind === 'document')) {
      return {
        route: 'image_analysis',
        effectiveMode: 'vision',
        secondaryExportFormat: explicitExport,
      };
    }
    return {
      route: 'document_analysis',
      effectiveMode: 'document',
      secondaryExportFormat: explicitExport,
    };
  }

  if (explicitExport) {
    return mapExportFormatToDecision(explicitExport);
  }

  if (selectedMode !== 'general') {
    const modeToRoute: Record<AIModeId, TaskRouteKind> = {
      general: 'general',
      study: 'study',
      coding: 'coding',
      writing: 'writing',
      translator: 'translation',
      math: 'math',
      creative: 'creative',
      business: 'general',
      data: 'data_analysis',
      document: 'document_analysis',
      image: 'image_generation',
      vision: 'image_analysis',
      search: 'web_search',
      pdf: 'pdf_generation',
      docx: 'docx_generation',
      xlsx: 'xlsx_generation',
      pptx: 'pptx_generation',
    };
    return { route: modeToRoute[selectedMode], effectiveMode: selectedMode };
  }

  if (!trimmed) {
    return { route: 'general', effectiveMode: 'general' };
  }

  // Explicit image generation requests
  if (
    /\b(generate|create|draw|render|make)\s+(an?\s+)?(image|picture|photo|illustration|artwork|logo)\b/i.test(
      lower
    ) ||
    /(нарисуй|сгенерируй\s+(картин|изображен)|расм\s+соз|тасвир\s+соз)/i.test(lower)
  ) {
    return { route: 'image_generation', effectiveMode: 'image' };
  }

  // Explicit Python execution / verified numeric computation
  if (
    /\b(run|execute)\s+(this\s+)?python\b/i.test(lower) ||
    /\bverify\s+(this\s+)?calculation\b/i.test(lower)
  ) {
    return { route: 'code_execution', effectiveMode: 'coding' };
  }

  // Fast heuristic cues before LLM classification
  if (/\b(translate|переведи|тарҷума)\b/i.test(lower)) {
    return { route: 'translation', effectiveMode: 'translator' };
  }
  if (
    /\b(write\s+a\s+(c\+\+|python|javascript|typescript|java|c#|rust|go|sql|html|php|kotlin|swift)|debug\s+code|refactor)\b/i.test(
      lower
    )
  ) {
    return { route: 'coding', effectiveMode: 'coding' };
  }

  // Optional lightweight LLM intent classifier for general prompts with clear tool signals
  if (ownerKey && trimmed.length >= 16 && trimmed.length <= 500) {
    try {
      const res = await generateMultiProviderText({
        ownerKey,
        prompt: trimmed,
        systemInstruction: `Classify the user's primary intent into ONE of these exact route strings:
general, coding, math, translation, writing, creative, study, pdf_generation, docx_generation, xlsx_generation, pptx_generation, image_generation.
Only choose pdf_generation / docx_generation / xlsx_generation / pptx_generation / image_generation when the user explicitly asks to create/generate/export that file or image.
Return JSON: {"route":"..."}`,
        responseFormatJson: true,
        signal,
      });
      const parsed = parseAiJsonResponse<{ route?: string }>(res.text);
      if (parsed.route && VALID_ROUTES.has(parsed.route as TaskRouteKind)) {
        const chosen = parsed.route as TaskRouteKind;
        return {
          route: chosen,
          effectiveMode: mapRouteToMode(chosen, selectedMode),
        };
      }
    } catch {
      // Non-fatal: keep fast general fallback
    }
  }

  return { route: 'general', effectiveMode: selectedMode };
}
