export interface StudioEffect {
  id: string;
  name: string;
  tier: 'free' | 'premium';
  badge: string;
  cssFilterExtra: string;
  overlayGradient: string;
  mixBlendMode: 'screen' | 'overlay' | 'color-dodge' | 'soft-light' | 'hard-light' | 'normal';
  scanlines?: boolean;
  rgbSplit?: boolean;
  grainOpacity?: number;
  vignetteOpacity?: number;
  blurPx?: number;
  accentColor: string;
}

export const EFFECTS_CATALOG: StudioEffect[] = [
  { id: 'cinematic-glow', name: 'Cinematic Glow', tier: 'free', badge: 'Glow', cssFilterExtra: 'contrast(1.08) brightness(1.04)', overlayGradient: 'radial-gradient(circle at 50% 45%, rgba(251,191,36,0.22), rgba(15,23,42,0.35))', mixBlendMode: 'soft-light', vignetteOpacity: 0.35, accentColor: '#F59E0B' },
  { id: 'neon-glow', name: 'Neon Glow', tier: 'premium', badge: 'Neon', cssFilterExtra: 'saturate(1.38) contrast(1.16)', overlayGradient: 'linear-gradient(135deg, rgba(168,85,247,0.34), rgba(6,182,212,0.28))', mixBlendMode: 'screen', accentColor: '#A855F7' },
  { id: 'vintage-film', name: 'Vintage Film', tier: 'free', badge: 'Film', cssFilterExtra: 'sepia(0.28) contrast(1.06)', overlayGradient: 'linear-gradient(180deg, rgba(245,158,11,0.16), rgba(68,64,60,0.28))', mixBlendMode: 'overlay', grainOpacity: 0.2, vignetteOpacity: 0.3, accentColor: '#D97706' },
  { id: 'soft-blur', name: 'Soft Blur', tier: 'free', badge: 'Bloom', cssFilterExtra: 'brightness(1.07) contrast(0.95)', overlayGradient: 'radial-gradient(circle, rgba(255,255,255,0.18), rgba(236,72,153,0.12))', mixBlendMode: 'screen', blurPx: 0.8, accentColor: '#F472B6' },
  { id: 'dreamy-light', name: 'Dreamy Light', tier: 'free', badge: 'Dream', cssFilterExtra: 'brightness(1.1) saturate(1.14)', overlayGradient: 'radial-gradient(circle at 22% 20%, rgba(254,240,138,0.32), transparent 60%)', mixBlendMode: 'screen', accentColor: '#FDE047' },
  { id: 'golden-hour-fx', name: 'Golden Hour', tier: 'free', badge: 'Sun', cssFilterExtra: 'sepia(0.18) saturate(1.22)', overlayGradient: 'linear-gradient(125deg, rgba(251,146,60,0.32), rgba(250,204,21,0.14))', mixBlendMode: 'soft-light', accentColor: '#FB923C' },
  { id: 'retro-vhs', name: 'Retro VHS', tier: 'premium', badge: 'VHS', cssFilterExtra: 'contrast(1.14) saturate(1.2)', overlayGradient: 'linear-gradient(180deg, rgba(239,68,68,0.16), rgba(59,130,246,0.18))', mixBlendMode: 'overlay', scanlines: true, rgbSplit: true, grainOpacity: 0.22, accentColor: '#EF4444' },
  { id: '3d-depth', name: '3D Depth', tier: 'premium', badge: '3D', cssFilterExtra: 'contrast(1.22) saturate(1.12)', overlayGradient: 'radial-gradient(circle at center, transparent 48%, rgba(15,23,42,0.52) 100%)', mixBlendMode: 'normal', rgbSplit: true, vignetteOpacity: 0.45, accentColor: '#38BDF8' },
  { id: 'rgb-split', name: 'RGB Split', tier: 'premium', badge: 'RGB', cssFilterExtra: 'contrast(1.18) saturate(1.25)', overlayGradient: 'linear-gradient(90deg, rgba(239,68,68,0.22), transparent 50%, rgba(34,211,238,0.22))', mixBlendMode: 'screen', rgbSplit: true, accentColor: '#22D3EE' },
  { id: 'glitch', name: 'Glitch', tier: 'premium', badge: 'Glitch', cssFilterExtra: 'contrast(1.25) hue-rotate(8deg)', overlayGradient: 'repeating-linear-gradient(0deg, rgba(236,72,153,0.16) 0px, transparent 3px, rgba(34,211,238,0.14) 6px)', mixBlendMode: 'screen', scanlines: true, rgbSplit: true, accentColor: '#EC4899' },
  { id: 'film-grain', name: 'Film Grain', tier: 'premium', badge: 'Grain', cssFilterExtra: 'contrast(1.14) saturate(0.95)', overlayGradient: 'radial-gradient(circle, rgba(255,255,255,0.06), rgba(0,0,0,0.25))', mixBlendMode: 'overlay', grainOpacity: 0.34, vignetteOpacity: 0.28, accentColor: '#A1A1AA' },
  { id: 'cyberpunk', name: 'Cyberpunk', tier: 'premium', badge: 'Cyber', cssFilterExtra: 'contrast(1.3) saturate(1.45) hue-rotate(190deg)', overlayGradient: 'linear-gradient(135deg, rgba(217,70,239,0.32), rgba(6,182,212,0.34))', mixBlendMode: 'color-dodge', scanlines: true, accentColor: '#D946EF' },
  { id: 'chrome-shine', name: 'Chrome Shine', tier: 'premium', badge: 'Chrome', cssFilterExtra: 'contrast(1.35) grayscale(0.42) brightness(1.08)', overlayGradient: 'linear-gradient(120deg, rgba(255,255,255,0.28), rgba(148,163,184,0.16), rgba(255,255,255,0.22))', mixBlendMode: 'hard-light', accentColor: '#E2E8F0' },
  { id: 'aurora-glow', name: 'Aurora Glow', tier: 'premium', badge: 'Aurora', cssFilterExtra: 'brightness(1.06) saturate(1.28)', overlayGradient: 'linear-gradient(160deg, rgba(16,185,129,0.28), rgba(139,92,246,0.28), rgba(56,189,248,0.22))', mixBlendMode: 'screen', accentColor: '#10B981' },
  { id: 'color-pop', name: 'Color Pop', tier: 'premium', badge: 'Pop', cssFilterExtra: 'saturate(1.65) contrast(1.16)', overlayGradient: 'radial-gradient(circle, rgba(255,255,255,0.08), rgba(124,58,237,0.14))', mixBlendMode: 'overlay', accentColor: '#8B5CF6' },
  { id: 'motion-blur', name: 'Motion Blur', tier: 'premium', badge: 'Motion', cssFilterExtra: 'contrast(1.1) brightness(1.04)', overlayGradient: 'linear-gradient(90deg, rgba(255,255,255,0.14), transparent 30%, transparent 70%, rgba(255,255,255,0.14))', mixBlendMode: 'screen', blurPx: 1.3, accentColor: '#60A5FA' },
  { id: 'holographic', name: 'Holographic', tier: 'premium', badge: 'Holo', cssFilterExtra: 'saturate(1.32) brightness(1.08)', overlayGradient: 'linear-gradient(135deg, rgba(244,114,182,0.28), rgba(56,189,248,0.26), rgba(250,204,21,0.22))', mixBlendMode: 'screen', accentColor: '#38BDF8' },
  { id: 'prism-light', name: 'Prism Light', tier: 'premium', badge: 'Prism', cssFilterExtra: 'brightness(1.08) contrast(1.12)', overlayGradient: 'conic-gradient(from 45deg at 80% 20%, rgba(236,72,153,0.32), rgba(56,189,248,0.28), rgba(250,204,21,0.24), transparent)', mixBlendMode: 'screen', accentColor: '#F43F5E' },
  { id: 'soft-pastel', name: 'Soft Pastel', tier: 'premium', badge: 'Pastel', cssFilterExtra: 'brightness(1.12) contrast(0.92) saturate(1.12)', overlayGradient: 'linear-gradient(180deg, rgba(216,180,254,0.28), rgba(253,186,116,0.22))', mixBlendMode: 'soft-light', accentColor: '#C084FC' },
  { id: 'night-vision', name: 'Night Vision', tier: 'premium', badge: 'Night', cssFilterExtra: 'contrast(1.35) brightness(1.08) hue-rotate(85deg) saturate(1.4)', overlayGradient: 'radial-gradient(circle, rgba(16,185,129,0.24), rgba(6,78,59,0.55))', mixBlendMode: 'screen', scanlines: true, vignetteOpacity: 0.5, accentColor: '#22C55E' },
  { id: 'glass-reflection', name: 'Glass Reflection', tier: 'premium', badge: 'Glass', cssFilterExtra: 'brightness(1.06) contrast(1.08)', overlayGradient: 'linear-gradient(115deg, rgba(255,255,255,0.32) 0%, transparent 38%, rgba(255,255,255,0.18) 55%, transparent 72%)', mixBlendMode: 'screen', accentColor: '#CBD5E1' },
  { id: 'anime-inspired', name: 'Anime-inspired Effect', tier: 'premium', badge: 'Anime', cssFilterExtra: 'saturate(1.42) contrast(1.18) brightness(1.08)', overlayGradient: 'radial-gradient(circle at 20% 20%, rgba(244,114,182,0.26), rgba(99,102,241,0.20))', mixBlendMode: 'soft-light', accentColor: '#EC4899' },
];

