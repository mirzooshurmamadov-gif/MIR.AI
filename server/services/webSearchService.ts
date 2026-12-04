import type { AIModeId, ModelId, SearchSource, UILanguage } from '../../src/types/mirai.ts';
import { buildSystemInstruction } from '../modes.ts';
import { buildGeminiContents, type IncomingHistoryMessage } from './geminiService.ts';
import { streamWithModelFallback } from './modelManager.ts';

interface GroundingCandidate {
  groundingMetadata?: {
    groundingChunks?: Array<{
      web?: { uri?: string; title?: string };
    }>;
  };
}

export async function* streamWebSearchResponse(params: {
  history: IncomingHistoryMessage[];
  mode: AIModeId;
  language: UILanguage;
  model?: ModelId;
  apiKey?: string;
  signal?: AbortSignal;
  onStatus?: (message: string) => void;
  onModelSelected?: (modelId: ModelId) => void;
  onSources: (sources: SearchSource[]) => void;
}): AsyncGenerator<string, ModelId, unknown> {
  const systemInstruction = `${buildSystemInstruction(params.mode, params.language)}\n\nWEB SEARCH INSTRUCTIONS: Use the Google Search tool to find up-to-date, accurate facts. Only state facts supported by retrieved information, and never fabricate links or citations.`;
  const contents = await buildGeminiContents(params.history);

  const seenUrls = new Set<string>();
  const collectedSources: SearchSource[] = [];

  return yield* streamWithModelFallback({
    primaryModel: params.model,
    apiKey: params.apiKey,
    contents,
    systemInstruction,
    tools: [{ googleSearch: {} }],
    signal: params.signal,
    onStatus: params.onStatus,
    onModelSelected: params.onModelSelected,
    onChunkMeta: (chunk) => {
      const groundingChunks = (
        chunk.candidates?.[0] as GroundingCandidate | undefined
      )?.groundingMetadata?.groundingChunks;

      if (Array.isArray(groundingChunks)) {
        let added = false;
        for (const gc of groundingChunks) {
          const uri = gc.web?.uri;
          const title = gc.web?.title;
          if (uri && !seenUrls.has(uri)) {
            seenUrls.add(uri);
            collectedSources.push({
              uri,
              title: title || uri,
            });
            added = true;
          }
        }
        if (added) {
          params.onSources([...collectedSources]);
        }
      }
    },
  });
}
