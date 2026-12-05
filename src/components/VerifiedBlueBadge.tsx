interface VerifiedBlueBadgeProps {
  size?: 'xs' | 'sm' | 'md' | 'lg';
  className?: string;
}

const SIZE_MAP = {
  xs: 'w-3.5 h-3.5',
  sm: 'w-4 h-4',
  md: 'w-[18px] h-[18px]',
  lg: 'w-5 h-5',
};

/**
 * VIBE TRIBE Premium Blue Badge (membership badge, not official identity verification).
 */
export function VerifiedBlueBadge({ size = 'sm', className = '' }: VerifiedBlueBadgeProps) {
  return (
    <span
      title="VIBE TRIBE Premium Member"
      aria-label="VIBE TRIBE Premium Blue Badge"
      className={`relative inline-flex items-center justify-center shrink-0 align-middle ${SIZE_MAP[size]} ${className}`}
    >
      <span
        aria-hidden="true"
        className="absolute inset-0 rounded-full bg-sky-400/35 animate-pulse"
      />
      <svg
        viewBox="0 0 24 24"
        fill="none"
        aria-hidden="true"
        className="relative w-full h-full drop-shadow-[0_1px_4px_rgba(56,189,248,0.45)]"
      >
        <defs>
          <linearGradient id="vtBlueBadgeGrad" x1="0" y1="0" x2="24" y2="24" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#38BDF8" />
            <stop offset="55%" stopColor="#0EA5E9" />
            <stop offset="100%" stopColor="#2563EB" />
          </linearGradient>
        </defs>
        <path
          d="M12 2L14.6 4.1L17.9 3.6L19.1 6.7L22 8.4L21.3 11.7L22.8 14.7L20.5 17.1L20.3 20.4L17 20.9L14.7 23.3L12 21.8L9.3 23.3L7 20.9L3.7 20.4L3.5 17.1L1.2 14.7L2.7 11.7L2 8.4L4.9 6.7L6.1 3.6L9.4 4.1L12 2Z"
          fill="url(#vtBlueBadgeGrad)"
        />
        <path
          d="M8.6 12.2L10.9 14.5L15.6 9.6"
          stroke="#FFFFFF"
          strokeWidth="2.3"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </span>
  );
}
