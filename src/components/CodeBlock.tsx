import React, { useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  Loader2,
  Pencil,
  Play,
  RotateCcw,
  Sparkles,
  Terminal,
} from 'lucide-react';
import { common, createLowlight } from 'lowlight';
import { CODE_EDITOR_LANGUAGES } from '../constants/modes';
import { executePythonCodeApi } from '../services/api';
import type { CodeExecutionData } from '../types/mirai';

const lowlight = createLowlight(common);

interface HastNode {
  type: string;
  value?: string;
  tagName?: string;
  properties?: { className?: string[] };
  children?: HastNode[];
}

function renderHastNodes(nodes: HastNode[], keyPrefix = 'n'): React.ReactNode {
  return nodes.map((node, index) => {
    const key = `${keyPrefix}-${index}`;
    if (node.type === 'text') {
      return node.value ?? '';
    }
    if (node.type === 'element' && node.tagName) {
      const className = Array.isArray(node.properties?.className)
        ? node.properties.className.join(' ')
        : undefined;
      return React.createElement(
        node.tagName,
        { key, className },
        node.children ? renderHastNodes(node.children, key) : null
      );
    }
    return null;
  });
}

const EXTENSION_MAP: Record<string, string> = {
  python: 'py',
  py: 'py',
  cpp: 'cpp',
  'c++': 'cpp',
  c: 'c',
  javascript: 'js',
  js: 'js',
  typescript: 'ts',
  ts: 'ts',
  tsx: 'tsx',
  jsx: 'jsx',
  java: 'java',
  csharp: 'cs',
  cs: 'cs',
  html: 'html',
  css: 'css',
  php: 'php',
  sql: 'sql',
  go: 'go',
  rust: 'rs',
  kotlin: 'kt',
  swift: 'swift',
  json: 'json',
  bash: 'sh',
  sh: 'sh',
};

function normalizeLanguageAlias(raw?: string): string {
  const val = (raw || '').trim().toLowerCase();
  if (val === 'py') return 'python';
  if (val === 'c++') return 'cpp';
  if (val === 'js') return 'javascript';
  if (val === 'ts') return 'typescript';
  if (val === 'cs' || val === 'c#') return 'csharp';
  if (val === 'rs') return 'rust';
  if (val === 'kt') return 'kotlin';
  if (val === 'sh') return 'bash';
  return val || 'python';
}

interface CodeBlockProps {
  language?: string;
  code: string;
  onExplainCode?: (code: string, language: string) => void;
  onRegenerateCode?: (code: string, language: string) => void;
}

