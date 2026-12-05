import { useState } from 'react';

interface AvatarProps {
  src?: string;
  name: string;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  frame?: string;
  online?: boolean;
}

const SIZE_MAP = {
  xs: 'w-8 h-8 text-xs',
  sm: 'w-10 h-10 text-sm',
  md: 'w-12 h-12 text-base',
  lg: 'w-16 h-16 text-lg',
  xl: 'w-24 h-24 text-2xl',
};

const FRAME_CLASSES: Record<string, string> = {
  none: 'ring-1 ring-white/15',
  'violet-aura':
    'p-[2.5px] bg-gradient-to-tr from-[#8B5CF6] via-[#EC4899] to-[#6366F1] animate-vibe-shimmer',
  'diamond-ring': 'p-[2.5px] bg-gradient-to-tr from-sky-300 via-white to-violet-400',
  'chrome-edge': 'p-[2.5px] bg-gradient-to-tr from-slate-200 via-slate-500 to-slate-100',
  'gold-luxe': 'p-[2.5px] bg-gradient-to-tr from-amber-300 via-yellow-500 to-amber-200',
};

export function Avatar({ src, name, size = 'md', frame = 'none', online }: AvatarProps) {
  const [imgFailed, setImgFailed] = useState(false);
  const initials = name
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() || '')
    .join('');

  const frameClass = FRAME_CLASSES[frame] || FRAME_CLASSES.none;
  const isGradientRing = frame && frame !== 'none';

  return (
    <div className={`relative inline-flex shrink-0 rounded-full ${isGradientRing ? frameClass : ''}`}>
      <div
        className={`${SIZE_MAP[size]} rounded-full overflow-hidden flex items-center justify-center font-display font-semibold text-white bg-gradient-to-br from-[#2E1065] to-[#1E1B4B] ${!isGradientRing ? frameClass : 'border-2 border-[#0C0B1A]'}`}
      >
        {src && !imgFailed ? (
          <img
            src={src}
            alt={name}
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className="w-full h-full object-cover"
          />
        ) : (
          <span>{initials || 'VT'}</span>
        )}
      </div>
      {online && (
        <span
          aria-label="Online"
          className="absolute bottom-0 right-0 w-3 h-3 rounded-full bg-emerald-400 border-2 border-[#0C0B1A]"
        />
      )}
    </div>
  );
}
