import type { Content, Part } from '@google/genai';
import type {
  AIModeId,
  MessageAttachment,
  ModelId,
  ReasoningLevel,
  UILanguage,
} from '../../src/types/mirai.ts';
import { buildSystemInstruction } from '../modes.ts';
import { attachmentToParts } from './fileProcessingService.ts';
import {
  classifyGeminiError,
  createGeminiClient,
  isGeminiConfigured,
  ManagedAiError,
  resolveSupportedTextModel,
  streamWithModelFallback,
} from './modelManager.ts';

export interface IncomingHistoryMessage {
  role: 'user' | 'assistant';
  content: string;
  attachments?: MessageAttachment[];
}

export { createGeminiClient, isGeminiConfigured, resolveSupportedTextModel as resolveFreeTierModel };

export async function buildGeminiContents(history: IncomingHistoryMessage[]): Promise<Content[]> {
  const contents: Content[] = [];
  for (const item of history) {
    const parts: Part[] = [];
    if (item.attachments && item.attachments.length > 0) {
      for (const att of item.attachments) {
        const attParts = await attachmentToParts(att);
        parts.push(...attParts);
      }
    }
    if (item.content.trim()) {
      parts.push({ text: item.content });
    } else if (parts.length > 0 && item.role === 'user') {
      parts.push({ text: 'Please analyze the attached content thoroughly.' });
    }

    if (parts.length > 0) {
      contents.push({
        role: item.role === 'assistant' ? 'model' : 'user',
        parts,
      });
    }
  }
  return contents;
}

export function normalizeGeminiError(error: unknown): {
  status: number;
  message: string;
  diagnostics: string;
} {
  if (error instanceof ManagedAiError) {
    return {
      status: error.status,
      message: error.message,
      diagnostics: error.diagnostics,
    };
  }
  const classified = classifyGeminiError(error);
  return {
    status: classified.status,
    message: classified.userMessage,
    diagnostics: classified.diagnostics,
  };
}

export async function* streamGeminiText(params: {
  history: IncomingHistoryMessage[];
  mode: AIModeId;
  language: UILanguage;
  model?: ModelId;
  reasoningLevel?: ReasoningLevel;
  signal?: AbortSignal;
  onStatus?: (message: string) => void;
  onModelSelected?: (modelId: ModelId) => void;
}): AsyncGenerator<string, ModelId, unknown> {
  const systemInstruction = buildSystemInstruction(params.mode, params.language);
  const contents = await buildGeminiContents(params.history);

  if (contents.length === 0) {
    throw new Error('EMPTY_MESSAGE');
  }

  return yield* streamWithModelFallback({
    primaryModel: params.model,
    contents,
    systemInstruction,
    reasoningLevel: params.reasoningLevel,
    signal: params.signal,
    onStatus: params.onStatus,
    onModelSelected: params.onModelSelected,
  });
}
