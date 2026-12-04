import React from 'react';
import { BookOpen, Code2, PenTool, Sparkles } from 'lucide-react';
import type { UIStrings } from '../constants/i18n';
import { AI_MODES, WELCOME_CARDS } from '../constants/modes';
import type { AIModeId } from '../types/mirai';
import { MiraiLogo } from './MiraiLogo';

interface WelcomeScreenProps {
  strings: UIStrings;
  activeMode: AIModeId;
  onSelectMode: (mode: AIModeId) => void;
  onSelectCard: (mode: AIModeId, prompt: string) => void;
}

const CARD_ICONS: Record<string, React.ReactNode> = {
  learn: <BookOpen className="w-5 h-5 text-sky-500" />,
  write: <PenTool className="w-5 h-5 text-indigo-500" />,
  code: <Code2 className="w-5 h-5 text-violet-500" />,
  creative: <Sparkles className="w-5 h-5 text-purple-500" />,
};

export const WelcomeScreen: React.FC<WelcomeScreenProps> = ({
  strings,
  activeMode,
  onSelectMode,
  onSelectCard,
}) => {
  return (
    <div className="flex-1 flex flex-col items-center justify-center px-4 py-10 max-w-4xl mx-auto w-full">
      {/* Geometric Emblem & Welcome Greeting */}
      <div className="text-center max-w-2xl mx-auto mb-8">
        <div className="flex justify-center mb-5">
          <MiraiLogo size={54} showWordmark={false} />
        </div>
        <h1 className="font-display text-3xl sm:text-4xl font-semibold tracking-tight text-slate-900 dark:text-white mb-3 [text-wrap:balance]">
          {strings.welcomeGreeting}
        </h1>
        <p className="text-base text-slate-600 dark:text-slate-300 leading-relaxed mb-2">
          {strings.welcomeBody}
        </p>
        <p className="text-base font-medium text-indigo-600 dark:text-indigo-400">
          {strings.welcomeQuestion}
        </p>
      </div>

      {/* Four Suggestion Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 w-full mb-8">
        {WELCOME_CARDS.map((card) => (
          <button
            key={card.id}
            type="button"
            onClick={() => onSelectCard(card.mode, card.prompt)}
            className="group text-left p-5 rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0D1322] hover:border-indigo-500/50 dark:hover:border-indigo-400/50 transition-all duration-150"
          >
            <div className="flex items-center gap-3 mb-2">
              <div className="w-9 h-9 rounded-xl bg-slate-100 dark:bg-white/[0.05] flex items-center justify-center shrink-0">
                {CARD_ICONS[card.id]}
              </div>
              <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white group-hover:text-indigo-600 dark:group-hover:text-indigo-300 transition-colors">
                {card.title}
              </h2>
            </div>
            <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
              {card.description}
            </p>
          </button>
        ))}
      </div>

      {/* Quick AI Modes Selector */}
      <div className="w-full">
        <div className="text-xs font-medium text-slate-500 dark:text-slate-400 text-center mb-2.5">
          AI Modes
        </div>
        <div className="flex flex-wrap items-center justify-center gap-1.5">
          {AI_MODES.map((mode) => {
            const isSelected = activeMode === mode.id;
            return (
              <button
                key={mode.id}
                type="button"
                onClick={() => onSelectMode(mode.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  isSelected
                    ? 'bg-indigo-600 text-white'
                    : 'bg-slate-200/70 dark:bg-white/[0.05] text-slate-700 dark:text-slate-300 hover:bg-slate-300/70 dark:hover:bg-white/10'
                }`}
              >
                {mode.name}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};
