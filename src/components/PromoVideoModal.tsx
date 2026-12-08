import { useEffect, useRef, useState } from 'react';
import {
  Download,
  Film,
  Pause,
  Play,
  RotateCcw,
  Share2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';

interface PromoVideoModalProps {
  open: boolean;
  shareUrl: string;
  onClose: () => void;
  onNotify: (msg: string) => void;
}

const WIDTH = 1080;
const HEIGHT = 1920;
const DURATION_MS = 15000;

function easeOutCubic(t: number): number {
  return 1 - Math.pow(1 - Math.max(0, Math.min(1, t)), 3);
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

function pickSupportedVideoMimeType(): string {
  if (typeof MediaRecorder === 'undefined') return '';
  const candidates = [
    'video/webm;codecs=vp9,opus',
    'video/webm;codecs=vp8,opus',
    'video/webm;codecs=vp9',
    'video/webm;codecs=vp8',
    'video/webm',
  ];
  for (const type of candidates) {
    if (MediaRecorder.isTypeSupported(type)) return type;
  }
  return '';
}

function renderPromoFrame(
  ctx: CanvasRenderingContext2D,
  elapsedMs: number,
  logoImg: HTMLImageElement | null,
  downloadHost: string
) {
  const t = (elapsedMs % DURATION_MS) / DURATION_MS;
  const sceneIndex = Math.min(4, Math.floor((elapsedMs % DURATION_MS) / 3000));
  const sceneLocal = ((elapsedMs % DURATION_MS) % 3000) / 3000;
  const enter = easeOutCubic(Math.min(1, sceneLocal / 0.35));

  // Rich Midnight Violet backdrop
  const bg = ctx.createLinearGradient(0, 0, WIDTH, HEIGHT);
  bg.addColorStop(0, '#090717');
  bg.addColorStop(0.5, sceneIndex % 2 === 0 ? '#160E34' : '#1E0D2E');
  bg.addColorStop(1, '#070612');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, WIDTH, HEIGHT);

  // Subtle ambient orbs
  const orbX = WIDTH * (0.25 + 0.5 * Math.sin(t * Math.PI * 2));
  const orbY = HEIGHT * (0.28 + 0.12 * Math.cos(t * Math.PI * 2));
  const radial1 = ctx.createRadialGradient(orbX, orbY, 20, orbX, orbY, 520);
  radial1.addColorStop(0, 'rgba(139, 92, 246, 0.32)');
  radial1.addColorStop(1, 'rgba(139, 92, 246, 0)');
  ctx.fillStyle = radial1;
  ctx.fillRect(0, 0, WIDTH, HEIGHT);

  const orb2X = WIDTH * (0.75 - 0.45 * Math.sin(t * Math.PI * 2));
  const orb2Y = HEIGHT * (0.72 + 0.1 * Math.cos(t * Math.PI * 2));
  const radial2 = ctx.createRadialGradient(orb2X, orb2Y, 20, orb2X, orb2Y, 540);
  radial2.addColorStop(0, 'rgba(236, 72, 153, 0.28)');
  radial2.addColorStop(1, 'rgba(236, 72, 153, 0)');
  ctx.fillStyle = radial2;
  ctx.fillRect(0, 0, WIDTH, HEIGHT);

  // Top Header Strip inside trailer
  ctx.save();
  ctx.fillStyle = 'rgba(255,255,255,0.75)';
  ctx.font = '600 32px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('VIBE TRIBE · OFFICIAL PROMO', WIDTH / 2, 128);

  // Scene Progress Segments (5 x 3s)
  const barWidth = 160;
  const barGap = 18;
  const startX = (WIDTH - (barWidth * 5 + barGap * 4)) / 2;
  for (let i = 0; i < 5; i++) {
    const bx = startX + i * (barWidth + barGap);
    ctx.fillStyle = 'rgba(255,255,255,0.2)';
    drawRoundedRect(ctx, bx, 165, barWidth, 10, 5);
    ctx.fill();
    const fillRatio = i < sceneIndex ? 1 : i === sceneIndex ? sceneLocal : 0;
    if (fillRatio > 0) {
      const segGrad = ctx.createLinearGradient(bx, 0, bx + barWidth, 0);
      segGrad.addColorStop(0, '#8B5CF6');
      segGrad.addColorStop(1, '#EC4899');
      ctx.fillStyle = segGrad;
      drawRoundedRect(ctx, bx, 165, barWidth * fillRatio, 10, 5);
      ctx.fill();
    }
  }
  ctx.restore();

  ctx.save();
  ctx.globalAlpha = enter;
  const ySlide = (1 - enter) * 48;

  if (sceneIndex === 0) {
    // Scene 1: Brand Reveal
    const cx = WIDTH / 2;
    const cy = 690 + ySlide;

    for (let r = 0; r < 3; r++) {
      const pulse = ((sceneLocal * 1.4 + r * 0.33) % 1);
      ctx.beginPath();
      ctx.arc(cx, cy, 175 + pulse * 170, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(236, 72, 153, ${(1 - pulse) * 0.45})`;
      ctx.lineWidth = 4;
      ctx.stroke();
    }

    drawRoundedRect(ctx, cx - 150, cy - 150, 300, 300, 72);
    ctx.save();
    ctx.clip();
    if (logoImg && logoImg.complete && logoImg.naturalWidth > 0) {
      ctx.drawImage(logoImg, cx - 150, cy - 150, 300, 300);
    } else {
      const iconGrad = ctx.createLinearGradient(cx - 150, cy - 150, cx + 150, cy + 150);
      iconGrad.addColorStop(0, '#8B5CF6');
      iconGrad.addColorStop(1, '#EC4899');
      ctx.fillStyle = iconGrad;
      ctx.fillRect(cx - 150, cy - 150, 300, 300);
    }
    ctx.restore();

    ctx.textAlign = 'center';
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '800 108px sans-serif';
    ctx.fillText('VIBE TRIBE', WIDTH / 2, 1020 + ySlide);

    ctx.fillStyle = '#F9A8D4';
    ctx.font = '600 46px sans-serif';
    ctx.fillText('Your World, Your People.', WIDTH / 2, 1110 + ySlide);

    ctx.fillStyle = 'rgba(203, 213, 225, 0.9)';
    ctx.font = '500 36px sans-serif';
    ctx.fillText('Connect · Create Reels · Chat Free', WIDTH / 2, 1210 + ySlide);
  } else if (sceneIndex === 1) {
    // Scene 2: Reels, Stories & Instagram-Style Activity Popups
    ctx.textAlign = 'center';
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '800 84px sans-serif';
    ctx.fillText('Reels, Stories', WIDTH / 2, 420 + ySlide);
    ctx.fillStyle = '#F472B6';
    ctx.fillText('& 220+ Filters', WIDTH / 2, 520 + ySlide);

    // Mock Video Phone Card
    const cardX = 210;
    const cardY = 620 + ySlide;
    const cardW = 660;
    const cardH = 740;
    const cardGrad = ctx.createLinearGradient(cardX, cardY, cardX + cardW, cardY + cardH);
    cardGrad.addColorStop(0, '#3B1D7A');
    cardGrad.addColorStop(1, '#831843');
    ctx.fillStyle = cardGrad;
    drawRoundedRect(ctx, cardX, cardY, cardW, cardH, 52);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.2)';
    ctx.lineWidth = 4;
    ctx.stroke();

    // Instagram-style Red Live Notification Bubble
    const bubbleY = cardY + 60 + Math.sin(sceneLocal * Math.PI * 2) * 10;
    ctx.fillStyle = '#FF143C';
    drawRoundedRect(ctx, WIDTH / 2 - 230, bubbleY, 460, 108, 44);
    ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '700 40px sans-serif';
    ctx.fillText('👤 12   ♥ 540   💬 38', WIDTH / 2, bubbleY + 68);

    ctx.fillStyle = 'rgba(255,255,255,0.92)';
    ctx.font = '700 42px sans-serif';
    ctx.fillText('24h Music Stories & Snap Studio', WIDTH / 2, cardY + 590);
    ctx.fillStyle = '#E2E8F0';
    ctx.font = '500 32px sans-serif';
    ctx.fillText('Smart Color Grading · Instant Sharing', WIDTH / 2, cardY + 655);
  } else if (sceneIndex === 2) {
    // Scene 3: Encrypted Chat, Voice & Video Calls
    ctx.textAlign = 'center';
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '800 84px sans-serif';
    ctx.fillText('Private Chat &', WIDTH / 2, 420 + ySlide);
    ctx.fillStyle = '#A78BFA';
    ctx.fillText('HD Voice / Video Calls', WIDTH / 2, 520 + ySlide);

    // Chat bubbles
    const bubbles = [
      { left: true, text: 'Hey! Tried VIBE TRIBE yet? 🔥', y: 690 },
      { left: false, text: 'Yes! HD Reels + Video Calls rock 💜', y: 860 },
      { left: true, text: 'No OTP hassles, pure speed!', y: 1030 },
    ];
    bubbles.forEach((b, idx) => {
      const appear = easeOutCubic(Math.max(0, Math.min(1, (sceneLocal - idx * 0.16) / 0.28)));
      ctx.save();
      ctx.globalAlpha = appear * enter;
      const bw = 740;
      const bh = 124;
      const bx = b.left ? 120 : WIDTH - 120 - bw;
      ctx.fillStyle = b.left ? '#1D1838' : '#7C3AED';
      drawRoundedRect(ctx, bx, b.y + ySlide, bw, bh, 36);
      ctx.fill();
      ctx.fillStyle = '#FFFFFF';
      ctx.font = '600 34px sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(b.text, bx + 42, b.y + 74 + ySlide);
      ctx.restore();
    });

    ctx.textAlign = 'center';
    ctx.fillStyle = '#CBD5E1';
    ctx.font = '500 36px sans-serif';
    ctx.fillText('Groups · Stickers · Voice Notes · 22 Languages', WIDTH / 2, 1310 + ySlide);
  } else if (sceneIndex === 3) {
    // Scene 4: Creators, Blue Badge & Nicknames
    ctx.textAlign = 'center';
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '800 82px sans-serif';
    ctx.fillText('Stand Out With', WIDTH / 2, 430 + ySlide);
    ctx.fillStyle = '#38BDF8';
    ctx.fillText('Creator Blue Badge ✓', WIDTH / 2, 530 + ySlide);

    const cardX = 140;
    const cardY = 670 + ySlide;
    const cardW = 800;
    const cardH = 620;
    ctx.fillStyle = '#14102E';
    drawRoundedRect(ctx, cardX, cardY, cardW, cardH, 48);
    ctx.fill();
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.45)';
    ctx.lineWidth = 4;
    ctx.stroke();

    ctx.fillStyle = '#FBBF24';
    ctx.font = '700 44px sans-serif';
    ctx.fillText('★ VIBE TRIBE PREMIUM ★', WIDTH / 2, cardY + 120);

    const perks = [
      '✓ Official Verified Blue Tick',
      '✓ 500+ Stylish Nickname Fonts',
      '✓ 220+ Pro Camera Filters & Effects',
      '✓ Cloud Media Library & Profile Insights',
    ];
    ctx.textAlign = 'left';
    ctx.fillStyle = '#F8FAFC';
    ctx.font = '600 36px sans-serif';
    perks.forEach((p, i) => {
      ctx.fillText(p, cardX + 75, cardY + 235 + i * 92);
    });
  } else {
    // Scene 5: Download APK CTA
    ctx.textAlign = 'center';
    if (logoImg && logoImg.complete && logoImg.naturalWidth > 0) {
      drawRoundedRect(ctx, WIDTH / 2 - 110, 380 + ySlide, 220, 220, 52);
      ctx.save();
      ctx.clip();
      ctx.drawImage(logoImg, WIDTH / 2 - 110, 380 + ySlide, 220, 220);
      ctx.restore();
    }

    ctx.fillStyle = '#FFFFFF';
    ctx.font = '800 92px sans-serif';
    ctx.fillText('JOIN VIBE TRIBE', WIDTH / 2, 740 + ySlide);

    ctx.fillStyle = '#F472B6';
    ctx.font = '700 46px sans-serif';
    ctx.fillText('Download Official Android App Now!', WIDTH / 2, 835 + ySlide);

    // CTA Button Graphic
    const btnGrad = ctx.createLinearGradient(170, 960, WIDTH - 170, 1140);
    btnGrad.addColorStop(0, '#8B5CF6');
    btnGrad.addColorStop(1, '#EC4899');
    ctx.fillStyle = btnGrad;
    drawRoundedRect(ctx, 150, 960 + ySlide, WIDTH - 300, 168, 42);
    ctx.fill();

    ctx.fillStyle = '#FFFFFF';
    ctx.font = '800 46px sans-serif';
    ctx.fillText('⬇  GET FREE .APK & WEB APP', WIDTH / 2, 1062 + ySlide);

    ctx.fillStyle = '#A5F3FC';
    ctx.font = '600 34px monospace';
    ctx.fillText(`${downloadHost}/download-apk`, WIDTH / 2, 1245 + ySlide);

    ctx.fillStyle = '#94A3B8';
    ctx.font = '500 32px sans-serif';
    ctx.fillText('Founded by Sudip Dutta · Instant Live Updates', WIDTH / 2, 1350 + ySlide);
  }
  ctx.restore();

  // Persistent Bottom Watermark Strip
  ctx.fillStyle = 'rgba(255,255,255,0.68)';
  ctx.textAlign = 'center';
  ctx.font = '600 30px sans-serif';
  ctx.fillText(`${downloadHost} · Swipe Up & Join the Tribe`, WIDTH / 2, HEIGHT - 110);
}

export function PromoVideoModal({
  open,
  shareUrl,
  onClose,
  onNotify,
}: PromoVideoModalProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const logoImgRef = useRef<HTMLImageElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const lastFrameTimeRef = useRef<number>(0);
  const elapsedRef = useRef<number>(0);

  const [playing, setPlaying] = useState(true);
  const [musicEnabled, setMusicEnabled] = useState(true);
  const [progressPct, setProgressPct] = useState(0);
  const [recording, setRecording] = useState(false);
  const [recordProgressPct, setRecordProgressPct] = useState(0);
  const [exportedVideo, setExportedVideo] = useState<{ blob: Blob; url: string } | null>(null);

  const cleanHost = (() => {
    try {
      return new URL(shareUrl).host;
    } catch {
      return 'vibe-tribe-3or6.onrender.com';
    }
  })();

  // Preload app icon
  useEffect(() => {
    if (!open) return;
    const img = new Image();
    img.src = '/app-icon.png';
    logoImgRef.current = img;
    return () => {
      logoImgRef.current = null;
    };
  }, [open]);

  // Cleanup generated blob URL
  useEffect(() => {
    return () => {
      if (exportedVideo?.url) {
        URL.revokeObjectURL(exportedVideo.url);
      }
    };
  }, [exportedVideo]);

  // Subtle synth chord loop while playing (if user has music enabled)
  useEffect(() => {
    if (!open || !playing || !musicEnabled || recording) return;
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    let ctx: AudioContext | null = null;
    try {
      ctx = new AudioCtx();
    } catch {
      return;
    }

    const notes = [261.63, 329.63, 392.0, 493.88, 392.0, 329.63];
    let step = 0;
    const timer = window.setInterval(() => {
      if (!ctx || ctx.state === 'closed') return;
      if (ctx.state === 'suspended') {
        ctx.resume().catch(() => {});
      }
      try {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.value = notes[step % notes.length];
        step += 1;
        const now = ctx.currentTime;
        gain.gain.setValueAtTime(0.001, now);
        gain.gain.exponentialRampToValueAtTime(0.05, now + 0.04);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.42);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now);
        osc.stop(now + 0.44);
      } catch {
        // Ignore audio policy blocks
      }
    }, 500);

    return () => {
      window.clearInterval(timer);
      ctx?.close().catch(() => {});
    };
  }, [open, playing, musicEnabled, recording]);

  // Animation render loop (paused automatically while recording runs its exact frame loop)
  useEffect(() => {
    if (!open || recording) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    renderPromoFrame(ctx, elapsedRef.current, logoImgRef.current, cleanHost);
    if (!playing) return;

    lastFrameTimeRef.current = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(100, now - lastFrameTimeRef.current);
      lastFrameTimeRef.current = now;
      elapsedRef.current = (elapsedRef.current + dt) % DURATION_MS;
      renderPromoFrame(ctx, elapsedRef.current, logoImgRef.current, cleanHost);
      setProgressPct(Math.round((elapsedRef.current / DURATION_MS) * 100));
      rafRef.current = window.requestAnimationFrame(tick);
    };

    rafRef.current = window.requestAnimationFrame(tick);
    return () => {
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [open, playing, recording, cleanHost]);

  if (!open) return null;

  async function handleExportVideo() {
    if (recording) return;
    const canvas = canvasRef.current;
    if (!canvas || typeof canvas.captureStream !== 'function' || typeof MediaRecorder === 'undefined') {
      onNotify('Video recording requires a modern Chrome/Edge/Android browser.');
      return;
    }

    const mimeType = pickSupportedVideoMimeType();
    if (!mimeType) {
      onNotify('Your current browser does not support WebM video export.');
      return;
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    setRecording(true);
    setRecordProgressPct(0);

    let exportAudioCtx: AudioContext | null = null;
    let combinedStream: MediaStream;
    const canvasStream = canvas.captureStream(30);

    try {
      if (musicEnabled && window.AudioContext) {
        exportAudioCtx = new AudioContext();
        const dest = exportAudioCtx.createMediaStreamDestination();
        const beatNotes = [261.63, 329.63, 392.0, 493.88, 392.0, 329.63];
        for (let idx = 0; idx < 30; idx++) {
          const tSec = idx * 0.5;
          const osc = exportAudioCtx.createOscillator();
          const gain = exportAudioCtx.createGain();
          osc.type = 'triangle';
          osc.frequency.value = beatNotes[idx % beatNotes.length];
          gain.gain.setValueAtTime(0.0001, exportAudioCtx.currentTime + tSec);
          gain.gain.exponentialRampToValueAtTime(0.06, exportAudioCtx.currentTime + tSec + 0.04);
          gain.gain.exponentialRampToValueAtTime(0.0001, exportAudioCtx.currentTime + tSec + 0.44);
          osc.connect(gain);
          gain.connect(dest);
          osc.start(exportAudioCtx.currentTime + tSec);
          osc.stop(exportAudioCtx.currentTime + tSec + 0.46);
        }
        combinedStream = new MediaStream([
          ...canvasStream.getVideoTracks(),
          ...dest.stream.getAudioTracks(),
        ]);
      } else {
        combinedStream = canvasStream;
      }
    } catch {
      combinedStream = canvasStream;
    }

    const chunks: BlobPart[] = [];
    const recorder = new MediaRecorder(combinedStream, {
      mimeType,
      videoBitsPerSecond: 3_500_000,
    });

    recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) chunks.push(ev.data);
    };

    const donePromise = new Promise<Blob>((resolve) => {
      recorder.onstop = () => {
        resolve(new Blob(chunks, { type: 'video/webm' }));
      };
    });

    recorder.start(250);
    const startAt = performance.now();

    const stepRecord = (now: number) => {
      const elapsed = now - startAt;
      renderPromoFrame(ctx, Math.min(elapsed, DURATION_MS - 1), logoImgRef.current, cleanHost);
      const pct = Math.min(100, Math.round((elapsed / DURATION_MS) * 100));
      setRecordProgressPct(pct);
      setProgressPct(pct);

      if (elapsed < DURATION_MS) {
        window.requestAnimationFrame(stepRecord);
      } else {
        recorder.stop();
      }
    };

    window.requestAnimationFrame(stepRecord);
    const finalBlob = await donePromise;
    exportAudioCtx?.close().catch(() => {});

    const url = URL.createObjectURL(finalBlob);
    setExportedVideo((prev) => {
      if (prev?.url) URL.revokeObjectURL(prev.url);
      return { blob: finalBlob, url };
    });

    const a = document.createElement('a');
    a.href = url;
    a.download = 'VIBE-TRIBE-Promo.webm';
    document.body.appendChild(a);
    a.click();
    a.remove();

    setRecording(false);
    elapsedRef.current = 0;
    onNotify('VIBE-TRIBE-Promo.webm downloaded! Ready to upload on Reels, Shorts & Status.');
  }

  async function handleShareExportedVideo() {
    if (!exportedVideo) return;
    const file = new File([exportedVideo.blob], 'VIBE-TRIBE-Promo.webm', { type: 'video/webm' });
    try {
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({
          title: 'Join VIBE TRIBE!',
          text: `Download VIBE TRIBE now: ${shareUrl}/download-apk`,
          files: [file],
        });
        return;
      }
      if (navigator.share) {
        await navigator.share({
          title: 'Join VIBE TRIBE!',
          text: `Download VIBE TRIBE now: ${shareUrl}/download-apk`,
          url: `${shareUrl}/download-apk`,
        });
        return;
      }
    } catch {
      // User dismissed or unsupported
    }
    onNotify('Video file is already saved — pick VIBE-TRIBE-Promo.webm in WhatsApp/Instagram!');
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="VIBE TRIBE Promotion Video Studio"
      data-testid="promo-video-modal"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-md p-4 overflow-y-auto"
    >
      <div className="w-full max-w-2xl rounded-3xl bg-[#141028] border border-white/15 shadow-2xl p-5 sm:p-6 text-white space-y-5 my-auto">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <span className="w-10 h-10 rounded-2xl bg-gradient-to-tr from-[#8B5CF6] to-[#EC4899] flex items-center justify-center shrink-0">
              <Film className="w-5 h-5 text-white" />
            </span>
            <div className="min-w-0">
              <h3 className="font-display text-lg font-bold text-white truncate">
                Official VIBE TRIBE Promo Video
              </h3>
              <p className="text-xs text-slate-400 truncate">
                1080×1920 Vertical HD Trailer (15s) · Reels, YouTube Shorts &amp; WhatsApp Status
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={recording}
            onClick={onClose}
            aria-label="Close promo video studio"
            className="min-h-[40px] min-w-[40px] rounded-xl bg-white/5 hover:bg-white/10 text-slate-300 hover:text-white flex items-center justify-center shrink-0 disabled:opacity-40"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-5 items-center">
          {/* 9:16 Live Preview Frame */}
          <div className="mx-auto w-full max-w-[260px] rounded-3xl overflow-hidden border border-white/15 bg-[#090717] shadow-xl">
            <canvas
              ref={canvasRef}
              width={WIDTH}
              height={HEIGHT}
              data-testid="promo-video-canvas"
              className="w-full aspect-[9/16] block"
            />
          </div>

          {/* Controls & Export Actions */}
          <div className="space-y-4">
            <div className="p-4 rounded-2xl bg-[#0B0918] border border-white/10 space-y-3">
              <div className="flex items-center justify-between text-xs text-slate-300">
                <span>Trailer Playback</span>
                <span className="font-mono tabular-nums text-violet-300">{progressPct}%</span>
              </div>
              <div className="h-1.5 rounded-full bg-white/10 overflow-hidden">
                <div
                  className="h-full bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] transition-all"
                  style={{ width: `${progressPct}%` }}
                />
              </div>

              <div className="flex items-center gap-2 pt-1">
                <button
                  type="button"
                  disabled={recording}
                  onClick={() => setPlaying((p) => !p)}
                  className="flex-1 min-h-[40px] px-3 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-semibold text-white flex items-center justify-center gap-1.5 disabled:opacity-50"
                >
                  {playing ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                  {playing ? 'Pause' : 'Play'}
                </button>
                <button
                  type="button"
                  disabled={recording}
                  onClick={() => {
                    elapsedRef.current = 0;
                    setProgressPct(0);
                    setPlaying(true);
                  }}
                  aria-label="Replay promo trailer"
                  className="min-h-[40px] px-3 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-semibold text-white flex items-center justify-center gap-1.5 disabled:opacity-50"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Replay
                </button>
                <button
                  type="button"
                  disabled={recording}
                  onClick={() => setMusicEnabled((m) => !m)}
                  aria-label={musicEnabled ? 'Mute promo music' : 'Enable promo music'}
                  className="min-h-[40px] min-w-[40px] rounded-xl bg-white/10 hover:bg-white/15 text-violet-200 flex items-center justify-center disabled:opacity-50"
                >
                  {musicEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <div className="space-y-2.5">
              <button
                type="button"
                disabled={recording}
                onClick={handleExportVideo}
                className="w-full min-h-[46px] px-4 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] hover:opacity-95 text-xs font-bold text-white flex items-center justify-center gap-2 shadow-lg disabled:opacity-70"
              >
                <Download className="w-4 h-4" />
                {recording
                  ? `Rendering HD Video (${recordProgressPct}%)...`
                  : 'Record & Download Promo Video (.webm)'}
              </button>

              {exportedVideo && (
                <button
                  type="button"
                  onClick={handleShareExportedVideo}
                  className="w-full min-h-[44px] px-4 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/35 text-xs font-semibold text-emerald-200 flex items-center justify-center gap-2"
                >
                  <Share2 className="w-4 h-4" />
                  Share Promo Video to WhatsApp / Reels
                </button>
              )}

              <p className="text-[11px] text-slate-400 leading-relaxed">
                Includes your live APK link (<span className="text-slate-200 font-mono">{cleanHost}/download-apk</span>) at the end so viewers can download VIBE TRIBE right away.
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
