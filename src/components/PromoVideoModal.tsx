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
import heroCommunityImg from '../assets/images/vibe_hero_community_1796239141284.jpg';
import postStudioImg from '../assets/images/vibe_post_studio_1796239142815.jpg';
import postSkylineImg from '../assets/images/vibe_post_skyline_1796239143206.jpg';
import avatarAnanyaImg from '../assets/images/vibe_avatar_ananya_1796239142699.jpg';
import avatarKabirImg from '../assets/images/vibe_avatar_kabir_1796239143498.jpg';
import avatarAaravImg from '../assets/images/vibe_avatar_aarav_1796239142060.jpg';

interface PromoVideoModalProps {
  open: boolean;
  shareUrl: string;
  onClose: () => void;
  onNotify: (msg: string) => void;
}

type ReelVariant = 1 | 2;

const WIDTH = 1080;
const HEIGHT = 1920;

const REEL_1_STARTS_MS = [0, 7391, 13983, 21183, 28065, 33482, 38728, 43839, 49107, 55548];
const REEL_1_DURATION_MS = 55548; // ~55.5 seconds synced with male studio voiceover
const REEL_1_CAPTIONS = [
  'India’s Next-Gen Social Creator Platform · VIBE TRIBE',
  'Share Photos, Tags, Mentions & Live Creator Profiles',
  'Nonstop Short Reels & 24-Hour Stories at Full Speed',
  'Pro Snap Studio · Live Cinema Filters, AR Frames & Stickers',
  'Real-Time Private Chats, Voice Notes & Group Communities',
  'Crystal-Clear HD Voice & Live Video Calls · Zero Lag',
  'Verified Blue Tick, Creator Store & 22 Indian Languages',
  'Built-In App Lock PIN, Fast OTP & Android APK v1.2.0',
  'Join Now · vibetribeofficial.in/download-apk',
];

const REEL_2_STARTS_MS = [0, 4976, 13425, 20948, 28089, 34091, 42568, 49848];
const REEL_2_DURATION_MS = 49848; // ~49.8 seconds synced with female creator voiceover
const REEL_2_CAPTIONS = [
  'Tired of Boring Feeds? Meet VIBE TRIBE — Fresh & Fast!',
  'Snap Studio: 100+ Cinema Filters & Smart Color Grading',
  'Viral Short Reels, 24h Stories & Trending Vibes Daily',
  'Free HD Voice & Video Calls With Zero Extra Charges',
  'Instant Voice Notes, Reply Threads & Emoji Reactions',
  'VIP Verified Blue Tick & Profile Visitors · From ₹19',
  'Download Free Android APK · Link in Bio @vibetribefoundation',
];

function getReelDuration(variant: ReelVariant): number {
  return variant === 1 ? REEL_1_DURATION_MS : REEL_2_DURATION_MS;
}

function getSceneTiming(
  safeElapsed: number,
  startsMs: number[]
): { sceneIndex: number; sceneLocal: number } {
  const count = startsMs.length - 1;
  for (let i = 0; i < count; i++) {
    const start = startsMs[i];
    const end = startsMs[i + 1];
    if (safeElapsed < end || i === count - 1) {
      const span = Math.max(1, end - start);
      return {
        sceneIndex: i,
        sceneLocal: Math.max(0, Math.min(1, (safeElapsed - start) / span)),
      };
    }
  }
  return { sceneIndex: 0, sceneLocal: 0 };
}

interface LoadedPromoAssets {
  logo: HTMLImageElement | null;
  hero: HTMLImageElement | null;
  studio: HTMLImageElement | null;
  skyline: HTMLImageElement | null;
  ananya: HTMLImageElement | null;
  kabir: HTMLImageElement | null;
  aarav: HTMLImageElement | null;
}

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

