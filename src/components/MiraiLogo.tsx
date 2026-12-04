import React from 'react';

interface MiraiLogoProps {
  size?: number;
  showWordmark?: boolean;
  animated?: boolean;
  className?: string;
}

export const MiraiLogo: React.FC<MiraiLogoProps> = ({
  size = 32,
  showWordmark = true,
  animated = false,
  className = '',
}) => {
  const gradId = React.useId();
  const innerGradId = React.useId();

  return (
    <div className={`inline-flex items-center gap-2.5 select-none ${className}`}>
      <svg
        width={size}
        height={size}
        viewBox="0 0 64 64"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className={`shrink-0 ${animated ? 'animate-spin [animation-duration:6s]' : ''}`}
        aria-hidden="true"
      >
        <defs>
          <linearGradient id={gradId} x1="8" y1="8" x2="56" y2="56" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#38BDF8" />
            <stop offset="50%" stopColor="#6366F1" />
            <stop offset="100%" stopColor="#A855F7" />
          </linearGradient>
          <linearGradient id={innerGradId} x1="20" y1="16" x2="44" y2="48" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#E0F2FE" />
            <stop offset="100%" stopColor="#C7D2FE" />
          </linearGradient>
        </defs>
        <rect
          x="2"
          y="2"
          width="60"
          height="60"
          rx="16"
          className="fill-slate-950 dark:fill-[#070B16]"
        />
        <rect
          x="2"
          y="2"
          width="60"
          height="60"
          rx="16"
          stroke={`url(#${gradId})`}
          strokeOpacity="0.45"
          strokeWidth="1.5"
        />
        <path
          d="M32 10L49 20V44L32 54L15 44V20L32 10Z"
          stroke={`url(#${gradId})`}
          strokeWidth="2.5"
          strokeLinejoin="round"
        />
        <path
          d="M32 18L42 32L32 46L22 32L32 18Z"
          fill={`url(#${gradId})`}
          fillOpacity="0.22"
          stroke={`url(#${innerGradId})`}
          strokeWidth="2"
          strokeLinejoin="round"
        />
        <circle cx="32" cy="32" r="3.5" fill={`url(#${innerGradId})`} />
      </svg>

      {showWordmark && (
        <span className="font-display text-lg font-semibold tracking-tight text-slate-900 dark:text-white whitespace-nowrap shrink-0">
          MIR<span className="bg-gradient-to-r from-sky-400 via-indigo-400 to-purple-400 bg-clip-text text-transparent">.AI</span>
        </span>
      )}
    </div>
  );
};

export const MiraiThinkingIndicator: React.FC<{ label?: string }> = ({
  label = 'MIR.AI is thinking',
}) => {
  return (
    <div className="inline-flex items-center gap-3 py-1">
      <div className="relative flex items-center justify-center w-6 h-6">
        <span className="absolute inset-0 rounded-lg border border-indigo-400/50 animate-ping [animation-duration:1.6s]" />
        <MiraiLogo size={22} showWordmark={false} animated />
      </div>
      <span className="text-sm text-slate-500 dark:text-slate-400 font-medium">{label}</span>
    </div>
  );
};