export interface EditableTemplate {
  id: string;
  name: string;
  tier: 'free' | 'premium';
  bgGradient: string;
  frameColor: string;
  textColor: string;
  accentColor: string;
  defaultHeadline: string;
  defaultSubline: string;
  defaultStickers: string[];
  fontStyle: 'editorial' | 'modern' | 'mono' | 'serif';
}

export const TEMPLATES_CATALOG: EditableTemplate[] = [
  { id: 'minimal-profile', name: 'Minimal Profile', tier: 'free', bgGradient: 'linear-gradient(135deg, #0F172A, #1E293B)', frameColor: '#38BDF8', textColor: '#F8FAFC', accentColor: '#38BDF8', defaultHeadline: 'Daily Vibe Check', defaultSubline: 'VIBE TRIBE Creator', defaultStickers: ['✨', '🤍'], fontStyle: 'modern' },
  { id: 'luxury-black', name: 'Luxury Black', tier: 'premium', bgGradient: 'linear-gradient(145deg, #050507, #18181B)', frameColor: '#FBBF24', textColor: '#FEF3C7', accentColor: '#F59E0B', defaultHeadline: 'Luxury Noir', defaultSubline: 'Exclusive Edition', defaultStickers: ['👑', '🖤'], fontStyle: 'editorial' },
  { id: 'neon-cyber', name: 'Neon Cyber', tier: 'premium', bgGradient: 'linear-gradient(135deg, #1E1B4B, #3B0764)', frameColor: '#22D3EE', textColor: '#ECFEFF', accentColor: '#D946EF', defaultHeadline: 'CYBER TRIBE', defaultSubline: 'Night Signals', defaultStickers: ['⚡', '🪩'], fontStyle: 'mono' },
  { id: 'aesthetic-pink', name: 'Aesthetic Pink', tier: 'free', bgGradient: 'linear-gradient(135deg, #4C0519, #831843)', frameColor: '#F472B6', textColor: '#FCE7F3', accentColor: '#FB7185', defaultHeadline: 'Soft Moments', defaultSubline: 'Dreaming in Rose', defaultStickers: ['🌸', '💫'], fontStyle: 'serif' },
  { id: 'dark-cinematic', name: 'Dark Cinematic', tier: 'free', bgGradient: 'linear-gradient(180deg, #020617, #0F172A)', frameColor: '#94A3B8', textColor: '#F1F5F9', accentColor: '#818CF8', defaultHeadline: 'Scene 24 · Take 1', defaultSubline: 'After Hours', defaultStickers: ['🎬', '🌙'], fontStyle: 'editorial' },
  { id: 'golden-luxury', name: 'Golden Luxury', tier: 'premium', bgGradient: 'linear-gradient(135deg, #271A06, #451A03)', frameColor: '#FDE047', textColor: '#FEF9C3', accentColor: '#FBBF24', defaultHeadline: 'Golden Era', defaultSubline: '24K Vibe Tribe', defaultStickers: ['✨', '🏆'], fontStyle: 'editorial' },
  { id: 'blue-ocean', name: 'Blue Ocean', tier: 'free', bgGradient: 'linear-gradient(135deg, #082F49, #0369A1)', frameColor: '#38BDF8', textColor: '#E0F2FE', accentColor: '#22D3EE', defaultHeadline: 'Ocean Horizon', defaultSubline: 'Salt & Breeze', defaultStickers: ['🌊', '🐚'], fontStyle: 'modern' },
  { id: 'retro-vintage', name: 'Retro Vintage', tier: 'premium', bgGradient: 'linear-gradient(135deg, #292524, #78350F)', frameColor: '#FDBA74', textColor: '#FFF7ED', accentColor: '#EA580C', defaultHeadline: '1998 Memories', defaultSubline: '35mm Archive', defaultStickers: ['🎞️', '📻'], fontStyle: 'mono' },
  { id: 'modern-gradient', name: 'Modern Gradient', tier: 'free', bgGradient: 'linear-gradient(135deg, #4338CA, #9333EA)', frameColor: '#C084FC', textColor: '#FAF5FF', accentColor: '#F472B6', defaultHeadline: 'Fresh Drop', defaultSubline: 'Stay Connected', defaultStickers: ['💜', '🔥'], fontStyle: 'modern' },
  { id: 'glassmorphism', name: 'Glassmorphism', tier: 'premium', bgGradient: 'linear-gradient(135deg, #1E293B, #312E81)', frameColor: '#E2E8F0', textColor: '#FFFFFF', accentColor: '#A5B4FC', defaultHeadline: 'Crystal Frame', defaultSubline: 'Pure Clarity', defaultStickers: ['💎', '🫧'], fontStyle: 'modern' },
  { id: 'sunset-vibes', name: 'Sunset Vibes', tier: 'premium', bgGradient: 'linear-gradient(135deg, #7C2D12, #BE185D)', frameColor: '#FDBA74', textColor: '#FFF1F2', accentColor: '#FB923C', defaultHeadline: 'Golden Dusk', defaultSubline: 'Sunset Blvd', defaultStickers: ['🌇', '🧡'], fontStyle: 'serif' },
  { id: 'royal-purple', name: 'Royal Purple', tier: 'premium', bgGradient: 'linear-gradient(135deg, #2E1065, #581C87)', frameColor: '#C084FC', textColor: '#F3E8FF', accentColor: '#A855F7', defaultHeadline: 'Royal Crown', defaultSubline: 'VIBE TRIBE VIP', defaultStickers: ['👑', '💜'], fontStyle: 'editorial' },
  { id: 'street-style', name: 'Street Style', tier: 'premium', bgGradient: 'linear-gradient(135deg, #18181B, #3F3F46)', frameColor: '#F43F5E', textColor: '#FAFAFA', accentColor: '#FB7185', defaultHeadline: 'STREET DROP', defaultSubline: 'Urban Dispatch', defaultStickers: ['🧢', '🛹'], fontStyle: 'mono' },
  { id: 'minimal-white', name: 'Minimal White', tier: 'premium', bgGradient: 'linear-gradient(135deg, #E2E8F0, #FFFFFF)', frameColor: '#0F172A', textColor: '#0F172A', accentColor: '#6366F1', defaultHeadline: 'Studio Clean', defaultSubline: 'Less is More', defaultStickers: ['🕊️', '🖤'], fontStyle: 'editorial' },
  { id: 'nature-green', name: 'Nature Green', tier: 'premium', bgGradient: 'linear-gradient(135deg, #064E3B, #047857)', frameColor: '#34D399', textColor: '#ECFDF5', accentColor: '#10B981', defaultHeadline: 'Wild Botanical', defaultSubline: 'Earth & Dew', defaultStickers: ['🌿', '🦋'], fontStyle: 'serif' },
  { id: 'futuristic-tech', name: 'Futuristic Tech', tier: 'premium', bgGradient: 'linear-gradient(135deg, #020617, #0F766E)', frameColor: '#2DD4BF', textColor: '#CCFBF1', accentColor: '#14B8A6', defaultHeadline: 'SYS://NEXT', defaultSubline: 'Future Mode On', defaultStickers: ['🚀', '⚡'], fontStyle: 'mono' },
  { id: 'pastel-dream', name: 'Pastel Dream', tier: 'premium', bgGradient: 'linear-gradient(135deg, #701A75, #4338CA)', frameColor: '#F9A8D4', textColor: '#FDF2F8', accentColor: '#F472B6', defaultHeadline: 'Cloud Pastel', defaultSubline: 'Soft Aesthetic', defaultStickers: ['☁️', '🎀'], fontStyle: 'serif' },
  { id: 'chrome-silver', name: 'Chrome Silver', tier: 'premium', bgGradient: 'linear-gradient(135deg, #334155, #64748B)', frameColor: '#F8FAFC', textColor: '#F8FAFC', accentColor: '#CBD5E1', defaultHeadline: 'LIQUID METAL', defaultSubline: 'Chrome Edit', defaultStickers: ['🪩', '🩶'], fontStyle: 'modern' },
  { id: 'midnight-blue', name: 'Midnight Blue', tier: 'premium', bgGradient: 'linear-gradient(135deg, #020617, #1E3A8A)', frameColor: '#60A5FA', textColor: '#DBEAFE', accentColor: '#3B82F6', defaultHeadline: 'Midnight Signal', defaultSubline: '2:00 AM', defaultStickers: ['🌌', '✨'], fontStyle: 'editorial' },
  { id: 'artistic-abstract', name: 'Artistic Abstract', tier: 'premium', bgGradient: 'linear-gradient(135deg, #7C2D12, #4C1D95)', frameColor: '#FDE047', textColor: '#FEFCE8', accentColor: '#F59E0B', defaultHeadline: 'Canvas Muse', defaultSubline: 'Gallery Edition', defaultStickers: ['🎨', '✨'], fontStyle: 'serif' },
  { id: 'creator-spotlight', name: 'Creator Spotlight', tier: 'premium', bgGradient: 'linear-gradient(135deg, #1E1B4B, #831843)', frameColor: '#38BDF8', textColor: '#FFFFFF', accentColor: '#EC4899', defaultHeadline: 'Creator Spotlight', defaultSubline: 'Featured on VIBE TRIBE', defaultStickers: ['🌟', '🎙️'], fontStyle: 'modern' },
  { id: 'premium-story-frame', name: 'Premium Story Frame', tier: 'premium', bgGradient: 'linear-gradient(135deg, #311042, #1D4ED8)', frameColor: '#38BDF8', textColor: '#F8FAFC', accentColor: '#A855F7', defaultHeadline: '24H VIP Story', defaultSubline: 'Exclusive Drop', defaultStickers: ['💎', '👑'], fontStyle: 'editorial' },
];

