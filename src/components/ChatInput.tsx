import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowUp,
  Compass,
  Eraser,
  FileText,
  Globe,
  ImagePlus,
  Mic,
  MicOff,
  Paperclip,
  Sparkles,
  Square,
  X,
} from 'lucide-react';
import type { UIStrings } from '../constants/i18n';
import { IMAGE_ASPECT_RATIOS, IMAGE_STYLE_OPTIONS } from '../constants/modes';
import { startVoiceRecognition, type SpeechRecognitionHandle } from '../services/voiceService';
import type {
  AIModeId,
  ImageAspectRatio,
  ImageStylePreset,
  MessageAttachment,
  UILanguage,
} from '../types/mirai';

interface ChatInputProps {
  strings: UIStrings;
  language: UILanguage;
  activeMode?: AIModeId;
  imageStyle?: ImageStylePreset;
  imageAspectRatio?: ImageAspectRatio;
  onImageStyleChange?: (style: ImageStylePreset) => void;
  onImageAspectRatioChange?: (ratio: ImageAspectRatio) => void;
  onOpenImageStudio?: () => void;
  sendOnEnter: boolean;
  isGenerating: boolean;
  webSearchEnabled: boolean;
  onToggleWebSearch: () => void;
  onOpenTools: () => void;
  voiceConversationMode: boolean;
  onSend: (text: string, attachments: MessageAttachment[]) => void;
  onStop: () => void;
  onNotifyError: (msg: string) => void;
}

const MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024;
const MAX_ATTACHMENTS = 4;

const TEXT_EXTENSIONS = new Set([
  '.txt',
  '.md',
  '.csv',
  '.json',
  '.py',
  '.js',
  '.ts',
  '.tsx',
  '.jsx',
  '.html',
  '.css',
  '.java',
  '.cpp',
  '.c',
  '.h',
  '.sql',
  '.xml',
  '.yaml',
  '.yml',
]);

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIndex = result.indexOf(',');
      resolve(commaIndex >= 0 ? result.slice(commaIndex + 1) : result);
    };
    reader.onerror = () => reject(new Error(`Unable to read ${file.name}`));
    reader.readAsDataURL(file);
  });
}

function classifyFile(file: File): MessageAttachment['kind'] | null {
  const mime = file.type.toLowerCase();
  const lowerName = file.name.toLowerCase();

  if (mime.startsWith('image/')) {
    if (['image/png', 'image/jpeg', 'image/jpg', 'image/webp', 'image/gif'].includes(mime)) {
      return 'image';
    }
    return null;
  }

  if (mime === 'application/pdf' || lowerName.endsWith('.pdf')) {
    return 'pdf';
  }

  if (
    mime === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
    lowerName.endsWith('.docx')
  ) {
    return 'document';
  }

  if (
    mime === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' ||
    lowerName.endsWith('.xlsx')
  ) {
    return 'spreadsheet';
  }

  if (mime.startsWith('text/') || TEXT_EXTENSIONS.has(lowerName.slice(lowerName.lastIndexOf('.')))) {
    return 'text';
  }

  return null;
}

