import { useEffect, useState } from 'react';

interface IntroSplashProps {
  onComplete: () => void;
}

const PARTICLES = [
  { left: '14%', top: '22%', size: 8, delay: '0s', color: 'bg-pink-400/45' },
  { left: '78%', top: '18%', size: 10, delay: '0.4s', color: 'bg-violet-400/50' },
  { left: '24%', top: '74%', size: 7, delay: '0.8s', color: 'bg-fuchsia-400/45' },
  { left: '84%', top: '68%', size: 9, delay: '0.2s', color: 'bg-indigo-300/45' },
  { left: '52%', top: '14%', size: 6, delay: '1.1s', color: 'bg-pink-300/40' },
  { left: '42%', top: '82%', size: 8, delay: '0.6s', color: 'bg-violet-300/40' },
];

export function IntroSplash({ onComplete }: IntroSplashProps) {
  const [exiting, setExiting] = useState(false);

  useEffect(() => {
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const totalMs = reduced ? 900 : 2600;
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
      className={`fixed inset-0 z-50 flex flex-col items-center justify-center overflow-hidden bg-[#090614] text-white transition-opacity duration-500 ${
        exiting ? 'opacity-0 pointer-events-none' : 'opacity-100'
      }`}
    >
      {/* Ambient Radial Aura */}
      <div
        aria-hidden="true"
        className="absolute inset-0 bg-[radial-gradient(circle_at_50%_42%,rgba(139,92,246,0.22),rgba(236,72,153,0.08)_38%,transparent_72%)]"
      />
      <div
        aria-hidden="true"
        className="absolute inset-x-0 -bottom-24 h-72 bg-gradient-to-t from-[#4C1D95]/40 via-[#7C3AED]/15 to-transparent blur-3xl animate-vibe-wave"
      />
      <div
        aria-hidden="true"
        className="absolute -top-24 inset-x-0 h-72 bg-gradient-to-b from-[#831843]/25 via-[#5B21B6]/15 to-transparent blur-3xl animate-vibe-wave"
      />

      {/* Subtle Floating Lights */}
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

      {/* Center Studio Brand Lockup */}
      <div className="relative z-10 flex flex-col items-center text-center px-6 animate-vibe-reveal">
        <div className="relative mb-6 flex items-center justify-center">
          {/* Breathing ambient halo */}
          <div
            aria-hidden="true"
            className="absolute -inset-5 rounded-full bg-gradient-to-tr from-[#8B5CF6]/45 via-[#EC4899]/35 to-indigo-400/30 blur-2xl animate-vibe-halo"
          />
          {/* Orbital ring */}
          <div
            aria-hidden="true"
            className="absolute -inset-2 rounded-[32px] bg-gradient-to-tr from-[#8B5CF6] via-[#EC4899] to-violet-300 opacity-75 blur-[1px] animate-vibe-orbit"
          />
          <div className="relative w-24 h-24 sm:w-28 sm:h-28 rounded-[28px] bg-[#0E0A1D] p-[2.5px] shadow-2xl shadow-violet-950/80 overflow-hidden ring-1 ring-white/20">
            <img
              src="/app-icon.png"
              alt="VIBE TRIBE App Icon"
              className="w-full h-full object-cover rounded-[25px]"
            />
          </div>
        </div>

        <h1 className="font-display text-4xl sm:text-5xl font-bold tracking-tight bg-gradient-to-r from-white via-violet-100 to-pink-200 bg-clip-text text-transparent">
          VIBE TRIBE
        </h1>
        <p className="mt-2.5 text-sm sm:text-base text-violet-200/90 font-medium tracking-wide">
          Your World, Your People.
        </p>

        {/* Smooth Shimmer Boot Progress Bar (replaces plain spinner feel) */}
        <div className="mt-6 w-48 sm:w-56 space-y-2">
          <div className="h-1.5 w-full rounded-full bg-white/10 overflow-hidden p-[1px]">
            <div className="h-full w-2/5 rounded-full bg-gradient-to-r from-[#8B5CF6] via-[#EC4899] to-violet-300 animate-vibe-progress" />
          </div>
          <p className="text-[11px] font-medium text-slate-300/80 tracking-wide">
            Connecting your live world...
          </p>
        </div>

        <button
          type="button"
          onClick={onComplete}
          className="mt-6 px-5 py-2 min-h-[40px] rounded-xl text-xs font-medium text-slate-200/85 hover:text-white bg-white/5 hover:bg-white/10 border border-white/10 hover:border-white/25 backdrop-blur-md transition-colors"
        >
          Skip Intro
        </button>
      </div>

      {/* Creator Signature */}
      <p className="absolute bottom-7 text-[11px] font-medium tracking-widest uppercase text-violet-300/65">
        Crafted by Sudip Dutta
      </p>
    </div>
  );
}