export const CodeBlock: React.FC<CodeBlockProps> = ({
  language,
  code,
  onExplainCode,
  onRegenerateCode,
}) => {
  const [copied, setCopied] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [editableCode, setEditableCode] = useState(code);
  const [selectedLang, setSelectedLang] = useState<string>(() =>
    normalizeLanguageAlias(language)
  );
  const [running, setRunning] = useState(false);
  const [execResult, setExecResult] = useState<CodeExecutionData | null>(null);
  const [execError, setExecError] = useState<string | null>(null);

  const normalizedLang = selectedLang;
  const displayCode = isEditing ? editableCode : editableCode !== code ? editableCode : code;
  const isPython = normalizedLang === 'python' || normalizedLang === 'py';

  const highlighted = useMemo(() => {
    try {
      const tree =
        normalizedLang && lowlight.registered(normalizedLang)
          ? lowlight.highlight(normalizedLang, displayCode)
          : lowlight.highlightAuto(displayCode);
      return renderHastNodes(tree.children as HastNode[]);
    } catch {
      return displayCode;
    }
  }, [displayCode, normalizedLang]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(displayCode);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard blocked
    }
  };

  const handleDownload = () => {
    const ext = EXTENSION_MAP[normalizedLang] || 'txt';
    const blob = new Blob([displayCode], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `mirai-snippet.${ext}`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleRunPython = async () => {
    if (!isPython || running) return;
    setRunning(true);
    setExecError(null);
    try {
      const { execution } = await executePythonCodeApi(displayCode);
      setExecResult(execution);
    } catch (err) {
      setExecError(err instanceof Error ? err.message : 'Unable to execute code.');
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="my-3 overflow-hidden rounded-xl border border-slate-200 dark:border-white/10 bg-slate-950 text-slate-100">
      <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 border-b border-white/10 bg-slate-900/90">
        <select
          value={normalizedLang}
          onChange={(e) => setSelectedLang(e.target.value)}
          aria-label="Code language"
          className="bg-transparent font-mono text-xs text-slate-300 focus:outline-none cursor-pointer"
        >
          {CODE_EDITOR_LANGUAGES.map((lang) => (
            <option key={lang.id} value={lang.id} className="bg-slate-900 text-slate-100">
              {lang.label}
            </option>
          ))}
          {!CODE_EDITOR_LANGUAGES.some((l) => l.id === normalizedLang) && (
            <option value={normalizedLang} className="bg-slate-900 text-slate-100">
              {normalizedLang}
            </option>
          )}
        </select>

        <div className="flex flex-wrap items-center gap-1">
          {isPython && (
            <button
              type="button"
              onClick={() => void handleRunPython()}
              disabled={running}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium bg-emerald-600/20 text-emerald-300 hover:bg-emerald-600/30 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
              title="Run Python in sandbox"
            >
              {running ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Play className="w-3.5 h-3.5 fill-current" />
              )}
              <span>{running ? 'Running' : 'Run'}</span>
            </button>
          )}

          {onExplainCode && (
            <button
              type="button"
              onClick={() => onExplainCode(displayCode, normalizedLang)}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium text-slate-300 hover:text-white hover:bg-white/10 transition-colors whitespace-nowrap shrink-0"
              title="Explain this code line by line"
            >
              <Sparkles className="w-3.5 h-3.5 text-indigo-400" />
              <span>Explain</span>
            </button>
          )}

          {onRegenerateCode && (
            <button
              type="button"
              onClick={() => onRegenerateCode(displayCode, normalizedLang)}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium text-slate-300 hover:text-white hover:bg-white/10 transition-colors whitespace-nowrap shrink-0"
              title="Improve and regenerate this code"
            >
              <RotateCcw className="w-3.5 h-3.5 text-sky-400" />
              <span>Regenerate</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setIsEditing((prev) => !prev)}
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              isEditing
                ? 'bg-indigo-600 text-white'
                : 'text-slate-300 hover:text-white hover:bg-white/10'
            }`}
            title={isEditing ? 'Finish editing' : 'Edit code'}
          >
            <Pencil className="w-3.5 h-3.5" />
            <span>{isEditing ? 'Done' : 'Edit'}</span>
          </button>

          <button
            type="button"
            onClick={handleDownload}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium text-slate-300 hover:text-white hover:bg-white/10 transition-colors whitespace-nowrap shrink-0"
            title="Download code file"
          >
            <Download className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium text-slate-300 hover:text-white hover:bg-white/10 transition-colors whitespace-nowrap shrink-0"
            aria-label="Copy code"
          >
            {copied ? (
              <>
                <Check className="w-3.5 h-3.5 text-emerald-400" />
                <span>Copied</span>
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5" />
                <span>Copy</span>
              </>
            )}
          </button>
        </div>
      </div>

      {isEditing ? (
        <textarea
          value={editableCode}
          onChange={(e) => setEditableCode(e.target.value)}
          rows={Math.min(20, Math.max(4, editableCode.split('\n').length + 1))}
          spellCheck={false}
          className="w-full p-4 bg-slate-950 text-slate-100 font-mono text-[13px] leading-relaxed focus:outline-none resize-y"
        />
      ) : (
        <pre className="p-4 overflow-x-auto text-[13px] leading-relaxed font-mono">
          <code>{highlighted}</code>
        </pre>
      )}

      {(execResult || execError) && (
        <div className="border-t border-white/10 bg-black/50 px-4 py-3 text-xs font-mono">
          <div className="flex items-center justify-between gap-2 text-slate-400 mb-1.5">
            <span className="inline-flex items-center gap-1.5">
              <Terminal className="w-3.5 h-3.5 text-emerald-400" />
              <span>Sandbox Output</span>
            </span>
            {execResult && (
              <span className="tabular-nums text-[11px] text-slate-400">
                {execResult.outcome === 'OUTCOME_OK' ? 'Success' : execResult.outcome}
                {typeof execResult.durationMs === 'number' ? ` · ${execResult.durationMs}ms` : ''}
              </span>
            )}
          </div>
          {execError ? (
            <div className="text-red-400 whitespace-pre-wrap">{execError}</div>
          ) : (
            <pre className="text-emerald-300 whitespace-pre-wrap overflow-x-auto">
              {execResult?.output}
            </pre>
          )}
        </div>
      )}
    </div>
  );
};
