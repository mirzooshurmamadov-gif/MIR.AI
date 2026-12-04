import React from 'react';
import {
  BarChart3,
  BookOpen,
  Briefcase,
  Calculator,
  Code2,
  Compass,
  Eye,
  FileDown,
  FileSpreadsheet,
  FileText,
  FileType2,
  Globe,
  Image as ImageIcon,
  Languages,
  Mic,
  PenTool,
  Presentation,
  Sparkles,
  X,
} from 'lucide-react';
import { AI_MODES } from '../constants/modes';
import type { AIModeId } from '../types/mirai';

interface ExploreModesModalProps {
  isOpen: boolean;
  activeMode: AIModeId;
  imageGenEnabled: boolean;
  voiceConversationMode: boolean;
  onToggleVoiceMode: () => void;
  onOpenImageStudio: () => void;
  onClose: () => void;
  onStartMode: (mode: AIModeId, starterPrompt?: string) => void;
}

const MODE_ICON_MAP: Record<AIModeId, React.ReactNode> = {
  general: <Compass className="w-5 h-5 text-indigo-500" />,
  study: <BookOpen className="w-5 h-5 text-sky-500" />,
  coding: <Code2 className="w-5 h-5 text-violet-500" />,
  writing: <PenTool className="w-5 h-5 text-blue-500" />,
  translator: <Languages className="w-5 h-5 text-emerald-500" />,
  math: <Calculator className="w-5 h-5 text-amber-500" />,
  creative: <Sparkles className="w-5 h-5 text-purple-500" />,
  business: <Briefcase className="w-5 h-5 text-indigo-400" />,
  data: <BarChart3 className="w-5 h-5 text-cyan-500" />,
  document: <FileText className="w-5 h-5 text-sky-400" />,
  image: <ImageIcon className="w-5 h-5 text-pink-500" />,
  vision: <Eye className="w-5 h-5 text-teal-500" />,
  search: <Globe className="w-5 h-5 text-emerald-400" />,
  pdf: <FileDown className="w-5 h-5 text-rose-500" />,
  docx: <FileType2 className="w-5 h-5 text-blue-600" />,
  xlsx: <FileSpreadsheet className="w-5 h-5 text-emerald-600" />,
  pptx: <Presentation className="w-5 h-5 text-orange-500" />,
};

