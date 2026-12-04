import React, { useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  ExternalLink,
  FileDown,
  FileSpreadsheet,
  FileText,
  FileType2,
  Loader2,
  Pencil,
  Presentation,
  RotateCcw,
  Square,
  Terminal,
  Trash2,
  Volume2,
  X,
} from 'lucide-react';
import { downloadGeneratedFileApi } from '../services/api';
import type { ChatMessage, GeneratedFileArtifact, TaskRouteKind } from '../types/mirai';
import { CodeBlock } from './CodeBlock';
import { DataChartCard } from './DataChartCard';
import { MiraiLogo, MiraiThinkingIndicator } from './MiraiLogo';

interface MessageItemProps {
  message: ChatMessage;
  showTimestamps: boolean;
  isStreaming: boolean;
  isSpeaking: boolean;
  onCopy: (content: string) => void;
  onSpeakToggle: (message: ChatMessage) => void;
  onRegenerate?: (message: ChatMessage) => void;
  onRetry?: (message: ChatMessage) => void;
  onEditResend?: (message: ChatMessage, newContent: string) => void;
  onExplainCode?: (code: string, language: string) => void;
  onRegenerateCode?: (code: string, language: string) => void;
  onDelete: (message: ChatMessage) => void;
}

function formatTimestamp(ts: number): string {
  return new Date(ts).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatModelLabel(model?: string, provider?: 'groq' | 'gemini'): string {
  if (provider === 'groq') {
    return model && model !== 'groq' ? `Groq · ${model}` : 'Groq';
  }
  if (model === 'gemini-4-hydrogen') return 'Gemini · MIR.AI Deep';
  if (model === 'gemini-3.1-flash-lite') return 'Gemini · MIR.AI Fast';
  if (model) return provider === 'gemini' ? `Gemini · ${model}` : model;
  return 'MIR.AI';
}

function formatRouteLabel(route?: TaskRouteKind): string | null {
  switch (route) {
    case 'web_search':
      return 'Web Search';
    case 'code_execution':
      return 'Verified Calculation';
    case 'coding':
      return 'Coding';
    case 'math':
      return 'Mathematics';
    case 'translation':
      return 'Translation';
    case 'document_analysis':
      return 'Document Analysis';
    case 'image_analysis':
      return 'Image Analysis';
    case 'image_generation':
      return 'Image Generation';
    case 'data_analysis':
      return 'Data Analysis';
    case 'pdf_generation':
      return 'PDF Creator';
    case 'docx_generation':
      return 'Word (DOCX) Creator';
    case 'xlsx_generation':
      return 'Excel (XLSX) Creator';
    case 'pptx_generation':
      return 'PowerPoint (PPTX) Creator';
    case 'writing':
      return 'Writing';
    case 'study':
      return 'Study';
    case 'creative':
      return 'Creative';
    default:
      return null;
  }
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function renderFileFormatIcon(format: GeneratedFileArtifact['format']) {
  switch (format) {
    case 'pdf':
      return <FileDown className="w-5 h-5 text-rose-500 shrink-0" />;
    case 'docx':
      return <FileType2 className="w-5 h-5 text-blue-500 shrink-0" />;
    case 'xlsx':
      return <FileSpreadsheet className="w-5 h-5 text-emerald-500 shrink-0" />;
    case 'pptx':
      return <Presentation className="w-5 h-5 text-orange-500 shrink-0" />;
  }
}

export const MessageItem: React.FC<MessageItemProps> = ({
  message,
  showTimestamps,
  isStreaming,
  isSpeaking,
  onCopy,
  onSpeakToggle,
  onRegenerate,
  onRetry,
  onEditResend,
  onExplainCode,
  onRegenerateCode,
  onDelete,
}) => {
  const [copied, setCopied] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(message.content);
  const [showDiagnostics, setShowDiagnostics] = useState(false);
  const [downloadingFileId, setDownloadingFileId] = useState<string | null>(null);
  const [downloadError, setDownloadError] = useState<string | null>(null);

  const isUser = message.role === 'user';
  const routeLabel = !isUser ? formatRouteLabel(message.routeUsed) : null;

  const handleCopyClick = () => {
    onCopy(message.content);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  const handleSaveEdit = () => {
    const trimmed = draft.trim();
    if (!trimmed || !onEditResend) return;
    setEditing(false);
    onEditResend(message, trimmed);
  };

  const handleDownloadImage = (dataUrl: string, index: number) => {
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = `mirai-image-${index + 1}.png`;
    a.click();
  };

  const handleDownloadFile = async (file: GeneratedFileArtifact) => {
    setDownloadingFileId(file.id);
    setDownloadError(null);
    try {
      await downloadGeneratedFileApi(file.downloadUrl, file.fileName);
    } catch (err) {
      setDownloadError(err instanceof Error ? err.message : 'Unable to download file.');
    } finally {
      setDownloadingFileId(null);
    }
  };

  return (
    <article className={`group py-4 ${isUser ? 'flex justify-end' : 'flex justify-start'}`}>
      <div
        className={`flex gap-3.5 max-w-full ${
          isUser ? 'flex-row-reverse max-w-[85%] sm:max-w-[78%]' : 'w-full'
        }`}
      >
        {!isUser && (
          <div className="shrink-0 mt-0.5">
            <MiraiLogo size={30} showWordmark={false} />
          </div>
        )}

        <div className={`min-w-0 ${isUser ? 'flex flex-col items-end' : 'flex-1'}`}>
          {/* Clean unboxed metadata row */}
          <div
            className={`flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400 mb-1.5 ${
              isUser ? 'justify-end' : 'justify-start'
            }`}
          >
            <span className="font-medium text-slate-700 dark:text-slate-300">
              {isUser ? 'You' : 'MIR.AI'}
            </span>
            {!isUser && (message.model || message.provider) && (
              <>
                <span aria-hidden="true">·</span>
                <span>{formatModelLabel(message.model, message.provider)}</span>
              </>
            )}
            {routeLabel && (
              <>
                <span aria-hidden="true">·</span>
                <span>{routeLabel}</span>
              </>
            )}
            {!isUser && message.usage?.totalTokens && (
              <>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">{message.usage.totalTokens} tokens</span>
              </>
            )}
            {showTimestamps && (
              <>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">{formatTimestamp(message.createdAt)}</span>
              </>
            )}
          </div>

          {/* User Attachments */}
          {message.attachments && message.attachments.length > 0 && (
            <div
              className={`flex flex-wrap gap-2 mb-2 ${
                isUser ? 'justify-end' : 'justify-start'
              }`}
            >
              {message.attachments.map((att) =>
                att.kind === 'image' && att.previewUrl ? (
                  <div
                    key={att.id}
                    className="overflow-hidden rounded-xl border border-slate-200 dark:border-white/10 bg-slate-100 dark:bg-slate-900 max-w-[220px]"
                  >
                    <img
                      src={att.previewUrl}
                      alt={att.name}
                      referrerPolicy="no-referrer"
                      className="max-h-44 w-auto object-cover"
                    />
                    <div className="px-2.5 py-1 text-[11px] text-slate-600 dark:text-slate-400 truncate">
                      {att.name}
                    </div>
                  </div>
                ) : (
                  <div
                    key={att.id}
                    className="inline-flex items-center gap-2 px-3 py-2 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-slate-900/80 text-xs text-slate-700 dark:text-slate-300"
                  >
                    <FileText className="w-4 h-4 text-indigo-500 shrink-0" />
                    <span className="truncate max-w-[180px]">{att.name}</span>
                  </div>
                )
              )}
            </div>
          )}

          {/* Message Body */}
          {editing ? (
            <div className="w-full min-w-[280px] sm:min-w-[420px] rounded-2xl border border-indigo-500/40 bg-white dark:bg-slate-900 p-3">
              <textarea
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                rows={3}
                className="w-full bg-transparent text-sm text-slate-900 dark:text-slate-100 focus:outline-none resize-y"
                aria-label="Edit message"
              />
              <div className="flex items-center justify-end gap-2 mt-2">
                <button
                  type="button"
                  onClick={() => {
                    setEditing(false);
                    setDraft(message.content);
                  }}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/10 whitespace-nowrap shrink-0"
                >
                  <X className="w-3.5 h-3.5" />
                  <span>Cancel</span>
                </button>
                <button
                  type="button"
                  onClick={handleSaveEdit}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-medium bg-indigo-600 text-white hover:bg-indigo-500 whitespace-nowrap shrink-0"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>Save & Resend</span>
                </button>
              </div>
            </div>
          ) : isUser ? (
            <div className="rounded-2xl px-4 py-3 bg-indigo-600 text-white text-[15px] leading-relaxed whitespace-pre-wrap break-words">
              {message.content}
            </div>
          ) : (
            <div
              className={`rounded-2xl px-4 py-3.5 border text-[15px] leading-[1.65] ${
                message.isError
                  ? 'border-red-500/30 bg-red-500/10 text-red-700 dark:text-red-300'
                  : 'border-slate-200 dark:border-white/10 bg-white dark:bg-[#0D1322] text-slate-800 dark:text-slate-100'
              }`}
            >
              {isStreaming && !message.content ? (
                <MiraiThinkingIndicator label={message.statusText || 'MIR.AI is thinking'} />
              ) : (
                <>
                  <div className="prose-mirai max-w-none break-words">
                    <ReactMarkdown
                      remarkPlugins={[remarkGfm]}
                      components={{
                        h1: ({ children }) => (
                          <h1 className="font-display text-xl font-semibold mt-4 mb-2 first:mt-0 text-slate-900 dark:text-white">
                            {children}
                          </h1>
                        ),
                        h2: ({ children }) => (
                          <h2 className="font-display text-lg font-semibold mt-4 mb-2 first:mt-0 text-slate-900 dark:text-white">
                            {children}
                          </h2>
                        ),
                        h3: ({ children }) => (
                          <h3 className="font-display text-base font-semibold mt-3 mb-1.5 first:mt-0 text-slate-900 dark:text-white">
                            {children}
                          </h3>
                        ),
                        p: ({ children }) => <p className="mb-3 last:mb-0">{children}</p>,
                        ul: ({ children }) => (
                          <ul className="list-disc pl-5 mb-3 space-y-1.5">{children}</ul>
                        ),
                        ol: ({ children }) => (
                          <ol className="list-decimal pl-5 mb-3 space-y-1.5">{children}</ol>
                        ),
                        li: ({ children }) => <li className="leading-relaxed">{children}</li>,
                        blockquote: ({ children }) => (
                          <blockquote className="my-3 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-white/[0.03] px-4 py-2.5 text-slate-600 dark:text-slate-300">
                            {children}
                          </blockquote>
                        ),
                        a: ({ href, children }) => {
                          const safeHref =
                            href && (href.startsWith('http://') || href.startsWith('https://'))
                              ? href
                              : undefined;
                          return (
                            <a
                              href={safeHref}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-indigo-500 dark:text-indigo-400 underline underline-offset-2 hover:text-indigo-400"
                            >
                              {children}
                            </a>
                          );
                        },
                        table: ({ children }) => (
                          <div className="my-3 overflow-x-auto rounded-xl border border-slate-200 dark:border-white/10">
                            <table className="w-full text-sm text-left border-collapse">
                              {children}
                            </table>
                          </div>
                        ),
                        thead: ({ children }) => (
                          <thead className="bg-slate-100 dark:bg-white/5 text-slate-700 dark:text-slate-200">
                            {children}
                          </thead>
                        ),
                        th: ({ children }) => (
                          <th className="px-3.5 py-2 font-semibold border-b border-slate-200 dark:border-white/10">
                            {children}
                          </th>
                        ),
                        td: ({ children }) => (
                          <td className="px-3.5 py-2 border-b border-slate-100 dark:border-white/5 tabular-nums">
                            {children}
                          </td>
                        ),
                        code: ({ className, children }) => {
                          const match = /language-([^\s]+)/.exec(className || '');
                          const codeString = String(children).replace(/\n$/, '');
                          const isBlock = Boolean(match) || codeString.includes('\n');
                          if (isBlock) {
                            return (
                              <CodeBlock
                                language={match?.[1]}
                                code={codeString}
                                onExplainCode={onExplainCode}
                                onRegenerateCode={onRegenerateCode}
                              />
                            );
                          }
                          return (
                            <code className="font-mono text-[13px] px-1.5 py-0.5 rounded-md bg-slate-100 dark:bg-white/10 text-indigo-600 dark:text-indigo-300">
                              {children}
                            </code>
                          );
                        },
                      }}
                    >
                      {message.content}
                    </ReactMarkdown>
                    {isStreaming && (
                      <span
                        className="inline-block w-2 h-4 ml-1 align-middle bg-indigo-400 animate-pulse"
                        aria-hidden="true"
                      />
                    )}
                  </div>

                  {/* Generated Images Gallery (only when real image data returned) */}
                  {message.generatedImages && message.generatedImages.length > 0 && (
                    <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {message.generatedImages.map((img, idx) => (
                        <div
                          key={img.id}
                          className="overflow-hidden rounded-xl border border-slate-200 dark:border-white/10 bg-slate-950"
                        >
                          <img
                            src={img.dataUrl}
                            alt={img.prompt}
                            referrerPolicy="no-referrer"
                            className="w-full h-auto object-cover"
                          />
                          <div className="flex items-center justify-between gap-2 px-3 py-2 border-t border-white/10 text-xs text-slate-300">
                            <span className="truncate">
                              {img.provider ? `${img.provider} · ` : ''}
                              {img.aspectRatio}
                              {img.style && img.style !== 'auto' ? ` · ${img.style}` : ''}
                            </span>
                            <div className="flex items-center gap-1.5 shrink-0">
                              {onRegenerate && (
                                <button
                                  type="button"
                                  onClick={() => onRegenerate(message)}
                                  className="inline-flex items-center gap-1 px-2 py-1 rounded hover:bg-white/10 text-slate-200 whitespace-nowrap"
                                >
                                  <RotateCcw className="w-3.5 h-3.5" />
                                  <span>Regenerate</span>
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => handleDownloadImage(img.dataUrl, idx)}
                                className="inline-flex items-center gap-1 px-2 py-1 rounded hover:bg-white/10 text-white whitespace-nowrap"
                              >
                                <Download className="w-3.5 h-3.5" />
                                <span>Download</span>
                              </button>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Downloadable Generated Documents (PDF, DOCX, XLSX, PPTX) */}
                  {message.generatedFiles && message.generatedFiles.length > 0 && (
                    <div className="mt-4 space-y-2.5">
                      {message.generatedFiles.map((file) => {
                        const isDownloading = downloadingFileId === file.id;
                        return (
                          <div
                            key={file.id}
                            className="rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50/80 dark:bg-white/[0.03] p-3.5 space-y-2.5"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-3">
                              <div className="flex items-center gap-3 min-w-0">
                                <div className="w-10 h-10 rounded-xl bg-white dark:bg-white/[0.06] border border-slate-200 dark:border-white/10 flex items-center justify-center shrink-0">
                                  {renderFileFormatIcon(file.format)}
                                </div>
                                <div className="min-w-0">
                                  <div className="flex items-center gap-2">
                                    <span className="font-display text-sm font-semibold text-slate-900 dark:text-white truncate">
                                      {file.title}
                                    </span>
                                    <span className="px-1.5 py-0.5 rounded bg-indigo-500/12 text-indigo-600 dark:text-indigo-300 text-[10px] font-mono font-semibold uppercase shrink-0">
                                      {file.format}
                                    </span>
                                  </div>
                                  <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate tabular-nums">
                                    {file.fileName} · {formatFileSize(file.sizeBytes)}
                                  </div>
                                </div>
                              </div>

                              <div className="flex items-center gap-2 shrink-0">
                                {onRegenerate && (
                                  <button
                                    type="button"
                                    onClick={() => onRegenerate(message)}
                                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-white/10 hover:bg-slate-200/60 dark:hover:bg-white/10 text-xs font-medium"
                                  >
                                    <RotateCcw className="w-3.5 h-3.5" />
                                    <span>Regenerate</span>
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => void handleDownloadFile(file)}
                                  disabled={isDownloading}
                                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-xs font-semibold transition-colors"
                                >
                                  {isDownloading ? (
                                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                  ) : (
                                    <Download className="w-3.5 h-3.5" />
                                  )}
                                  <span>{isDownloading ? 'Downloading...' : 'Download'}</span>
                                </button>
                              </div>
                            </div>

                            {file.summary && (
                              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                                {file.summary}
                              </p>
                            )}

                            {file.previewOutline && file.previewOutline.length > 0 && (
                              <ul className="grid grid-cols-1 sm:grid-cols-2 gap-1 text-[11px] text-slate-600 dark:text-slate-400 pt-1">
                                {file.previewOutline.slice(0, 8).map((item, idx) => (
                                  <li key={idx} className="truncate">
                                    • {item}
                                  </li>
                                ))}
                              </ul>
                            )}
                          </div>
                        );
                      })}
                      {downloadError && (
                        <div className="text-xs text-red-600 dark:text-red-400">{downloadError}</div>
                      )}
                    </div>
                  )}

                  {/* Interactive Data Charts & Computed Statistics */}
                  {message.chartData && message.chartData.length > 0 && (
                    <div className="space-y-3">
                      {message.chartData.map((dataset) => (
                        <DataChartCard key={dataset.id} dataset={dataset} />
                      ))}
                    </div>
                  )}

                  {/* Verified Python Code Execution Panel */}
                  {message.execution && (
                    <div className="mt-4 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-950 text-slate-100 overflow-hidden text-xs font-mono">
                      <div className="flex items-center justify-between px-3.5 py-2 border-b border-white/10 bg-slate-900">
                        <span className="inline-flex items-center gap-1.5 text-emerald-400">
                          <Terminal className="w-3.5 h-3.5" />
                          <span>Verified Python Execution</span>
                        </span>
                        <span className="text-slate-400 tabular-nums">
                          {message.execution.outcome === 'OUTCOME_OK'
                            ? 'Success'
                            : message.execution.outcome}
                          {typeof message.execution.durationMs === 'number'
                            ? ` · ${message.execution.durationMs}ms`
                            : ''}
                        </span>
                      </div>
                      {message.execution.code && (
                        <pre className="p-3 text-slate-300 border-b border-white/10 overflow-x-auto">
                          {message.execution.code}
                        </pre>
                      )}
                      <pre className="p-3 text-emerald-300 whitespace-pre-wrap overflow-x-auto">
                        {message.execution.output}
                      </pre>
                    </div>
                  )}

                  {/* Google Search Grounding Sources */}
                  {message.sources && message.sources.length > 0 && (
                    <div className="mt-4 pt-3 border-t border-slate-200 dark:border-white/10">
                      <div className="text-xs font-semibold text-slate-600 dark:text-slate-300 mb-2">
                        Sources
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {message.sources.map((src) => (
                          <a
                            key={src.uri}
                            href={src.uri}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-white/[0.03] hover:border-indigo-500/50 text-xs transition-colors"
                          >
                            <span className="truncate font-medium text-slate-700 dark:text-slate-200">
                              {src.title}
                            </span>
                            <ExternalLink className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
                          </a>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Retry Action & Developer Diagnostics for Errors */}
                  {message.isError && (
                    <div className="mt-3 pt-2.5 border-t border-red-500/20 flex flex-col gap-2">
                      {onRetry && (
                        <div>
                          <button
                            type="button"
                            onClick={() => onRetry(message)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-red-600 text-white hover:bg-red-500 transition-colors"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                            <span>Retry</span>
                          </button>
                        </div>
                      )}
                      {message.diagnostics && (
                        <div>
                          <button
                            type="button"
                            onClick={() => setShowDiagnostics((prev) => !prev)}
                            className="inline-flex items-center gap-1 text-[11px] font-medium text-red-600 dark:text-red-300 hover:underline"
                          >
                            {showDiagnostics ? (
                              <ChevronUp className="w-3.5 h-3.5" />
                            ) : (
                              <ChevronDown className="w-3.5 h-3.5" />
                            )}
                            <span>Developer Diagnostics</span>
                          </button>
                          {showDiagnostics && (
                            <pre className="mt-1.5 p-2.5 rounded-lg bg-black/20 font-mono text-[11px] whitespace-pre-wrap break-all">
                              {message.diagnostics}
                            </pre>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          {/* Action buttons */}
          {!isStreaming && !editing && (
            <div
              className={`flex items-center gap-1 mt-1.5 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 focus-within:opacity-100 transition-opacity ${
                isUser ? 'justify-end' : 'justify-start'
              }`}
            >
              <button
                type="button"
                onClick={handleCopyClick}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-xs text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/70 dark:hover:bg-white/10 transition-colors"
                title="Copy message"
                aria-label="Copy message"
              >
                {copied ? (
                  <Check className="w-3.5 h-3.5 text-emerald-500" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
                <span>{copied ? 'Copied' : 'Copy'}</span>
              </button>

              {!isUser && !message.isError && (
                <button
                  type="button"
                  onClick={() => onSpeakToggle(message)}
                  className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-xs transition-colors ${
                    isSpeaking
                      ? 'text-indigo-500 dark:text-indigo-400 bg-indigo-500/10'
                      : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/70 dark:hover:bg-white/10'
                  }`}
                  title={isSpeaking ? 'Stop audio' : 'Read aloud'}
                  aria-label={isSpeaking ? 'Stop audio' : 'Read aloud'}
                >
                  {isSpeaking ? (
                    <Square className="w-3.5 h-3.5 fill-current" />
                  ) : (
                    <Volume2 className="w-3.5 h-3.5" />
                  )}
                  <span>{isSpeaking ? 'Stop' : 'Listen'}</span>
                </button>
              )}

              {!isUser && !message.isError && onRegenerate && (
                <button
                  type="button"
                  onClick={() => onRegenerate(message)}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-xs text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/70 dark:hover:bg-white/10 transition-colors"
                  title="Regenerate response"
                  aria-label="Regenerate response"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Regenerate</span>
                </button>
              )}

              {isUser && onEditResend && (
                <button
                  type="button"
                  onClick={() => {
                    setDraft(message.content);
                    setEditing(true);
                  }}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-xs text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/70 dark:hover:bg-white/10 transition-colors"
                  title="Edit and resend"
                  aria-label="Edit and resend"
                >
                  <Pencil className="w-3.5 h-3.5" />
                  <span>Edit</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => onDelete(message)}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-xs text-slate-500 dark:text-slate-400 hover:text-red-500 hover:bg-red-500/10 transition-colors"
                title="Delete message"
                aria-label="Delete message"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>
      </div>
    </article>
  );
};
