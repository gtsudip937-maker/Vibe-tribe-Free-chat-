import { useEffect, useState } from 'react';

interface IntroSplashProps {
  onComplete: () => void;
}

const PARTICLES = [
  { left: '14%', top: '24%', size: 8, delay: '0s', color: 'bg-pink-400/50' },
  { left: '78%', top: '18%', size: 10, delay: '0.4s', color: 'bg-violet-400/50' },
  { left: '26%', top: '72%', size: 7, delay: '0.8s', color: 'bg-fuchsia-400/45' },
  { left: '84%', top: '68%', size: 9, delay: '0.2s', color: 'bg-indigo-300/45' },
  { left: '52%', top: '14%', size: 6, delay: '1.1s', color: 'bg-pink-300/40' },
  { left: '42%', top: '82%', size: 8, delay: '0.6s', color: 'bg-violet-300/40' },
];

export function IntroSplash({ onComplete }: IntroSplashProps) {
  const [exiting, setExiting] = useState(false);

  useEffect(() => {
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const totalMs = reduced ? 900 : 3000;
    const fadeStart = Math.max(400, totalMs - 450);

    const t1 = window.setTimeout(() => setExiting(true), fadeStart);
    const t2 = window.setTimeout(() => onComplete(), totalMs);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
    };
  }, [onComplete]);

  return (
    <div
      data-testid="intro-splash"
      className={`fixed inset-0 z-50 flex flex-col items-center justify-center overflow-hidden bg-[#110822] text-white transition-opacity duration-500 ${
        exiting ? 'opacity-0 pointer-events-none' : 'opacity-100'
      }`}
    >
      {/* Gradient Waves */}
      <div
        aria-hidden="true"
        className="absolute inset-x-0 -bottom-24 h-72 bg-gradient-to-t from-[#4C1D95]/45 via-[#7C3AED]/20 to-transparent blur-2xl animate-vibe-wave"
      />
      <div
        aria-hidden="true"
        className="absolute -top-24 inset-x-0 h-72 bg-gradient-to-b from-[#831843]/30 via-[#5B21B6]/20 to-transparent blur-2xl animate-vibe-wave"
      />

      {/* Subtle Pink & Purple Particles */}
      {PARTICLES.map((p, idx) => (
        <span
          key={idx}
          aria-hidden="true"
          style={{
            left: p.left,
            top: p.top,
            width: `${p.size}px`,
            height: `${p.size}px`,
            animationDelay: p.delay,
          }}
          className={`absolute rounded-full blur-[1px] animate-vibe-float ${p.color}`}
        />
      ))}

      {/* Center Animated Logo & Tagline */}
      <div className="relative z-10 flex flex-col items-center text-center px-6 animate-[zoomIn_0.7s_cubic-bezier(0.16,1,0.3,1)_forwards]">
        <div className="w-24 h-24 rounded-[26px] bg-gradient-to-br from-[#8B5CF6] to-[#EC4899] p-[2px] shadow-2xl shadow-violet-950/70 mb-6 overflow-hidden">
          <img
            src="/app-icon.png"
            alt="VIBE TRIBE App Icon"
            className="w-full h-full object-cover rounded-[24px]"
          />
        </div>

        <h1 className="font-display text-4xl sm:text-5xl font-bold tracking-tight text-white">
          VIBE TRIBE
        </h1>
        <p className="mt-3 text-base sm:text-lg text-violet-200/90 font-medium">
          Your World, Your People.
        </p>

        <button
          type="button"
          onClick={onComplete}
          className="mt-8 px-5 py-2 min-h-[44px] rounded-xl text-xs font-medium text-violet-200/80 hover:text-white border border-white/10 hover:border-white/25 transition-colors"
        >
          Skip Intro
        </button>
      </div>

      {/* Creator Watermark */}
      <p className="absolute bottom-7 text-xs tracking-wide text-violet-300/70">
        Created by Sudip Dutta
      </p>
    </div>
  );
}