export function canUseEffect(effect: StudioEffect, isPremium: boolean): boolean {
  return effect.tier === 'free' || isPremium;
}

export function canUseTemplate(template: EditableTemplate, isPremium: boolean): boolean {
  return template.tier === 'free' || isPremium;
}

export function applyCanvasEffectOverlay(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  effect: StudioEffect,
  intensity = 100
): void {
  const alpha = Math.max(0, Math.min(1, intensity / 100));
  if (alpha <= 0) return;

  ctx.save();
  if (effect.rgbSplit) {
    ctx.globalAlpha = 0.22 * alpha;
    ctx.fillStyle = 'rgba(239, 68, 68, 0.35)';
    ctx.fillRect(0, 0, Math.max(4, width * 0.014), height);
    ctx.fillStyle = 'rgba(34, 211, 238, 0.35)';
    ctx.fillRect(width - Math.max(4, width * 0.014), 0, Math.max(4, width * 0.014), height);
  }

  // Smooth radial/linear ambient tint matching effect accent
  const grad = ctx.createLinearGradient(0, 0, width, height);
  grad.addColorStop(0, `${effect.accentColor}38`);
  grad.addColorStop(1, 'rgba(15,23,42,0.18)');
  ctx.globalAlpha = 0.45 * alpha;
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);

  if (effect.scanlines) {
    ctx.globalAlpha = 0.16 * alpha;
    ctx.fillStyle = '#000000';
    for (let y = 0; y < height; y += 6) {
      ctx.fillRect(0, y, width, 2);
    }
  }

  if (effect.vignetteOpacity && effect.vignetteOpacity > 0) {
    const rad = ctx.createRadialGradient(width / 2, height / 2, width * 0.28, width / 2, height / 2, Math.max(width, height) * 0.72);
    rad.addColorStop(0, 'rgba(0,0,0,0)');
    rad.addColorStop(1, `rgba(2,6,23,${(effect.vignetteOpacity * alpha).toFixed(2)})`);
    ctx.globalAlpha = 1;
    ctx.fillStyle = rad;
    ctx.fillRect(0, 0, width, height);
  }
  ctx.restore();
}