function drawCoverImage(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement | null,
  x: number,
  y: number,
  w: number,
  h: number,
  radius: number,
  zoom = 1
) {
  ctx.save();
  drawRoundedRect(ctx, x, y, w, h, radius);
  ctx.clip();
  if (img && img.complete && img.naturalWidth > 0) {
    const scale = Math.max(w / img.naturalWidth, h / img.naturalHeight) * zoom;
    const dw = img.naturalWidth * scale;
    const dh = img.naturalHeight * scale;
    ctx.drawImage(img, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
  } else {
    const g = ctx.createLinearGradient(x, y, x + w, y + h);
    g.addColorStop(0, '#3B1D7A');
    g.addColorStop(1, '#831843');
    ctx.fillStyle = g;
    ctx.fillRect(x, y, w, h);
  }
  ctx.restore();
}

function drawCircularAvatar(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement | null,
  cx: number,
  cy: number,
  radius: number,
  ring = true
) {
  if (ring) {
    const ringGrad = ctx.createLinearGradient(cx - radius, cy - radius, cx + radius, cy + radius);
    ringGrad.addColorStop(0, '#8B5CF6');
    ringGrad.addColorStop(0.5, '#EC4899');
    ringGrad.addColorStop(1, '#F59E0B');
    ctx.beginPath();
    ctx.arc(cx, cy, radius + 8, 0, Math.PI * 2);
    ctx.fillStyle = ringGrad;
    ctx.fill();
  }

  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.clip();
  if (img && img.complete && img.naturalWidth > 0) {
    const scale = Math.max((radius * 2) / img.naturalWidth, (radius * 2) / img.naturalHeight);
    const dw = img.naturalWidth * scale;
    const dh = img.naturalHeight * scale;
    ctx.drawImage(img, cx - dw / 2, cy - dh / 2, dw, dh);
  } else {
    ctx.fillStyle = '#312E81';
    ctx.fillRect(cx - radius, cy - radius, radius * 2, radius * 2);
  }
  ctx.restore();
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
  assets: LoadedPromoAssets,
  downloadHost: string,
  variant: ReelVariant = 1
) {
  if (variant === 2) {
    renderPromoReel2Frame(ctx, elapsedMs, assets, downloadHost);
    return;
  }
  const SCENE_COUNT = REEL_1_STARTS_MS.length - 1;
  const DURATION_MS = REEL_1_DURATION_MS;
  const safeElapsed = Math.max(0, elapsedMs % DURATION_MS);
  const t = safeElapsed / DURATION_MS;
  const { sceneIndex, sceneLocal } = getSceneTiming(safeElapsed, REEL_1_STARTS_MS);
  const enter = easeOutCubic(Math.min(1, sceneLocal / 0.22));
  const exitFade = sceneLocal > 0.9 ? Math.max(0, (1 - sceneLocal) / 0.1) : 1;
  const alpha = sceneIndex === 0 && sceneLocal < 0.3 ? 1 : enter * exitFade;

  // Dynamic deep midnight gradient per chapter
  const palettes: Array<[string, string, string]> = [
    ['#090717', '#1B0E3B', '#080614'],
    ['#0A0819', '#251042', '#090715'],
    ['#0C071A', '#2B0D36', '#090713'],
    ['#080B1C', '#141B4B', '#070814'],
    ['#0C0818', '#2C1143', '#070612'],
    ['#070B19', '#16164A', '#060812'],
    ['#0A071A', '#260E3C', '#070612'],
    ['#080B1A', '#132248', '#060711'],
    ['#0A0719', '#261047', '#080613'],
  ];
  const pal = palettes[sceneIndex] || palettes[0];

  const bg = ctx.createLinearGradient(0, 0, WIDTH, HEIGHT);
  bg.addColorStop(0, pal[0]);
  bg.addColorStop(0.5, pal[1]);
  bg.addColorStop(1, pal[2]);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, WIDTH, HEIGHT);

  // Ambient floating glows
  const orbX = WIDTH * (0.25 + 0.5 * Math.sin(t * Math.PI * 4));
  const orbY = HEIGHT * (0.28 + 0.14 * Math.cos(t * Math.PI * 3));
  const radial1 = ctx.createRadialGradient(orbX, orbY, 20, orbX, orbY, 540);
  radial1.addColorStop(0, 'rgba(139, 92, 246, 0.34)');
  radial1.addColorStop(1, 'rgba(139, 92, 246, 0)');
  ctx.fillStyle = radial1;
  ctx.fillRect(0, 0, WIDTH, HEIGHT);

  const orb2X = WIDTH * (0.75 - 0.45 * Math.sin(t * Math.PI * 3));
  const orb2Y = HEIGHT * (0.72 + 0.12 * Math.cos(t * Math.PI * 4));
  const radial2 = ctx.createRadialGradient(orb2X, orb2Y, 20, orb2X, orb2Y, 560);
  radial2.addColorStop(0, 'rgba(236, 72, 153, 0.28)');
  radial2.addColorStop(1, 'rgba(236, 72, 153, 0)');
  ctx.fillStyle = radial2;
  ctx.fillRect(0, 0, WIDTH, HEIGHT);

  // Top Header + 9 Story Progress Segments (55s)
  ctx.save();
  ctx.fillStyle = 'rgba(255,255,255,0.82)';
  ctx.font = '700 28px sans-serif';
  ctx.textAlign = 'center';
  const secNum = String(Math.floor(safeElapsed / 1000) + 1).padStart(2, '0');
  const totalSec = String(Math.round(DURATION_MS / 1000)).padStart(2, '0');
  ctx.fillText(`VIBE TRIBE · OFFICIAL REEL · 0:${secNum} / 0:${totalSec}`, WIDTH / 2, 118);

  const barWidth = 96;
  const barGap = 12;
  const startX = (WIDTH - (barWidth * SCENE_COUNT + barGap * (SCENE_COUNT - 1))) / 2;
  for (let i = 0; i < SCENE_COUNT; i++) {
    const bx = startX + i * (barWidth + barGap);
    ctx.fillStyle = 'rgba(255,255,255,0.22)';
    drawRoundedRect(ctx, bx, 152, barWidth, 8, 4);
    ctx.fill();
    const fillRatio = i < sceneIndex ? 1 : i === sceneIndex ? sceneLocal : 0;
    if (fillRatio > 0) {
      const segGrad = ctx.createLinearGradient(bx, 0, bx + barWidth, 0);
      segGrad.addColorStop(0, '#8B5CF6');
      segGrad.addColorStop(1, '#EC4899');
      ctx.fillStyle = segGrad;
      drawRoundedRect(ctx, bx, 152, barWidth * fillRatio, 8, 4);
      ctx.fill();
    }
  }
  ctx.restore();

  ctx.save();
  ctx.globalAlpha = alpha;
  const ySlide = (1 - enter) * 44;

  if (sceneIndex === 0) {
    // 0-5s: Brand Reveal with Logo + Pulse Rings
    const cx = WIDTH / 2;
    const cy = 640 + ySlide;

    for (let r = 0; r < 3; r++) {
      const pulse = (sceneLocal * 1.6 + r * 0.33) % 1;
      ctx.beginPath();
      ctx.arc(cx, cy, 185 + pulse * 185, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(236, 72, 153, ${(1 - pulse) * 0.5})`;
      ctx.lineWidth = 4;
      ctx.stroke();
    }

    drawCoverImage(ctx, assets.logo, cx - 165, cy - 165, 330, 330, 76, 1 + 0.04 * sceneLocal);

    ctx.textAlign = 'center';
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '800 112px sans-serif';
    ctx.fillText('VIBE TRIBE', WIDTH / 2, 1005 + ySlide);

    ctx.fillStyle = '#F9A8D4';
    ctx.font = '700 46px sans-serif';
    ctx.fillText('Your World, Your People.', WIDTH / 2, 1095 + ySlide);

    ctx.fillStyle = 'rgba(226, 232, 240, 0.92)';
    ctx.font = '600 34px sans-serif';
    ctx.fillText('Reels · Stories · Chat · HD Voice & Video Calls', WIDTH / 2, 1200 + ySlide);

    // Creator badge strip
    ctx.fillStyle = 'rgba(139, 92, 246, 0.25)';
    drawRoundedRect(ctx, 250, 1290 + ySlide, WIDTH - 500, 76, 38);
    ctx.fill();
    ctx.strokeStyle = 'rgba(167, 139, 250, 0.55)';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = '#E9D5FF';
    ctx.font = '600 30px sans-serif';
    ctx.fillText('✨ Created by Sudip Dutta', WIDTH / 2, 1339 + ySlide);
  } else if (sceneIndex === 1) {
    // 5-10s: Real Creator Community & Moments Showcase
    ctx.textAlign = 'center';
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '800 80px sans-serif';
    ctx.fillText('Share Every Moment', WIDTH / 2, 330 + ySlide);
    ctx.fillStyle = '#F472B6';
    ctx.font = '700 56px sans-serif';
    ctx.fillText('With Your Real Tribe', WIDTH / 2, 415 + ySlide);

    // Hero Community Photo Card with Ken Burns zoom
    const cardX = 110;
    const cardY = 490 + ySlide;
    const cardW = WIDTH - 220;
    const cardH = 740;
    drawCoverImage(ctx, assets.hero, cardX, cardY, cardW, cardH, 48, 1 + sceneLocal * 0.08);

    // Overlay gradient bottom caption on photo
    const capGrad = ctx.createLinearGradient(cardX, cardY + cardH - 220, cardX, cardY + cardH);
    capGrad.addColorStop(0, 'rgba(9,7,23,0)');
    capGrad.addColorStop(1, 'rgba(9,7,23,0.92)');
    ctx.fillStyle = capGrad;
    drawRoundedRect(ctx, cardX, cardY, cardW, cardH, 48);
    ctx.fill();

    // Overlapping creator avatars row
    drawCircularAvatar(ctx, assets.ananya, 220, cardY + cardH - 95, 52);
    drawCircularAvatar(ctx, assets.kabir, 305, cardY + cardH - 95, 52);
    drawCircularAvatar(ctx, assets.aarav, 390, cardY + cardH - 95, 52);

    ctx.textAlign = 'left';
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '700 34px sans-serif';
    ctx.fillText('Active Creators Online Now', 475, cardY + cardH - 102);
    ctx.fillStyle = '#CBD5E1';
    ctx.font = '500 28px sans-serif';
    ctx.fillText('Tap any @username to view full profile', 475, cardY + cardH - 58);

    ctx.textAlign = 'center';
    ctx.fillStyle = '#E2E8F0';
    ctx.font = '600 36px sans-serif';
    ctx.fillText('Photos · Reels · Tags · @Mentions · Comments', WIDTH / 2, 1340 + ySlide);
  } else if (sceneIndex === 2) {
    // 10-15s: Instagram-Style Live Activity Notifications
    ctx.textAlign = 'center';
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '800 80px sans-serif';
    ctx.fillText('Instant Social Alerts', WIDTH / 2, 340 + ySlide);
    ctx.fillStyle = '#FB7185';
    ctx.font = '700 50px sans-serif';
    ctx.fillText('Never Miss a Like, Follow or Comment', WIDTH / 2, 420 + ySlide);

    // Skyline Photo Card behind popup
    drawCoverImage(ctx, assets.skyline, 150, 520 + ySlide, WIDTH - 300, 620, 48, 1.02 + sceneLocal * 0.06);

    // Animated Red Instagram Notification Bubble
    const bounceY = 1080 + Math.sin(sceneLocal * Math.PI * 3) * 14 + ySlide;
    ctx.fillStyle = '#FF143C';
    drawRoundedRect(ctx, WIDTH / 2 - 280, bounceY, 560, 126, 54);
    ctx.fill();
    // Little pointer triangle above/below bubble
    ctx.beginPath();
    ctx.moveTo(WIDTH / 2 - 24, bounceY);
    ctx.lineTo(WIDTH / 2 + 24, bounceY);
    ctx.lineTo(WIDTH / 2, bounceY - 26);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#FFFFFF';
    ctx.font = '800 46px sans-serif';
    ctx.fillText('👤 18    ♥ 540    💬 49', WIDTH / 2, bounceY + 78);

    // Push banner pill below
    ctx.fillStyle = '#181236';
    drawRoundedRect(ctx, 130, 1280 + ySlide, WIDTH - 260, 156, 36);
    ctx.fill();
    ctx.strokeStyle = 'rgba(244, 114, 182, 0.45)';
    ctx.lineWidth = 3;
    ctx.stroke();

    drawCircularAvatar(ctx, assets.ananya, 215, 1358 + ySlide, 46, true);
    ctx.textAlign = 'left';
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '700 32px sans-serif';
    ctx.fillText('@ananya.sen liked & commented on your Reel', 288, 1344 + ySlide);
    ctx.fillStyle = '#F9A8D4';
    ctx.font = '500 28px sans-serif';
    ctx.fillText('Works inside & outside the app with push alerts!', 288, 1392 + ySlide);
  } else if (sceneIndex === 3) {
    // 15-20s: Snap Studio + 220+ Pro Camera Filters
    ctx.textAlign = 'center';
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '800 82px sans-serif';
    ctx.fillText('Pro Snap Studio', WIDTH / 2, 340 + ySlide);
    ctx.fillStyle = '#38BDF8';
    ctx.font = '700 52px sans-serif';
    ctx.fillText('220+ Filters & AI Color Grading', WIDTH / 2, 420 + ySlide);

    drawCoverImage(ctx, assets.studio, 130, 500 + ySlide, WIDTH - 260, 720, 48, 1 + sceneLocal * 0.08);

    const pills = ['Cinematic', 'Neon Seoul', 'Golden Hour', 'VHS Retro', 'HDR Pro'];
    const pStartX = 110;
    pills.forEach((label, idx) => {
      const px = pStartX + idx * 176;
      const py = 1280 + ySlide;
      const active = Math.floor(sceneLocal * pills.length) === idx;
      ctx.fillStyle = active ? '#EC4899' : '#1A143A';
      drawRoundedRect(ctx, px, py, 164, 72, 36);
      ctx.fill();
      ctx.fillStyle = '#FFFFFF';
      ctx.textAlign = 'center';
      ctx.font = '700 24px sans-serif';
      ctx.fillText(label, px + 82, py + 45);
    });

    ctx.textAlign = 'center';
    ctx.fillStyle = '#CBD5E1';
    ctx.font = '600 34px sans-serif';
    ctx.fillText('Record HD Reels · Add Trending Music · Go Viral', WIDTH / 2, 1445 + ySlide);
  } else if (sceneIndex === 4) {
    // 20-25s: 24h Music Stories & Trending Reels Feed
    ctx.textAlign = 'center';
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '800 80px sans-serif';
    ctx.fillText('24h Music Stories', WIDTH / 2, 340 + ySlide);
    ctx.fillStyle = '#A78BFA';
    ctx.font = '700 52px sans-serif';
    ctx.fillText('& Vertical Fullscreen Reels', WIDTH / 2, 420 + ySlide);

    const creators = [
      { img: assets.ananya, name: '@ananya.sen', card: assets.studio, x: 110 },
      { img: assets.kabir, name: '@kabir_frames', card: assets.skyline, x: 560 },
    ];
    creators.forEach((c, idx) => {
      const cardY = 520 + (idx % 2 === 0 ? 0 : 40) + ySlide;
      drawCoverImage(ctx, c.card, c.x, cardY, 410, 680, 42, 1.03 + sceneLocal * 0.05);
      drawCircularAvatar(ctx, c.img, c.x + 76, cardY + 76, 42);
      ctx.textAlign = 'left';
      ctx.fillStyle = '#FFFFFF';
      ctx.font = '700 28px sans-serif';
      ctx.fillText(c.name, c.x + 136, cardY + 86);
    });

    ctx.textAlign = 'center';
    ctx.fillStyle = '#F9A8D4';
    ctx.font = '700 36px sans-serif';
    ctx.fillText('♫ Now Playing: Midnight Vibe · Sync Lyrics & Tags', WIDTH / 2, 1345 + ySlide);
    ctx.fillStyle = '#CBD5E1';
    ctx.font = '500 32px sans-serif';
    ctx.fillText('Like, Comment, Download & Repost Reels to Stories', WIDTH / 2, 1415 + ySlide);
  } else if (sceneIndex === 5) {
    // 25-30s: Private Chat, Groups & Rich Media
    ctx.textAlign = 'center';
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '800 82px sans-serif';
    ctx.fillText('Fast Free Chat', WIDTH / 2, 340 + ySlide);
    ctx.fillStyle = '#34D399';
    ctx.font = '700 50px sans-serif';
    ctx.fillText('DMs · Group Rooms · GIFs · Voice Notes', WIDTH / 2, 420 + ySlide);

    const bubbles = [
      { left: true, img: assets.aarav, text: 'Hey! Have you joined VIBE TRIBE? 🔥', y: 580 },
      { left: false, img: assets.ananya, text: 'Yes! Loving the 220+ Reels filters 💜', y: 760 },
      { left: true, img: assets.aarav, text: 'No OTP hassles, pure speed & zero lag!', y: 940 },
      { left: false, img: assets.ananya, text: 'Let’s start a Group Video Call now! 🎥', y: 1120 },
    ];
    bubbles.forEach((b, idx) => {
      const appear = easeOutCubic(Math.max(0, Math.min(1, (sceneLocal - idx * 0.14) / 0.25)));
      ctx.save();
      ctx.globalAlpha = appear * alpha;
      const bw = 720;
      const bh = 128;
      const bx = b.left ? 185 : WIDTH - 185 - bw;
      drawCircularAvatar(ctx, b.img, b.left ? 115 : WIDTH - 115, b.y + 64 + ySlide, 44, false);
      ctx.fillStyle = b.left ? '#1D1838' : '#7C3AED';
      drawRoundedRect(ctx, bx, b.y + ySlide, bw, bh, 36);
      ctx.fill();
      ctx.fillStyle = '#FFFFFF';
      ctx.font = '600 32px sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(b.text, bx + 38, b.y + 76 + ySlide);
      ctx.restore();
    });

    ctx.textAlign = 'center';
    ctx.fillStyle = '#CBD5E1';
    ctx.font = '600 34px sans-serif';
    ctx.fillText('Message Reactions · Replies · Live Location · 22 Languages', WIDTH / 2, 1380 + ySlide);
  } else if (sceneIndex === 6) {
    // 30-35s: HD Voice & Video Calls Showcase
    ctx.textAlign = 'center';
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '800 80px sans-serif';
    ctx.fillText('HD Voice & Video Calls', WIDTH / 2, 340 + ySlide);
    ctx.fillStyle = '#A78BFA';
    ctx.font = '700 48px sans-serif';
    ctx.fillText('Encrypted WebRTC · Ringtone Outside App', WIDTH / 2, 420 + ySlide);

    // Dual video call split cards
    drawCoverImage(ctx, assets.kabir, 120, 520 + ySlide, 405, 620, 44, 1.04);
    drawCoverImage(ctx, assets.ananya, 555, 520 + ySlide, 405, 620, 44, 1.04);

    // Call status pill
    ctx.fillStyle = 'rgba(16, 185, 129, 0.22)';
    drawRoundedRect(ctx, 290, 1200 + ySlide, WIDTH - 580, 74, 37);
    ctx.fill();
    ctx.strokeStyle = 'rgba(52, 211, 153, 0.55)';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = '#6EE7B7';
    ctx.font = '700 32px monospace';
    ctx.fillText('● HD CALL CONNECTED · 01:24', WIDTH / 2, 1248 + ySlide);

    // Call Action Circle Icons
    const buttons = [
      { bg: '#272049', label: '🎙 Mute', x: 270 },
      { bg: '#272049', label: '🔄 Flip', x: 450 },
      { bg: '#272049', label: '🔊 Spk', x: 630 },
      { bg: '#E11D48', label: '📵 End', x: 810 },
    ];
    buttons.forEach((btn) => {
      ctx.fillStyle = btn.bg;
      drawRoundedRect(ctx, btn.x - 70, 1320 + ySlide, 140, 88, 44);
      ctx.fill();
      ctx.fillStyle = '#FFFFFF';
      ctx.font = '700 26px sans-serif';
      ctx.fillText(btn.label, btn.x, 1373 + ySlide);
    });
  } else if (sceneIndex === 7) {
    // 35-40s: Premium Creator Perks & Blue Verified Badge
    ctx.textAlign = 'center';
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '800 80px sans-serif';
    ctx.fillText('Stand Out Verified', WIDTH / 2, 340 + ySlide);
    ctx.fillStyle = '#38BDF8';
    ctx.font = '700 52px sans-serif';
    ctx.fillText('Official Creator Blue Badge ✓', WIDTH / 2, 420 + ySlide);

    const cardX = 120;
    const cardY = 540 + ySlide;
    const cardW = WIDTH - 240;
    const cardH = 740;
    ctx.fillStyle = '#14102E';
    drawRoundedRect(ctx, cardX, cardY, cardW, cardH, 48);
    ctx.fill();
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.5)';
    ctx.lineWidth = 4;
    ctx.stroke();

    drawCircularAvatar(ctx, assets.kabir, WIDTH / 2, cardY + 135, 80, true);
    ctx.fillStyle = '#FBBF24';
    ctx.font = '800 42px sans-serif';
    ctx.fillText('★ VIBE TRIBE PREMIUM ★', WIDTH / 2, cardY + 275);

    const perks = [
      '✓ Official Verified Blue Tick on Profile & Feed',
      '✓ 500+ Stylish Nickname Fonts & Neon Frames',
      '✓ All 220+ Pro Camera Filters & Effects',
      '✓ Ad-Free Experience & Priority Support',
    ];
    ctx.textAlign = 'left';
    ctx.fillStyle = '#F8FAFC';
    ctx.font = '600 33px sans-serif';
    perks.forEach((p, i) => {
      ctx.fillText(p, cardX + 64, cardY + 375 + i * 86);
    });
  } else {
    // 40-45s: Final CTA + Download Link + Founder Credit
    ctx.textAlign = 'center';
    drawCoverImage(ctx, assets.logo, WIDTH / 2 - 130, 340 + ySlide, 260, 260, 62, 1 + 0.04 * sceneLocal);

    ctx.fillStyle = '#FFFFFF';
    ctx.font = '800 96px sans-serif';
    ctx.fillText('JOIN VIBE TRIBE', WIDTH / 2, 730 + ySlide);

    ctx.fillStyle = '#F472B6';
    ctx.font = '700 46px sans-serif';
    ctx.fillText('100% Free Chat · Reels · Voice & Video Calls', WIDTH / 2, 815 + ySlide);

    // Creator avatars strip
    drawCircularAvatar(ctx, assets.ananya, WIDTH / 2 - 140, 955 + ySlide, 54);
    drawCircularAvatar(ctx, assets.kabir, WIDTH / 2, 955 + ySlide, 54);
    drawCircularAvatar(ctx, assets.aarav, WIDTH / 2 + 140, 955 + ySlide, 54);

    // CTA Button Graphic
    const btnGrad = ctx.createLinearGradient(140, 1080, WIDTH - 140, 1250);
    btnGrad.addColorStop(0, '#8B5CF6');
    btnGrad.addColorStop(1, '#EC4899');
    ctx.fillStyle = btnGrad;
    drawRoundedRect(ctx, 140, 1080 + ySlide, WIDTH - 280, 164, 42);
    ctx.fill();

    ctx.fillStyle = '#FFFFFF';
    ctx.font = '800 44px sans-serif';
    ctx.fillText('⬇  DOWNLOAD FREE ANDROID APK', WIDTH / 2, 1178 + ySlide);

    ctx.fillStyle = '#A5F3FC';
    ctx.font = '700 32px monospace';
    ctx.fillText(`${downloadHost}/download-apk`, WIDTH / 2, 1345 + ySlide);

    ctx.fillStyle = '#CBD5E1';
    ctx.font = '600 32px sans-serif';
    ctx.fillText('Link in Bio · Follow @vibetribefoundation · By Sudip Dutta', WIDTH / 2, 1430 + ySlide);
  }
  ctx.restore();

  // Broadcast Voiceover Caption Pill + Equalizer Waveform + Watermark Strip
  ctx.save();
  const caption = REEL_1_CAPTIONS[sceneIndex] || REEL_1_CAPTIONS[0];
  ctx.fillStyle = 'rgba(10, 8, 24, 0.72)';
  drawRoundedRect(ctx, 84, HEIGHT - 285, WIDTH - 168, 76, 38);
  ctx.fill();
  ctx.strokeStyle = 'rgba(236, 72, 153, 0.45)';
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.fillStyle = '#F8FAFC';
  ctx.textAlign = 'center';
  ctx.font = '700 27px sans-serif';
  ctx.fillText(caption, WIDTH / 2, HEIGHT - 238);

  // Subtle voiceover equalizer bars
  const barCount = 18;
  const eqGap = 10;
  const eqW = 8;
  const eqStart = (WIDTH - (barCount * eqW + (barCount - 1) * eqGap)) / 2;
  for (let b = 0; b < barCount; b++) {
    const wave =
      0.35 +
      0.65 * Math.abs(Math.sin((safeElapsed / 140) + b * 0.65) * Math.cos((safeElapsed / 230) - b * 0.3));
    const bh = 10 + wave * 28;
    const bx = eqStart + b * (eqW + eqGap);
    const by = HEIGHT - 154 - bh / 2;
    const eqGrad = ctx.createLinearGradient(0, by, 0, by + bh);
    eqGrad.addColorStop(0, '#EC4899');
    eqGrad.addColorStop(1, '#8B5CF6');
    ctx.fillStyle = eqGrad;
    drawRoundedRect(ctx, bx, by, eqW, bh, 4);
    ctx.fill();
  }

  ctx.fillStyle = 'rgba(255,255,255,0.72)';
  ctx.textAlign = 'center';
  ctx.font = '600 28px sans-serif';
  ctx.fillText(`${downloadHost} · Your World, Your People`, WIDTH / 2, HEIGHT - 84);
  ctx.restore();
}

function renderPromoReel2Frame(
  ctx: CanvasRenderingContext2D,
  elapsedMs: number,
  assets: LoadedPromoAssets,
  downloadHost: string
) {
  const SCENE_COUNT = REEL_2_STARTS_MS.length - 1;
  const DURATION_MS = REEL_2_DURATION_MS;
  const safeElapsed = Math.max(0, elapsedMs % DURATION_MS);
  const t = safeElapsed / DURATION_MS;
  const { sceneIndex, sceneLocal } = getSceneTiming(safeElapsed, REEL_2_STARTS_MS);
  const enter = easeOutCubic(Math.min(1, sceneLocal / 0.2));
  const exitFade = sceneLocal > 0.9 ? Math.max(0, (1 - sceneLocal) / 0.1) : 1;
  const alpha = sceneIndex === 0 && sceneLocal < 0.25 ? 1 : enter * exitFade;

  // Reel #2: Sunset Magenta / Electric Cyan / Royal Amber aesthetic
  const palettes: Array<[string, string, string]> = [
    ['#0D0417', '#350B42', '#10041C'],
    ['#041321', '#0F294D', '#060A18'],
    ['#1A0521', '#450E3F', '#0B0415'],
    ['#04171A', '#0A3B3D', '#050C14'],
    ['#120829', '#2C1354', '#080518'],
    ['#1A1004', '#3E2208', '#0C0806'],
    ['#100521', '#380C4A', '#080414'],
  ];
  const pal = palettes[sceneIndex] || palettes[0];
  const bg = ctx.createLinearGradient(0, 0, WIDTH, HEIGHT);
  bg.addColorStop(0, pal[0]);
  bg.addColorStop(0.55, pal[1]);
  bg.addColorStop(1, pal[2]);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, WIDTH, HEIGHT);

  // Diagonal kinetic neon aura beams
  ctx.save();
  const beam1 = ctx.createRadialGradient(
    WIDTH * (0.2 + 0.6 * Math.abs(Math.sin(t * Math.PI * 3))),
    HEIGHT * 0.22,
    20,
    WIDTH * 0.5,
    HEIGHT * 0.35,
    620
  );
  beam1.addColorStop(0, 'rgba(6, 182, 212, 0.28)');
  beam1.addColorStop(1, 'rgba(6, 182, 212, 0)');
  ctx.fillStyle = beam1;
  ctx.fillRect(0, 0, WIDTH, HEIGHT);

  const beam2 = ctx.createRadialGradient(
    WIDTH * (0.8 - 0.5 * Math.cos(t * Math.PI * 2)),
    HEIGHT * 0.74,
    20,
    WIDTH * 0.5,
    HEIGHT * 0.72,
    580
  );
  beam2.addColorStop(0, 'rgba(244, 63, 94, 0.28)');
  beam2.addColorStop(1, 'rgba(244, 63, 94, 0)');
  ctx.fillStyle = beam2;
  ctx.fillRect(0, 0, WIDTH, HEIGHT);
  ctx.restore();

  // Top Header + 7 Segmented Reel Progress Bars
  ctx.save();
  ctx.fillStyle = 'rgba(255,255,255,0.88)';
  ctx.font = '700 28px sans-serif';
  ctx.textAlign = 'center';
  const secNum = String(Math.floor(safeElapsed / 1000) + 1).padStart(2, '0');
  const totalSec = String(Math.round(DURATION_MS / 1000)).padStart(2, '0');
  ctx.fillText(`VIBE TRIBE · CREATOR EDITION · 0:${secNum} / 0:${totalSec}`, WIDTH / 2, 118);

  const barWidth = 124;
  const barGap = 14;
  const startX = (WIDTH - (barWidth * SCENE_COUNT + barGap * (SCENE_COUNT - 1))) / 2;
  for (let i = 0; i < SCENE_COUNT; i++) {
    const bx = startX + i * (barWidth + barGap);
    ctx.fillStyle = 'rgba(255,255,255,0.22)';
    drawRoundedRect(ctx, bx, 152, barWidth, 9, 4.5);
    ctx.fill();
    const fillRatio = i < sceneIndex ? 1 : i === sceneIndex ? sceneLocal : 0;
    if (fillRatio > 0) {
      const segGrad = ctx.createLinearGradient(bx, 0, bx + barWidth, 0);
      segGrad.addColorStop(0, '#06B6D4');
      segGrad.addColorStop(0.5, '#EC4899');
      segGrad.addColorStop(1, '#F59E0B');
      ctx.fillStyle = segGrad;
      drawRoundedRect(ctx, bx, 152, barWidth * fillRatio, 9, 4.5);
      ctx.fill();
    }
  }
  ctx.restore();

  ctx.save();
  ctx.globalAlpha = alpha;
  const ySlide = (1 - enter) * 42;

  if (sceneIndex === 0) {
    // Bold Viral Hook
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(244, 63, 94, 0.25)';
    drawRoundedRect(ctx, 210, 275 + ySlide, WIDTH - 420, 74, 37);
    ctx.fill();
    ctx.strokeStyle = 'rgba(251, 113, 133, 0.7)';
    ctx.lineWidth = 2.5;
    ctx.stroke();
    ctx.fillStyle = '#FDA4AF';
    ctx.font = '800 32px sans-serif';
    ctx.fillText('🔥 TIRED OF BORING SOCIAL APPS?', WIDTH / 2, 323 + ySlide);

    const cx = WIDTH / 2;
    const cy = 670 + ySlide;
    for (let r = 0; r < 3; r++) {
      const pulse = (sceneLocal * 1.8 + r * 0.33) % 1;
      ctx.beginPath();
      ctx.arc(cx, cy, 175 + pulse * 195, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(6, 182, 212, ${(1 - pulse) * 0.55})`;
      ctx.lineWidth = 5;
      ctx.stroke();
    }
    drawCoverImage(ctx, assets.logo, cx - 165, cy - 165, 330, 330, 78, 1 + 0.05 * sceneLocal);

    ctx.fillStyle = '#FFFFFF';
    ctx.font = '800 104px sans-serif';
    ctx.fillText('SWITCH TO', WIDTH / 2, 1020 + ySlide);

    const titleGrad = ctx.createLinearGradient(240, 1040, WIDTH - 240, 1140);
    titleGrad.addColorStop(0, '#22D3EE');
    titleGrad.addColorStop(0.5, '#F472B6');
    titleGrad.addColorStop(1, '#FBBF24');
    ctx.fillStyle = titleGrad;
    ctx.font = '900 116px sans-serif';
    ctx.fillText('VIBE TRIBE', WIDTH / 2, 1145 + ySlide);

    ctx.fillStyle = '#E2E8F0';
    ctx.font = '600 36px sans-serif';
    ctx.fillText('India’s Fresh Creator Hub · Built for Real Vibes', WIDTH / 2, 1255 + ySlide);
  } else if (sceneIndex === 1) {
    // 100+ Filters & AI Snap Studio
    ctx.textAlign = 'center';
    ctx.fillStyle = '#22D3EE';
    ctx.font = '800 44px sans-serif';
    ctx.fillText('✨ SNAP STUDIO PRO', WIDTH / 2, 300 + ySlide);
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '800 78px sans-serif';
    ctx.fillText('100+ Live Filters', WIDTH / 2, 390 + ySlide);

    drawCoverImage(ctx, assets.studio, 110, 465 + ySlide, WIDTH - 220, 740, 48, 1.02 + sceneLocal * 0.08);

    // Floating Preset Chips Row
    const presets = ['Velvet Noir', 'Tokyo Neon', 'Golden Glow', 'Cine Teal'];
    presets.forEach((p, idx) => {
      const px = 115 + idx * 218;
      const active = Math.floor(sceneLocal * presets.length) === idx;
      ctx.fillStyle = active ? '#06B6D4' : '#131C38';
      drawRoundedRect(ctx, px, 1255 + ySlide, 202, 74, 37);
      ctx.fill();
      ctx.fillStyle = active ? '#04121F' : '#E2E8F0';
      ctx.font = '800 25px sans-serif';
      ctx.fillText(p, px + 101, 1301 + ySlide);
    });

    ctx.fillStyle = '#CBD5E1';
    ctx.font = '600 34px sans-serif';
    ctx.fillText('Smart AI Color Grading · Zero Extra Apps Needed', WIDTH / 2, 1415 + ySlide);
  } else if (sceneIndex === 2) {
    // Viral Short Reels & Stories
    ctx.textAlign = 'center';
    ctx.fillStyle = '#F472B6';
    ctx.font = '800 44px sans-serif';
    ctx.fillText('🎬 NONSTOP ENTERTAINMENT', WIDTH / 2, 300 + ySlide);
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '800 76px sans-serif';
    ctx.fillText('Short Reels & Stories', WIDTH / 2, 390 + ySlide);

    const cards = [
      { card: assets.skyline, av: assets.ananya, handle: '@ananya.sen', x: 90, yOff: 30 },
      { card: assets.hero, av: assets.kabir, handle: '@kabir_vibes', x: 385, yOff: 0 },
      { card: assets.studio, av: assets.aarav, handle: '@aarav.lens', x: 680, yOff: 30 },
    ];
    cards.forEach((c) => {
      const cy = 485 + c.yOff + ySlide;
      drawCoverImage(ctx, c.card, c.x, cy, 310, 680, 38, 1.04 + sceneLocal * 0.05);
      drawCircularAvatar(ctx, c.av, c.x + 155, cy + 560, 44, true);
      ctx.fillStyle = 'rgba(10, 8, 24, 0.85)';
      drawRoundedRect(ctx, c.x + 35, cy + 615, 240, 46, 23);
      ctx.fill();
      ctx.fillStyle = '#FFFFFF';
      ctx.font = '700 24px sans-serif';
      ctx.fillText(c.handle, c.x + 155, cy + 646);
    });

    ctx.fillStyle = '#FDE68A';
    ctx.font = '700 36px sans-serif';
    ctx.fillText('Share 24h Stories · Trending Music · Discover Creators', WIDTH / 2, 1345 + ySlide);
  } else if (sceneIndex === 3) {
    // Free Crystal-Clear HD Calls
    ctx.textAlign = 'center';
    ctx.fillStyle = '#34D399';
    ctx.font = '800 44px sans-serif';
    ctx.fillText('📞 ZERO EXTRA CHARGES', WIDTH / 2, 300 + ySlide);
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '800 76px sans-serif';
    ctx.fillText('HD Voice & Video Calls', WIDTH / 2, 390 + ySlide);

    drawCoverImage(ctx, assets.ananya, 110, 495 + ySlide, 415, 650, 44, 1.03);
    drawCoverImage(ctx, assets.aarav, 555, 495 + ySlide, 415, 650, 44, 1.03);

    ctx.fillStyle = 'rgba(16, 185, 129, 0.25)';
    drawRoundedRect(ctx, 210, 1210 + ySlide, WIDTH - 420, 86, 43);
    ctx.fill();
    ctx.strokeStyle = 'rgba(52, 211, 153, 0.7)';
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.fillStyle = '#6EE7B7';
    ctx.font = '800 34px monospace';
    ctx.fillText('● ENCRYPTED HD VIDEO · 60 FPS', WIDTH / 2, 1265 + ySlide);

    ctx.fillStyle = '#CBD5E1';
    ctx.font = '600 34px sans-serif';
    ctx.fillText('Live Incoming Ringtone Even Outside App', WIDTH / 2, 1390 + ySlide);
  } else if (sceneIndex === 4) {
    // Smart Chat, Voice Notes & Emoji Reactions
    ctx.textAlign = 'center';
    ctx.fillStyle = '#A78BFA';
    ctx.font = '800 44px sans-serif';
    ctx.fillText('💬 REAL-TIME MESSAGING', WIDTH / 2, 300 + ySlide);
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '800 76px sans-serif';
    ctx.fillText('Voice Notes & Reactions', WIDTH / 2, 390 + ySlide);

    const msgs = [
      { left: true, av: assets.kabir, text: 'Bro new Reel filter is insane! 🔥😍', y: 530 },
      { left: false, av: assets.ananya, text: '🎙 Voice Note · 0:14  ılıllıılllı', y: 710 },
      { left: true, av: assets.kabir, text: '❤️ 😂 🔥  Reacted instantly!', y: 890 },
      { left: false, av: assets.ananya, text: 'Group call at 9 PM on VIBE TRIBE!', y: 1070 },
    ];
    msgs.forEach((m, idx) => {
      const appear = easeOutCubic(Math.max(0, Math.min(1, (sceneLocal - idx * 0.14) / 0.24)));
      ctx.save();
      ctx.globalAlpha = appear * alpha;
      const bw = 720;
      const bh = 128;
      const bx = m.left ? 185 : WIDTH - 185 - bw;
      drawCircularAvatar(ctx, m.av, m.left ? 115 : WIDTH - 115, m.y + 64 + ySlide, 44, false);
      ctx.fillStyle = m.left ? '#1D183C' : '#BE185D';
      drawRoundedRect(ctx, bx, m.y + ySlide, bw, bh, 36);
      ctx.fill();
      ctx.fillStyle = '#FFFFFF';
      ctx.font = '700 32px sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(m.text, bx + 36, m.y + 76 + ySlide);
      ctx.restore();
    });

    ctx.textAlign = 'center';
    ctx.fillStyle = '#E2E8F0';
    ctx.font = '600 34px sans-serif';
    ctx.fillText('Reply Threads · GIFs · Live Read Receipts', WIDTH / 2, 1345 + ySlide);
  } else if (sceneIndex === 5) {
    // VIP Blue Tick & Profile Visitors From ₹19
    ctx.textAlign = 'center';
    ctx.fillStyle = '#FBBF24';
    ctx.font = '800 44px sans-serif';
    ctx.fillText('👑 STAND OUT LIKE A STAR', WIDTH / 2, 300 + ySlide);
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '800 76px sans-serif';
    ctx.fillText('VIP Blue Tick · From ₹19', WIDTH / 2, 390 + ySlide);

    const cx = 120;
    const cy = 500 + ySlide;
    ctx.fillStyle = '#18102A';
    drawRoundedRect(ctx, cx, cy, WIDTH - 240, 740, 48);
    ctx.fill();
    ctx.strokeStyle = 'rgba(251, 191, 36, 0.7)';
    ctx.lineWidth = 4;
    ctx.stroke();

    drawCircularAvatar(ctx, assets.ananya, WIDTH / 2, cy + 140, 84, true);
    ctx.fillStyle = '#38BDF8';
    ctx.font = '800 42px sans-serif';
    ctx.fillText('✓ VERIFIED VIP CREATOR', WIDTH / 2, cy + 285);

    const perks = [
      '✓ Official Blue Badge Across Profile & Reels',
      '✓ See Exactly Who Viewed Your Profile',
      '✓ Custom Neon Profile Frames & Themes',
      '✓ Plans Starting At Just ₹19 Only',
    ];
    ctx.textAlign = 'left';
    ctx.fillStyle = '#F8FAFC';
    ctx.font = '600 32px sans-serif';
    perks.forEach((p, i) => {
      ctx.fillText(p, cx + 64, cy + 385 + i * 82);
    });
  } else {
    // Viral Download CTA
    ctx.textAlign = 'center';
    drawCoverImage(ctx, assets.logo, WIDTH / 2 - 135, 320 + ySlide, 270, 270, 64, 1 + 0.05 * sceneLocal);

    ctx.fillStyle = '#FFFFFF';
    ctx.font = '900 88px sans-serif';
    ctx.fillText('JOIN VIBE TRIBE', WIDTH / 2, 710 + ySlide);

    ctx.fillStyle = '#22D3EE';
    ctx.font = '700 44px sans-serif';
    ctx.fillText('Download Free Android APK Today!', WIDTH / 2, 795 + ySlide);

    drawCircularAvatar(ctx, assets.ananya, WIDTH / 2 - 140, 935 + ySlide, 54);
    drawCircularAvatar(ctx, assets.kabir, WIDTH / 2, 935 + ySlide, 54);
    drawCircularAvatar(ctx, assets.aarav, WIDTH / 2 + 140, 935 + ySlide, 54);

    const btnGrad = ctx.createLinearGradient(130, 1065, WIDTH - 130, 1235);
    btnGrad.addColorStop(0, '#06B6D4');
    btnGrad.addColorStop(0.5, '#EC4899');
    btnGrad.addColorStop(1, '#F59E0B');
    ctx.fillStyle = btnGrad;
    drawRoundedRect(ctx, 130, 1065 + ySlide, WIDTH - 260, 166, 44);
    ctx.fill();

    ctx.fillStyle = '#FFFFFF';
    ctx.font = '900 44px sans-serif';
    ctx.fillText('⬇  GET FREE APK IN BIO', WIDTH / 2, 1165 + ySlide);

    ctx.fillStyle = '#FDE68A';
    ctx.font = '700 32px monospace';
    ctx.fillText(`${downloadHost}/download-apk`, WIDTH / 2, 1335 + ySlide);

    ctx.fillStyle = '#CBD5E1';
    ctx.font = '600 32px sans-serif';
    ctx.fillText('Follow @vibetribefoundation · Built by Sudip Dutta', WIDTH / 2, 1420 + ySlide);
  }
  ctx.restore();

  // Caption + Equalizer + Footer
  ctx.save();
  const caption = REEL_2_CAPTIONS[sceneIndex] || REEL_2_CAPTIONS[0];
  ctx.fillStyle = 'rgba(8, 12, 28, 0.78)';
  drawRoundedRect(ctx, 84, HEIGHT - 285, WIDTH - 168, 76, 38);
  ctx.fill();
  ctx.strokeStyle = 'rgba(34, 211, 238, 0.55)';
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.fillStyle = '#F8FAFC';
  ctx.textAlign = 'center';
  ctx.font = '700 27px sans-serif';
  ctx.fillText(caption, WIDTH / 2, HEIGHT - 238);

  const barCount = 18;
  const eqGap = 10;
  const eqW = 8;
  const eqStart = (WIDTH - (barCount * eqW + (barCount - 1) * eqGap)) / 2;
  for (let b = 0; b < barCount; b++) {
    const wave =
      0.35 +
      0.65 * Math.abs(Math.sin((safeElapsed / 120) + b * 0.7) * Math.cos((safeElapsed / 195) - b * 0.35));
    const bh = 10 + wave * 30;
    const bx = eqStart + b * (eqW + eqGap);
    const by = HEIGHT - 154 - bh / 2;
    const eqGrad = ctx.createLinearGradient(0, by, 0, by + bh);
    eqGrad.addColorStop(0, '#22D3EE');
    eqGrad.addColorStop(1, '#F472B6');
    ctx.fillStyle = eqGrad;
    drawRoundedRect(ctx, bx, by, eqW, bh, 4);
    ctx.fill();
  }

  ctx.fillStyle = 'rgba(255,255,255,0.76)';
  ctx.textAlign = 'center';
  ctx.font = '600 28px sans-serif';
  ctx.fillText(`${downloadHost} · Your World, Your People`, WIDTH / 2, HEIGHT - 84);
  ctx.restore();
}

export function PromoVideoModal({
  open,
  shareUrl,
  onClose,
  onNotify,
}: PromoVideoModalProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const assetsRef = useRef<LoadedPromoAssets>({
    logo: null,
    hero: null,
    studio: null,
    skyline: null,
    ananya: null,
    kabir: null,
    aarav: null,
  });
  const rafRef = useRef<number | null>(null);
  const lastFrameTimeRef = useRef<number>(0);
  const elapsedRef = useRef<number>(0);

  const [reelVariant, setReelVariant] = useState<ReelVariant>(1);
  const [playing, setPlaying] = useState(true);
  const [musicEnabled, setMusicEnabled] = useState(true);
  const [progressPct, setProgressPct] = useState(0);
  const [recording, setRecording] = useState(false);
  const [recordProgressPct, setRecordProgressPct] = useState(0);
  const [exportedVideo, setExportedVideo] = useState<{ blob: Blob; url: string } | null>(null);

  const activeDurationMs = getReelDuration(reelVariant);

  const cleanHost = (() => {
    try {
      const host = new URL(shareUrl).host;
      if (!host || host.startsWith('localhost') || host.startsWith('127.0.0.1')) {
        return 'vibetribeofficial.in';
      }
      return host;
    } catch {
      return 'vibetribeofficial.in';
    }
  })();

  // Preload app logo & official showcase pics
  useEffect(() => {
    if (!open) return;
    const loadImg = (src: string) => {
      const img = new Image();
      img.src = src;
      return img;
    };
    assetsRef.current = {
      logo: loadImg('/app-icon.png'),
      hero: loadImg(heroCommunityImg),
      studio: loadImg(postStudioImg),
      skyline: loadImg(postSkylineImg),
      ananya: loadImg(avatarAnanyaImg),
      kabir: loadImg(avatarKabirImg),
      aarav: loadImg(avatarAaravImg),
    };
    return () => {
      assetsRef.current = {
        logo: null,
        hero: null,
        studio: null,
        skyline: null,
        ananya: null,
        kabir: null,
        aarav: null,
      };
    };
  }, [open]);

  useEffect(() => {
    return () => {
      if (exportedVideo?.url) {
        URL.revokeObjectURL(exportedVideo.url);
      }
    };
  }, [exportedVideo]);

  // Live preview voiceover + subtle background chord loop
  useEffect(() => {
    if (!open || !playing || !musicEnabled || recording) return;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;

    const voiceSrcUrl = reelVariant === 1 ? '/promo-voiceover.mp3' : '/promo-voiceover-2.mp3';
    const voiceAudio = new Audio(voiceSrcUrl);
    voiceAudio.volume = 0.95;
    voiceAudio.currentTime = Math.max(
      0,
      Math.min(Math.floor(activeDurationMs / 1000) - 1, elapsedRef.current / 1000)
    );
    voiceAudio.play().catch(() => {});

    let ctx: AudioContext | null = null;
    let timer: number | null = null;
    if (AudioCtx) {
      try {
        ctx = new AudioCtx();
        const notes =
          reelVariant === 1
            ? [261.63, 329.63, 392.0, 493.88, 392.0, 329.63, 293.66, 349.23, 440.0, 523.25]
            : [174.61, 207.65, 261.63, 311.13, 392.0, 311.13, 261.63, 207.65];
        let step = 0;
        timer = window.setInterval(() => {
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
            gain.gain.setValueAtTime(0.0005, now);
            gain.gain.exponentialRampToValueAtTime(0.025, now + 0.04);
            gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.42);
            osc.connect(gain);
            gain.connect(ctx.destination);
            osc.start(now);
            osc.stop(now + 0.44);
          } catch {
            // Ignore audio policy blocks
          }
        }, 500);
      } catch {
        ctx = null;
      }
    }

    return () => {
      try {
        voiceAudio.pause();
        voiceAudio.src = '';
      } catch {
        // Ignore cleanup
      }
      if (timer !== null) window.clearInterval(timer);
      ctx?.close().catch(() => {});
    };
  }, [open, playing, musicEnabled, recording, reelVariant, activeDurationMs]);

  // Animation render loop + deterministic frame hook for lossless high-FPS export
  useEffect(() => {
    if (!open || recording) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = window as unknown as {
      __vibeRenderPromoAtMs?: (ms: number, variantOverride?: ReelVariant) => string;
    };
    w.__vibeRenderPromoAtMs = (ms: number, variantOverride?: ReelVariant) => {
      const targetVariant = variantOverride ?? reelVariant;
      renderPromoFrame(ctx, ms, assetsRef.current, cleanHost, targetVariant);
      return canvas.toDataURL('image/jpeg', 0.92);
    };

    renderPromoFrame(ctx, elapsedRef.current, assetsRef.current, cleanHost, reelVariant);
    if (!playing) {
      return () => {
        delete w.__vibeRenderPromoAtMs;
      };
    }

    lastFrameTimeRef.current = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(100, now - lastFrameTimeRef.current);
      lastFrameTimeRef.current = now;
      elapsedRef.current = (elapsedRef.current + dt) % activeDurationMs;
      renderPromoFrame(ctx, elapsedRef.current, assetsRef.current, cleanHost, reelVariant);
      setProgressPct(Math.round((elapsedRef.current / activeDurationMs) * 100));
      rafRef.current = window.requestAnimationFrame(tick);
    };

    rafRef.current = window.requestAnimationFrame(tick);
    return () => {
      delete w.__vibeRenderPromoAtMs;
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [open, playing, recording, cleanHost, reelVariant, activeDurationMs]);

  if (!open) return null;

  function switchReel(next: ReelVariant) {
    if (recording || next === reelVariant) return;
    elapsedRef.current = 0;
    setProgressPct(0);
    setReelVariant(next);
  }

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

    const targetVariant = reelVariant;
    const targetDuration = getReelDuration(targetVariant);

    setRecording(true);
    setRecordProgressPct(0);

    let exportAudioCtx: AudioContext | null = null;
    let combinedStream: MediaStream;
    const canvasStream = canvas.captureStream(30);

    try {
      if (musicEnabled && window.AudioContext) {
        exportAudioCtx = new AudioContext();
        const dest = exportAudioCtx.createMediaStreamDestination();

        try {
          const voiceUrl = targetVariant === 1 ? '/promo-voiceover.mp3' : '/promo-voiceover-2.mp3';
          const voiceResp = await fetch(voiceUrl);
          if (voiceResp.ok) {
            const voiceBuf = await exportAudioCtx.decodeAudioData(await voiceResp.arrayBuffer());
            const voiceSrc = exportAudioCtx.createBufferSource();
            voiceSrc.buffer = voiceBuf;
            const voiceGain = exportAudioCtx.createGain();
            voiceGain.gain.value = 1.0;
            voiceSrc.connect(voiceGain);
            voiceGain.connect(dest);
            voiceSrc.start(exportAudioCtx.currentTime);
          }
        } catch {
          // Proceed with synth beat if voice fetch fails
        }

        const beatNotes =
          targetVariant === 1
            ? [261.63, 329.63, 392.0, 493.88, 392.0, 329.63, 293.66, 349.23, 440.0, 523.25]
            : [174.61, 207.65, 261.63, 311.13, 392.0, 311.13, 261.63, 207.65];
        const totalSteps = Math.ceil(targetDuration / 500);
        for (let idx = 0; idx < totalSteps; idx++) {
          const tSec = idx * 0.5;
          const osc = exportAudioCtx.createOscillator();
          const gain = exportAudioCtx.createGain();
          osc.type = 'triangle';
          osc.frequency.value = beatNotes[idx % beatNotes.length];
          gain.gain.setValueAtTime(0.0001, exportAudioCtx.currentTime + tSec);
          gain.gain.exponentialRampToValueAtTime(0.025, exportAudioCtx.currentTime + tSec + 0.04);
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
      videoBitsPerSecond: 4_000_000,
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
      renderPromoFrame(ctx, Math.min(elapsed, targetDuration - 1), assetsRef.current, cleanHost, targetVariant);
      const pct = Math.min(100, Math.round((elapsed / targetDuration) * 100));
      setRecordProgressPct(pct);
      setProgressPct(pct);

      if (elapsed < targetDuration) {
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
    a.download =
      targetVariant === 1
        ? 'VIBE-TRIBE-Instagram-Promo-55s-Voice.webm'
        : 'VIBE-TRIBE-Creator-Reel-2-50s-Voice.webm';
    document.body.appendChild(a);
    a.click();
    a.remove();

    setRecording(false);
    elapsedRef.current = 0;
    onNotify(`Reel #${targetVariant} downloaded! Ready for Instagram Reels.`);
  }

  async function handleShareExportedVideo() {
    if (!exportedVideo) return;
    const filename =
      reelVariant === 1
        ? 'VIBE-TRIBE-Instagram-Promo-55s-Voice.webm'
        : 'VIBE-TRIBE-Creator-Reel-2-50s-Voice.webm';
    const file = new File([exportedVideo.blob], filename, {
      type: 'video/webm',
    });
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
    onNotify('Promo video saved — select it in Instagram Reels, Shorts, or WhatsApp!');
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="VIBE TRIBE Promotion Video Studio"
      data-testid="promo-video-modal"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-md p-4 overflow-y-auto"
    >
      <div className="w-full max-w-2xl rounded-3xl bg-[#141028] border border-white/15 shadow-2xl p-5 sm:p-6 text-white space-y-4 my-auto">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <span className="w-10 h-10 rounded-2xl bg-gradient-to-tr from-[#8B5CF6] to-[#EC4899] flex items-center justify-center shrink-0">
              <Film className="w-5 h-5 text-white" />
            </span>
            <div className="min-w-0">
              <h3 className="font-display text-lg font-bold text-white truncate">
                Official VIBE TRIBE Instagram Reels (2 Videos)
              </h3>
              <p className="text-xs text-slate-400 truncate">
                1080×1920 Full HD Reels · Studio Male &amp; Female Voiceovers · Ready to Post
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

        {/* 2-Reel Switcher */}
        <div className="grid grid-cols-2 gap-2 p-1 rounded-2xl bg-[#0B0918] border border-white/10">
          <button
            type="button"
            disabled={recording}
            onClick={() => switchReel(1)}
            className={`min-h-[40px] px-3 rounded-xl text-xs font-bold transition-all ${
              reelVariant === 1
                ? 'bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-white shadow'
                : 'text-slate-300 hover:text-white hover:bg-white/5'
            }`}
          >
            Reel #1 · Full Showcase (55s)
          </button>
          <button
            type="button"
            disabled={recording}
            onClick={() => switchReel(2)}
            className={`min-h-[40px] px-3 rounded-xl text-xs font-bold transition-all ${
              reelVariant === 2
                ? 'bg-gradient-to-r from-[#06B6D4] via-[#EC4899] to-[#F59E0B] text-white shadow'
                : 'text-slate-300 hover:text-white hover:bg-white/5'
            }`}
          >
            Reel #2 · Creator &amp; VIP (50s)
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-5 items-center">
          <div className="mx-auto w-full max-w-[260px] rounded-3xl overflow-hidden border border-white/15 bg-[#090717] shadow-xl">
            <canvas
              ref={canvasRef}
              width={WIDTH}
              height={HEIGHT}
              data-testid="promo-video-canvas"
              className="w-full aspect-[9/16] block"
            />
          </div>

          <div className="space-y-4">
            <div className="p-4 rounded-2xl bg-[#0B0918] border border-white/10 space-y-3">
              <div className="flex items-center justify-between text-xs text-slate-300">
                <span>
                  {reelVariant === 1 ? 'Reel #1 (55s · Male Voice)' : 'Reel #2 (50s · Female Voice)'}
                </span>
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
                  aria-label={musicEnabled ? 'Mute promo voice & music' : 'Enable promo voice & music'}
                  className="min-h-[40px] min-w-[40px] rounded-xl bg-white/10 hover:bg-white/15 text-violet-200 flex items-center justify-center disabled:opacity-50"
                >
                  {musicEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <div className="space-y-2">
              <a
                href="/download-promo-video"
                download="VIBE-TRIBE-Pro-Promo-55s.mp4"
                onClick={() => onNotify('Downloading Reel #1 (55s HD Studio MP4)...')}
                className="w-full min-h-[44px] px-4 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] hover:opacity-95 text-xs font-bold text-white flex items-center justify-center gap-2 shadow-lg"
              >
                <Download className="w-4 h-4" />
                Download Reel #1 · 55s Showcase (MP4)
              </a>

              <a
                href="/download-promo-video-2"
                download="VIBE-TRIBE-Creator-Reel-2-50s.mp4"
                onClick={() => onNotify('Downloading Reel #2 (50s Creator & VIP HD MP4)...')}
                className="w-full min-h-[44px] px-4 rounded-xl bg-gradient-to-r from-[#06B6D4] via-[#EC4899] to-[#F59E0B] hover:opacity-95 text-xs font-bold text-white flex items-center justify-center gap-2 shadow-lg"
              >
                <Download className="w-4 h-4" />
                Download Reel #2 · 50s Creator VIP (MP4)
              </a>

              <button
                type="button"
                disabled={recording}
                onClick={handleExportVideo}
                className="w-full min-h-[40px] px-4 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-xs font-semibold text-white flex items-center justify-center gap-2 disabled:opacity-70"
              >
                <Film className="w-4 h-4" />
                {recording
                  ? `Rendering Reel #${reelVariant} (${recordProgressPct}%)...`
                  : `Re-Record Reel #${reelVariant} Live WebM`}
              </button>

              {exportedVideo && (
                <button
                  type="button"
                  onClick={handleShareExportedVideo}
                  className="w-full min-h-[42px] px-4 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/35 text-xs font-semibold text-emerald-200 flex items-center justify-center gap-2"
                >
                  <Share2 className="w-4 h-4" />
                  Share Video to Instagram / WhatsApp
                </button>
              )}

              <div className="p-3 rounded-2xl bg-[#0B0918] border border-cyan-400/25 space-y-2">
                <p className="text-[11px] font-bold text-cyan-200">
                  Uptodown Store Kit (3 Pics + 16:9 Landscape Video)
                </p>
                <div className="grid grid-cols-3 gap-1.5">
                  {[1, 2, 3].map((n) => (
                    <a
                      key={n}
                      href={`/api/uptodown/asset/screen-${n}.png?download=1`}
                      download={`VIBE-TRIBE-Uptodown-Screenshot-${n}.png`}
                      onClick={() => onNotify(`Downloading Uptodown Screenshot ${n} (PNG)...`)}
                      className="min-h-[34px] px-2 rounded-lg bg-white/10 hover:bg-white/15 text-[11px] font-semibold text-white flex items-center justify-center gap-1"
                    >
                      <Download className="w-3 h-3" />
                      Pic {n}
                    </a>
                  ))}
                </div>
                <a
                  href="/api/uptodown/asset/promo-video.mp4?download=1"
                  download="VIBE-TRIBE-Uptodown-Promo-16x9.mp4"
                  onClick={() => onNotify('Downloading Uptodown 16:9 Promo Video (1280×720 MP4)...')}
                  className="w-full min-h-[36px] px-3 rounded-xl bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-400/35 text-[11px] font-bold text-cyan-100 flex items-center justify-center gap-1.5"
                >
                  <Download className="w-3.5 h-3.5" />
                  Download Uptodown 16:9 Promo Video (MP4)
                </a>
              </div>

              <p className="text-[11px] text-slate-400 leading-relaxed">
                Both 1080×1920 30fps HD Reels include synced Hindi-English studio voiceovers, upbeat music &amp; APK link (<span className="text-slate-200 font-mono">{cleanHost}/download-apk</span>).
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