export const ExploreModesModal: React.FC<ExploreModesModalProps> = ({
  isOpen,
  activeMode,
  imageGenEnabled,
  voiceConversationMode,
  onToggleVoiceMode,
  onOpenImageStudio,
  onClose,
  onStartMode,
}) => {
  if (!isOpen) return null;

  const featuredModes = AI_MODES.filter((m) => m.featuredInTools);
  const assistantModes = AI_MODES.filter((m) => !m.featuredInTools);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/65 backdrop-blur-xs">
      <div
        className="w-full max-w-5xl max-h-[90vh] flex flex-col rounded-2xl border border-slate-200 dark:border-white/12 bg-white dark:bg-[#0B1120] text-slate-900 dark:text-slate-100 shadow-2xl overflow-hidden"
        role="dialog"
        aria-modal="true"
        aria-labelledby="explore-modes-title"
      >
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-white/10">
          <div>
            <h2 id="explore-modes-title" className="font-display text-lg font-semibold">
              MIR.AI Tools &amp; Modes
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              14 multimodal AI tools plus specialized study, writing, creative, and business assistants.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-white/10"
            aria-label="Close AI Tools"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 overflow-y-auto space-y-6">
          {/* 14 Featured Multimodal Tools */}
          <div>
            <h3 className="font-display text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-3">
              Core AI Tools
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
              {featuredModes.map((mode) => {
                const selected = mode.id === activeMode;
                const showImageSetupHint = mode.id === 'image' && !imageGenEnabled;

                return (
                  <div
                    key={mode.id}
                    className={`flex flex-col justify-between p-4 rounded-2xl border transition-colors ${
                      selected
                        ? 'border-indigo-500 bg-indigo-500/8'
                        : 'border-slate-200 dark:border-white/10 bg-slate-50/70 dark:bg-white/[0.02]'
                    }`}
                  >
                    <div>
                      <div className="flex items-center gap-2.5 mb-2">
                        <div className="w-9 h-9 rounded-xl bg-white dark:bg-white/[0.05] border border-slate-200 dark:border-white/10 flex items-center justify-center shrink-0">
                          {MODE_ICON_MAP[mode.id]}
                        </div>
                        <h4 className="font-display text-sm font-semibold">{mode.name}</h4>
                      </div>
                      <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed mb-3">
                        {mode.shortDesc}
                      </p>
                      {showImageSetupHint && (
                        <p className="text-[11px] text-amber-600 dark:text-amber-300 mb-3">
                          Selected image provider needs credentials, or switch back to Auto (Free-First) in Image Studio.
                        </p>
                      )}
                    </div>

                    <div className="flex items-center gap-2">
                      {mode.id === 'image' ? (
                        <button
                          type="button"
                          onClick={() => {
                            onClose();
                            onOpenImageStudio();
                          }}
                          className="flex-1 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-medium transition-colors whitespace-nowrap"
                        >
                          Open Studio
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            onStartMode(mode.id);
                            onClose();
                          }}
                          className="flex-1 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-medium transition-colors whitespace-nowrap"
                        >
                          Use Tool
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          onStartMode(mode.id, mode.starterPrompt);
                          onClose();
                        }}
                        className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-white/10 hover:bg-slate-200/70 dark:hover:bg-white/10 text-xs font-medium transition-colors whitespace-nowrap"
                      >
                        Try
                      </button>
                    </div>
                  </div>
                );
              })}

              {/* Tool #14: Voice Assistant */}
              <div
                className={`flex flex-col justify-between p-4 rounded-2xl border transition-colors ${
                  voiceConversationMode
                    ? 'border-indigo-500 bg-indigo-500/8'
                    : 'border-slate-200 dark:border-white/10 bg-slate-50/70 dark:bg-white/[0.02]'
                }`}
              >
                <div>
                  <div className="flex items-center gap-2.5 mb-2">
                    <div className="w-9 h-9 rounded-xl bg-white dark:bg-white/[0.05] border border-slate-200 dark:border-white/10 flex items-center justify-center shrink-0">
                      <Mic className="w-5 h-5 text-indigo-500" />
                    </div>
                    <h4 className="font-display text-sm font-semibold">Voice Assistant</h4>
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed mb-4">
                    Speech-to-text microphone input paired with configurable spoken MIR.AI responses.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    onToggleVoiceMode();
                    onClose();
                  }}
                  className={`w-full px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                    voiceConversationMode
                      ? 'bg-emerald-600 hover:bg-emerald-500 text-white'
                      : 'bg-indigo-600 hover:bg-indigo-500 text-white'
                  }`}
                >
                  {voiceConversationMode ? 'Voice Mode Active (Turn Off)' : 'Enable Voice Mode'}
                </button>
              </div>
            </div>
          </div>

          {/* Specialized Subject Modes */}
          <div>
            <h3 className="font-display text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-3">
              Specialized Assistants
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {assistantModes.map((mode) => {
                const selected = mode.id === activeMode;
                return (
                  <div
                    key={mode.id}
                    className={`flex flex-col justify-between p-3.5 rounded-2xl border transition-colors ${
                      selected
                        ? 'border-indigo-500 bg-indigo-500/8'
                        : 'border-slate-200 dark:border-white/10 bg-slate-50/70 dark:bg-white/[0.02]'
                    }`}
                  >
                    <div>
                      <div className="flex items-center gap-2 mb-1.5">
                        <div className="w-8 h-8 rounded-lg bg-white dark:bg-white/[0.05] border border-slate-200 dark:border-white/10 flex items-center justify-center shrink-0">
                          {MODE_ICON_MAP[mode.id]}
                        </div>
                        <h4 className="font-display text-xs font-semibold">{mode.name}</h4>
                      </div>
                      <p className="text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed mb-3">
                        {mode.shortDesc}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          onStartMode(mode.id);
                          onClose();
                        }}
                        className="flex-1 px-2.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-[11px] font-medium whitespace-nowrap"
                      >
                        Select
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          onStartMode(mode.id, mode.starterPrompt);
                          onClose();
                        }}
                        className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-white/10 hover:bg-slate-200/70 dark:hover:bg-white/10 text-[11px] font-medium whitespace-nowrap"
                      >
                        Try
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
