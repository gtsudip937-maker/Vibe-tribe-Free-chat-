import { useEffect, useState } from 'react';

interface IntroSplashProps {
  onComplete: () => void;
}

export function IntroSplash({ onComplete }: IntroSplashProps) {
  const [exiting, setExiting] = useState(false);

  useEffect(() => {
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const totalMs = reduced ? 600 : 1250;
    const fadeStart = Math.max(250, totalMs - 280);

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
      onClick={onComplete}
      role="presentation"
      className={`fixed inset-0 z-50 flex flex-col items-center justify-center bg-[#0B0A1A] text-white transition-opacity duration-300 select-none ${
        exiting ? 'opacity-0 pointer-events-none' : 'opacity-100'
      }`}
    >
      {/* Simple, clean centered brand lockup */}
      <div className="flex flex-col items-center text-center px-6">
        <div className="w-20 h-20 sm:w-24 sm:h-24 rounded-[22px] bg-[#121026] border border-white/10 shadow-xl shadow-black/40 overflow-hidden mb-5">
          <img
            src="/app-icon.png"
            alt="VIBE TRIBE"
            className="w-full h-full object-cover"
          />
        </div>

        <h1 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight text-white">
          VIBE TRIBE
        </h1>
        <p className="mt-1.5 text-xs sm:text-sm font-normal text-slate-400">
          Your World, Your People
        </p>
      </div>

      {/* Minimal footer signature */}
      <div
        style={{ paddingBottom: 'max(2rem, var(--vt-safe-bottom))' }}
        className="absolute bottom-0 inset-x-0 flex flex-col items-center pointer-events-none"
      >
        <span className="text-[10px] font-medium tracking-widest uppercase text-slate-500">
          from
        </span>
        <span className="mt-0.5 text-xs font-semibold tracking-[0.18em] uppercase text-slate-300">
          Sudip Dutta
        </span>
      </div>
    </div>
  );
}
