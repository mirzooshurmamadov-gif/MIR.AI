import type {
  AIModeId,
  CodeExecutionData,
  ConcreteProviderId,
  GeminiModelId,
  ModelId,
  UILanguage,
} from '../../src/types/mirai.ts';
import { buildSystemInstruction } from '../modes.ts';
import { buildGeminiContents, type IncomingHistoryMessage } from './geminiService.ts';
import { generateWithModelFallback } from './modelManager.ts';
import {
  generateMultiProviderText,
  resolveEffectiveProviderConfig,
} from './providerManager.ts';

interface RawCandidatePart {
  text?: string;
  executableCode?: { code?: string };
  codeExecutionResult?: { output?: string; outcome?: unknown };
}

interface RawCandidate {
  content?: { parts?: RawCandidatePart[] };
}

export async function runSandboxedPython(
  code: string,
  apiKeyOverride?: string
): Promise<CodeExecutionData> {
  const start = Date.now();

  const { response } = await generateWithModelFallback({
    primaryModel: 'gemini-3.1-flash-lite',
    apiKey: apiKeyOverride,
    contents: `Execute the following Python code exactly as written using the code execution tool, and briefly report the result:\n\n\`\`\`python\n${code}\n\`\`\``,
    systemInstruction:
      'Execute the provided Python code using the codeExecution tool without modifying its logic. Return the exact execution output.',
    tools: [{ codeExecution: {} }],
  });

  const parts = ((response.candidates?.[0] as RawCandidate | undefined)?.content?.parts) ?? [];
  let executedCode = code;
  let outputText = '';
  let outcome = 'OUTCOME_OK';

  for (const part of parts) {
    if (part.executableCode?.code) {
      executedCode = part.executableCode.code;
    }
    if (part.codeExecutionResult) {
      outputText = part.codeExecutionResult.output ?? '';
      outcome = String(part.codeExecutionResult.outcome ?? 'OUTCOME_OK');
    }
  }

  if (!outputText && response.text) {
    outputText = response.text;
  }

  return {
    language: 'python',
    code: executedCode,
    output: outputText || '(No stdout output)',
    outcome,
    durationMs: Date.now() - start,
  };
}

export async function runCodeVerifiedChat(params: {
  ownerKey?: string | null;
  history: IncomingHistoryMessage[];
  mode: AIModeId;
  language: UILanguage;
  model?: GeminiModelId;
  signal?: AbortSignal;
}): Promise<{
  text: string;
  execution?: CodeExecutionData;
  providerUsed: ConcreteProviderId;
  modelUsed: ModelId;
}> {
  const start = Date.now();
  const cfg = resolveEffectiveProviderConfig(params.ownerKey);

  if (cfg.gemini.apiKey) {
    try {
      const systemInstruction = `${buildSystemInstruction(params.mode, params.language)}\n\nVERIFICATION RULE: Use the codeExecution tool with Python when performing exact mathematical calculations, data aggregations, or algorithm checks so your final numeric answer is verified.`;
      const contents = await buildGeminiContents(params.history);

      const { response, modelUsed } = await generateWithModelFallback({
        primaryModel: params.model ?? cfg.gemini.selectedModel,
        apiKey: cfg.gemini.apiKey,
        contents,
        systemInstruction,
        tools: [{ codeExecution: {} }],
        signal: params.signal,
      });

      const parts =
        ((response.candidates?.[0] as RawCandidate | undefined)?.content?.parts) ?? [];
      let text = '';
      let execution: CodeExecutionData | undefined;

      for (const part of parts) {
        if (part.text) {
          text += part.text;
        }
        if (part.executableCode?.code || part.codeExecutionResult) {
          execution = {
            language: 'python',
            code: part.executableCode?.code ?? execution?.code ?? '',
            output: part.codeExecutionResult?.output ?? execution?.output ?? '',
            outcome: String(
              part.codeExecutionResult?.outcome ?? execution?.outcome ?? 'OUTCOME_OK'
            ),
            durationMs: Date.now() - start,
          };
        }
      }

      return {
        text: text.trim() || response.text?.trim() || '',
        execution,
        providerUsed: 'gemini',
        modelUsed,
      };
    } catch {
      // Fall through cleanly to multi-provider text response if Gemini sandbox quota/key fails
    }
  }

  const lastUserPrompt =
    [...params.history].reverse().find((h) => h.role === 'user')?.content || '';
  const fallback = await generateMultiProviderText({
    ownerKey: params.ownerKey,
    prompt: lastUserPrompt,
    systemInstruction: `${buildSystemInstruction(params.mode, params.language)}\n\nNote: Live sandboxed Python runtime is not connected right now, so show clear step-by-step reasoning and clean Python code without claiming it was executed.`,
    signal: params.signal,
  });

  return {
    text: fallback.text,
    providerUsed: fallback.provider,
    modelUsed: fallback.model,
  };
}