export const ChatInput: React.FC<ChatInputProps> = ({
  strings,
  language,
  activeMode,
  imageStyle = 'auto',
  imageAspectRatio = '1:1',
  onImageStyleChange,
  onImageAspectRatioChange,
  onOpenImageStudio,
  sendOnEnter,
  isGenerating,
  webSearchEnabled,
  onToggleWebSearch,
  onOpenTools,
  voiceConversationMode,
  onSend,
  onStop,
  onNotifyError,
}) => {
  const [text, setText] = useState('');
  const [attachments, setAttachments] = useState<MessageAttachment[]>([]);
  const [isListening, setIsListening] = useState(false);

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const docInputRef = useRef<HTMLInputElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const recognitionRef = useRef<SpeechRecognitionHandle | null>(null);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 180)}px`;
  }, [text]);

  useEffect(() => {
    return () => {
      recognitionRef.current?.stop();
    };
  }, []);

  const handleFilesSelected = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const incoming = Array.from(files);

    if (attachments.length + incoming.length > MAX_ATTACHMENTS) {
      onNotifyError(`You can attach up to ${MAX_ATTACHMENTS} files per message.`);
      return;
    }

    const nextItems: MessageAttachment[] = [];
    for (const file of incoming) {
      if (file.size > MAX_FILE_SIZE_BYTES) {
        onNotifyError(`"${file.name}" exceeds the 10 MB file size limit.`);
        continue;
      }
      const kind = classifyFile(file);
      if (!kind) {
        onNotifyError(
          `Unsupported file format: "${file.name}". Supported: Images, PDF, DOCX, XLSX, TXT, MD, CSV, JSON, and code files.`
        );
        continue;
      }

      try {
        const base64 = await readFileAsBase64(file);
        const previewUrl =
          kind === 'image' ? `data:${file.type || 'image/png'};base64,${base64}` : undefined;

        nextItems.push({
          id: crypto.randomUUID(),
          name: file.name,
          mimeType: file.type || (kind === 'text' ? 'text/plain' : 'application/octet-stream'),
          size: file.size,
          kind,
          dataBase64: base64,
          previewUrl,
        });
      } catch {
        onNotifyError(`Could not read "${file.name}". Please try another file.`);
      }
    }

    if (nextItems.length > 0) {
      setAttachments((prev) => [...prev, ...nextItems]);
    }
  };

  const handleVoiceToggle = () => {
    if (isListening) {
      recognitionRef.current?.stop();
      setIsListening(false);
      return;
    }

    const handle = startVoiceRecognition({
      language,
      onTranscript: (transcript) => {
        if (voiceConversationMode) {
          onSend(transcript, []);
        } else {
          setText((prev) => (prev ? `${prev.trim()} ${transcript}` : transcript));
        }
      },
      onError: (msg) => {
        setIsListening(false);
        onNotifyError(msg);
      },
      onEnd: () => {
        setIsListening(false);
      },
    });

    if (handle) {
      recognitionRef.current = handle;
      setIsListening(true);
    }
  };

  const handleSubmit = () => {
    if (isGenerating) return;
    const trimmed = text.trim();
    if (!trimmed && attachments.length === 0) return;

    onSend(trimmed, attachments);
    setText('');
    setAttachments([]);
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto';
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (sendOnEnter && e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSubmit();
    }
  };

  const canSend = (text.trim().length > 0 || attachments.length > 0) && !isGenerating;

  return (
    <div className="w-full max-w-4xl mx-auto px-4 pb-4 pt-2">
      <div className="rounded-2xl border border-slate-200 dark:border-white/12 bg-white dark:bg-[#0D1322] shadow-sm focus-within:border-indigo-500/70 transition-colors">
        {/* Attachments Preview Strip */}
        {attachments.length > 0 && (
          <div className="flex flex-wrap gap-2 px-4 pt-3">
            {attachments.map((att) => (
              <div
                key={att.id}
                className="relative group flex items-center gap-2 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-white/[0.04] px-2.5 py-1.5 text-xs"
              >
                {att.kind === 'image' && att.previewUrl ? (
                  <img
                    src={att.previewUrl}
                    alt={att.name}
                    referrerPolicy="no-referrer"
                    className="w-8 h-8 rounded-lg object-cover"
                  />
                ) : (
                  <FileText className="w-4 h-4 text-indigo-500 shrink-0" />
                )}
                <span className="max-w-[140px] truncate text-slate-700 dark:text-slate-200">
                  {att.name}
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setAttachments((prev) => prev.filter((item) => item.id !== att.id))
                  }
                  className="p-0.5 rounded-full text-slate-400 hover:text-red-500"
                  aria-label={`Remove ${att.name}`}
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}

        {/* Image Options Strip when Image Generator mode is active */}
        {activeMode === 'image' && (
          <div className="flex flex-wrap items-center justify-between gap-2 px-4 pt-3 pb-1 border-b border-slate-100 dark:border-white/5 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={imageStyle}
                onChange={(e) => onImageStyleChange?.(e.target.value as ImageStylePreset)}
                aria-label="Image style preset"
                className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-[#111827] text-xs font-medium focus:outline-none focus:border-indigo-500"
              >
                {IMAGE_STYLE_OPTIONS.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label}
                  </option>
                ))}
              </select>
              <select
                value={imageAspectRatio}
                onChange={(e) => onImageAspectRatioChange?.(e.target.value as ImageAspectRatio)}
                aria-label="Image aspect ratio"
                className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-[#111827] text-xs font-medium focus:outline-none focus:border-indigo-500"
              >
                {IMAGE_ASPECT_RATIOS.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </div>
            {onOpenImageStudio && (
              <button
                type="button"
                onClick={onOpenImageStudio}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-500/12 text-indigo-600 dark:text-indigo-300 hover:bg-indigo-500/20 font-medium"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>Open Image Studio</span>
              </button>
            )}
          </div>
        )}

        {/* Textarea */}
        <div className="px-4 pt-3 pb-2">
          <textarea
            ref={textareaRef}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={handleKeyDown}
            rows={1}
            placeholder={strings.inputPlaceholder}
            className="w-full max-h-[180px] resize-none bg-transparent text-[15px] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none leading-relaxed"
            aria-label="Message MIR.AI"
          />
        </div>

        {/* Bottom Controls */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-3 pb-2.5 pt-1">
          <div className="flex flex-wrap items-center gap-1">
            <input
              ref={docInputRef}
              type="file"
              multiple
              accept=".pdf,.docx,.xlsx,.txt,.md,.csv,.json,.py,.js,.ts,.tsx,.jsx,.html,.css,.java,.cpp,.c,.sql,.xml,.yaml,.yml"
              className="hidden"
              onChange={(e) => {
                void handleFilesSelected(e.target.files);
                e.target.value = '';
              }}
            />
            <input
              ref={imageInputRef}
              type="file"
              multiple
              accept="image/png,image/jpeg,image/webp,image/gif"
              className="hidden"
              onChange={(e) => {
                void handleFilesSelected(e.target.files);
                e.target.value = '';
              }}
            />

            <button
              type="button"
              onClick={onToggleWebSearch}
              className={`inline-flex items-center gap-1.5 px-2.5 py-2 rounded-xl text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                webSearchEnabled
                  ? 'bg-sky-500/15 text-sky-600 dark:text-sky-300'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-white/[0.06]'
              }`}
              title="Toggle Google Search Grounding"
              aria-pressed={webSearchEnabled}
            >
              <Globe className="w-4 h-4" />
              <span className="hidden sm:inline">Search Web</span>
            </button>

            <button
              type="button"
              onClick={onOpenTools}
              className="inline-flex items-center gap-1.5 px-2.5 py-2 rounded-xl text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-white/[0.06] transition-colors whitespace-nowrap shrink-0"
              title="Open AI Tools"
            >
              <Compass className="w-4 h-4" />
              <span className="hidden md:inline">Tools</span>
            </button>

            <button
              type="button"
              onClick={() => docInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-2.5 py-2 rounded-xl text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-white/[0.06] transition-colors whitespace-nowrap shrink-0"
              title={strings.attachFile}
              aria-label={strings.attachFile}
            >
              <Paperclip className="w-4 h-4" />
              <span className="hidden lg:inline">{strings.attachFile}</span>
            </button>

            <button
              type="button"
              onClick={() => imageInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-2.5 py-2 rounded-xl text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-white/[0.06] transition-colors whitespace-nowrap shrink-0"
              title={strings.uploadImage}
              aria-label={strings.uploadImage}
            >
              <ImagePlus className="w-4 h-4" />
              <span className="hidden lg:inline">{strings.uploadImage}</span>
            </button>

            <button
              type="button"
              onClick={handleVoiceToggle}
              className={`inline-flex items-center gap-1.5 px-2.5 py-2 rounded-xl text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                isListening
                  ? 'bg-red-500/15 text-red-500'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-white/[0.06]'
              }`}
              title={isListening ? strings.stopVoice : strings.voiceInput}
              aria-label={isListening ? strings.stopVoice : strings.voiceInput}
            >
              {isListening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
              <span className="hidden sm:inline">
                {isListening ? strings.stopVoice : strings.voiceInput}
              </span>
            </button>

            {(text.length > 0 || attachments.length > 0) && (
              <button
                type="button"
                onClick={() => {
                  setText('');
                  setAttachments([]);
                }}
                className="inline-flex items-center gap-1 px-2.5 py-2 rounded-xl text-xs font-medium text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-white/[0.06] transition-colors whitespace-nowrap shrink-0"
                title={strings.clearInput}
                aria-label={strings.clearInput}
              >
                <Eraser className="w-4 h-4" />
              </button>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {isGenerating ? (
              <button
                type="button"
                onClick={onStop}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-red-600 hover:bg-red-500 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
              >
                <Square className="w-3.5 h-3.5 fill-current" />
                <span>{strings.stop}</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={handleSubmit}
                disabled={!canSend}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 disabled:cursor-not-allowed text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
                aria-label={strings.send}
              >
                <ArrowUp className="w-4 h-4" />
                <span>{strings.send}</span>
              </button>
            )}
          </div>
        </div>
      </div>

      <p className="mt-2 text-center text-[11px] text-slate-500 dark:text-slate-400">
        {strings.mainSlogan} · {strings.secondarySlogan}
      </p>
    </div>
  );
};
