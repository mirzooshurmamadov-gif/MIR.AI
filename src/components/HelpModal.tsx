import React from 'react';
import { FileText, Keyboard, Languages, Mic, ShieldCheck, X } from 'lucide-react';

interface HelpModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const HelpModal: React.FC<HelpModalProps> = ({ isOpen, onClose }) => {
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/65 backdrop-blur-xs">
      <div
        className="w-full max-w-xl max-h-[85vh] flex flex-col rounded-2xl border border-slate-200 dark:border-white/12 bg-white dark:bg-[#0B1120] text-slate-900 dark:text-slate-100 shadow-2xl overflow-hidden"
        role="dialog"
        aria-modal="true"
        aria-labelledby="help-title"
      >
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-white/10">
          <h2 id="help-title" className="font-display text-lg font-semibold">
            Help & Support
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-white/10"
            aria-label="Close help"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 overflow-y-auto space-y-5 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
          <div className="flex items-start gap-3">
            <Languages className="w-4 h-4 text-indigo-500 mt-0.5 shrink-0" />
            <div>
              <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white mb-1">
                Multilingual Fluency
              </h3>
              <p>
                Write naturally in Tajik (Тоҷикӣ), Russian (Русский), English, or other languages.
                MIR.AI detects your language automatically and responds in kind.
              </p>
            </div>
          </div>

          <div className="flex items-start gap-3">
            <FileText className="w-4 h-4 text-sky-500 mt-0.5 shrink-0" />
            <div>
              <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white mb-1">
                Document & Image Analysis
              </h3>
              <p>
                Upload PNG, JPEG, WEBP, GIF images, PDF files, Word documents (.docx), TXT, MD,
                CSV, JSON, and source code files (up to 10 MB per file, 4 files per message).
              </p>
            </div>
          </div>

          <div className="flex items-start gap-3">
            <Mic className="w-4 h-4 text-violet-500 mt-0.5 shrink-0" />
            <div>
              <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white mb-1">
                Voice Input & Read Aloud
              </h3>
              <p>
                Use the microphone button to dictate messages in supported browsers, and click
                Listen on any MIR.AI answer to hear it read aloud.
              </p>
            </div>
          </div>

          <div className="flex items-start gap-3">
            <Keyboard className="w-4 h-4 text-indigo-400 mt-0.5 shrink-0" />
            <div>
              <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white mb-1">
                Keyboard Shortcuts
              </h3>
              <ul className="space-y-1">
                <li>
                  <kbd className="font-mono px-1.5 py-0.5 rounded bg-slate-100 dark:bg-white/10">
                    Enter
                  </kbd>{' '}
                  — Send message (configurable in Settings)
                </li>
                <li>
                  <kbd className="font-mono px-1.5 py-0.5 rounded bg-slate-100 dark:bg-white/10">
                    Shift + Enter
                  </kbd>{' '}
                  — Insert a new line
                </li>
              </ul>
            </div>
          </div>

          <div className="flex items-start gap-3">
            <ShieldCheck className="w-4 h-4 text-emerald-500 mt-0.5 shrink-0" />
            <div>
              <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white mb-1">
                Accounts & Persistence
              </h3>
              <p>
                Create an account or sign in from the sidebar to keep your conversation history,
                bookmarked chats, and preferences saved across sessions.
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
