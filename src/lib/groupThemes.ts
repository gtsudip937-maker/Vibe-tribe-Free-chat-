export interface GroupThemeDef {
  id: string;
  name: string;
  tier: 'free' | 'premium';
  bgGradient: string;
  headerBg: string;
  ownBubbleBg: string;
  peerBubbleBg: string;
  accentColor: string;
  textColor: string;
  badgeEmoji: string;
}

export const GROUP_THEMES: GroupThemeDef[] = [
  { id: 'dark-premium', name: 'Dark Premium', tier: 'free', bgGradient: 'linear-gradient(160deg, #070A12, #11162B)', headerBg: 'rgba(13,17,33,0.92)', ownBubbleBg: 'linear-gradient(135deg, #6D28D9, #9333EA)', peerBubbleBg: 'rgba(30,41,59,0.78)', accentColor: '#A855F7', textColor: '#F8FAFC', badgeEmoji: '🖤' },
  { id: 'neon-purple', name: 'Neon Purple', tier: 'premium', bgGradient: 'linear-gradient(160deg, #1E1038, #3B0764)', headerBg: 'rgba(38,14,68,0.90)', ownBubbleBg: 'linear-gradient(135deg, #9333EA, #EC4899)', peerBubbleBg: 'rgba(59,7,100,0.65)', accentColor: '#D946EF', textColor: '#FAF5FF', badgeEmoji: '⚡' },
  { id: 'aesthetic-pink', name: 'Aesthetic Pink', tier: 'free', bgGradient: 'linear-gradient(160deg, #3B0A24, #63123A)', headerBg: 'rgba(65,12,40,0.90)', ownBubbleBg: 'linear-gradient(135deg, #EC4899, #FB7185)', peerBubbleBg: 'rgba(131,24,67,0.55)', accentColor: '#F472B6', textColor: '#FDF2F8', badgeEmoji: '🌸' },
  { id: 'minimal-white', name: 'Minimal White', tier: 'free', bgGradient: 'linear-gradient(160deg, #1E293B, #334155)', headerBg: 'rgba(30,41,59,0.92)', ownBubbleBg: 'linear-gradient(135deg, #475569, #64748B)', peerBubbleBg: 'rgba(15,23,42,0.65)', accentColor: '#E2E8F0', textColor: '#F8FAFC', badgeEmoji: '🤍' },
  { id: 'luxury-gold', name: 'Luxury Gold', tier: 'premium', bgGradient: 'linear-gradient(160deg, #1C1304, #3B2606)', headerBg: 'rgba(34,23,5,0.92)', ownBubbleBg: 'linear-gradient(135deg, #D97706, #F59E0B)', peerBubbleBg: 'rgba(69,26,3,0.65)', accentColor: '#FBBF24', textColor: '#FEF3C7', badgeEmoji: '👑' },
  { id: 'midnight-blue', name: 'Midnight Blue', tier: 'free', bgGradient: 'linear-gradient(160deg, #03071E, #0F1F4B)', headerBg: 'rgba(8,18,48,0.92)', ownBubbleBg: 'linear-gradient(135deg, #2563EB, #3B82F6)', peerBubbleBg: 'rgba(30,58,138,0.55)', accentColor: '#60A5FA', textColor: '#EFF6FF', badgeEmoji: '🌌' },
  { id: 'sunset-glow', name: 'Sunset Glow', tier: 'free', bgGradient: 'linear-gradient(160deg, #431407, #7C2D12)', headerBg: 'rgba(67,20,7,0.90)', ownBubbleBg: 'linear-gradient(135deg, #EA580C, #F97316)', peerBubbleBg: 'rgba(124,45,18,0.55)', accentColor: '#FB923C', textColor: '#FFF7ED', badgeEmoji: '🌅' },
  { id: 'emerald-vibe', name: 'Emerald Vibe', tier: 'free', bgGradient: 'linear-gradient(160deg, #022C22, #064E3B)', headerBg: 'rgba(4,47,36,0.90)', ownBubbleBg: 'linear-gradient(135deg, #059669, #10B981)', peerBubbleBg: 'rgba(6,78,59,0.60)', accentColor: '#34D399', textColor: '#ECFDF5', badgeEmoji: '💚' },
  { id: 'cyber-glow', name: 'Cyber Glow', tier: 'premium', bgGradient: 'linear-gradient(160deg, #082F49, #3B0764)', headerBg: 'rgba(10,36,68,0.92)', ownBubbleBg: 'linear-gradient(135deg, #06B6D4, #8B5CF6)', peerBubbleBg: 'rgba(30,41,59,0.72)', accentColor: '#22D3EE', textColor: '#ECFEFF', badgeEmoji: '🦾' },
  { id: 'pastel-dream', name: 'Pastel Dream', tier: 'premium', bgGradient: 'linear-gradient(160deg, #312E81, #701A75)', headerBg: 'rgba(55,48,107,0.88)', ownBubbleBg: 'linear-gradient(135deg, #A78BFA, #F472B6)', peerBubbleBg: 'rgba(76,29,149,0.55)', accentColor: '#DDD6FE', textColor: '#FAF5FF', badgeEmoji: '☁️' },
  { id: 'retro-synth', name: 'Retro Synth', tier: 'premium', bgGradient: 'linear-gradient(160deg, #2E1065, #831843)', headerBg: 'rgba(46,16,101,0.92)', ownBubbleBg: 'linear-gradient(135deg, #EC4899, #F59E0B)', peerBubbleBg: 'rgba(88,28,135,0.60)', accentColor: '#F43F5E', textColor: '#FFF1F2', badgeEmoji: '🕹️' },
  { id: 'ocean-wave', name: 'Ocean Wave', tier: 'premium', bgGradient: 'linear-gradient(160deg, #042F2E, #0C4A6E)', headerBg: 'rgba(8,51,68,0.92)', ownBubbleBg: 'linear-gradient(135deg, #0284C7, #0D9488)', peerBubbleBg: 'rgba(12,74,110,0.62)', accentColor: '#38BDF8', textColor: '#E0F2FE', badgeEmoji: '🌊' },
  { id: 'cosmic-galaxy', name: 'Cosmic Galaxy', tier: 'premium', bgGradient: 'linear-gradient(160deg, #090D1F, #311042)', headerBg: 'rgba(15,15,38,0.92)', ownBubbleBg: 'linear-gradient(135deg, #6366F1, #C026D3)', peerBubbleBg: 'rgba(49,16,66,0.65)', accentColor: '#C084FC', textColor: '#F5F3FF', badgeEmoji: '🪐' },
  { id: 'royal-red', name: 'Royal Red', tier: 'premium', bgGradient: 'linear-gradient(160deg, #2D070F, #5B0E1D)', headerBg: 'rgba(56,9,18,0.92)', ownBubbleBg: 'linear-gradient(135deg, #DC2626, #E11D48)', peerBubbleBg: 'rgba(127,29,29,0.58)', accentColor: '#FB7185', textColor: '#FFF1F2', badgeEmoji: '♦️' },
  { id: 'velvet-violet', name: 'Velvet Violet', tier: 'premium', bgGradient: 'linear-gradient(160deg, #1A0B2E, #4C1D95)', headerBg: 'rgba(36,14,68,0.92)', ownBubbleBg: 'linear-gradient(135deg, #7C3AED, #A855F7)', peerBubbleBg: 'rgba(76,29,149,0.60)', accentColor: '#C4B5FD', textColor: '#F5F3FF', badgeEmoji: '🍇' },
  { id: 'forest-mist', name: 'Forest Mist', tier: 'premium', bgGradient: 'linear-gradient(160deg, #0B1F16, #1B4332)', headerBg: 'rgba(16,42,30,0.92)', ownBubbleBg: 'linear-gradient(135deg, #15803D, #059669)', peerBubbleBg: 'rgba(20,83,45,0.60)', accentColor: '#6EE7B7', textColor: '#ECFDF5', badgeEmoji: '🌲' },
  { id: 'lavender-sky', name: 'Lavender Sky', tier: 'premium', bgGradient: 'linear-gradient(160deg, #2E244D, #4C3A7A)', headerBg: 'rgba(46,36,77,0.92)', ownBubbleBg: 'linear-gradient(135deg, #8B5CF6, #818CF8)', peerBubbleBg: 'rgba(67,56,202,0.50)', accentColor: '#DDD6FE', textColor: '#F5F3FF', badgeEmoji: '🪻' },
  { id: 'fire-blaze', name: 'Fire Blaze', tier: 'premium', bgGradient: 'linear-gradient(160deg, #2A0805, #7F1D1D)', headerBg: 'rgba(55,14,10,0.92)', ownBubbleBg: 'linear-gradient(135deg, #EF4444, #F59E0B)', peerBubbleBg: 'rgba(127,29,29,0.60)', accentColor: '#FCA5A5', textColor: '#FEF2F2', badgeEmoji: '🔥' },
  { id: 'arctic-ice', name: 'Arctic Ice', tier: 'premium', bgGradient: 'linear-gradient(160deg, #0B192C, #164E63)', headerBg: 'rgba(14,38,60,0.92)', ownBubbleBg: 'linear-gradient(135deg, #0EA5E9, #22D3EE)', peerBubbleBg: 'rgba(22,78,99,0.58)', accentColor: '#7DD3FC', textColor: '#F0F9FF', badgeEmoji: '❄️' },
  { id: 'glassmorphism', name: 'Glassmorphism', tier: 'premium', bgGradient: 'linear-gradient(160deg, #1E293B, #312E81)', headerBg: 'rgba(255,255,255,0.08)', ownBubbleBg: 'rgba(124,58,237,0.55)', peerBubbleBg: 'rgba(255,255,255,0.10)', accentColor: '#E2E8F0', textColor: '#FFFFFF', badgeEmoji: '🫧' },
  { id: 'rose-gold', name: 'Rose Gold', tier: 'premium', bgGradient: 'linear-gradient(160deg, #2D1219, #572430)', headerBg: 'rgba(52,20,28,0.92)', ownBubbleBg: 'linear-gradient(135deg, #DB2777, #D97706)', peerBubbleBg: 'rgba(131,24,67,0.48)', accentColor: '#FBCFE8', textColor: '#FDF2F8', badgeEmoji: '🌹' },
  { id: 'electric-blue', name: 'Electric Blue', tier: 'premium', bgGradient: 'linear-gradient(160deg, #06113C, #1D4ED8)', headerBg: 'rgba(9,22,74,0.92)', ownBubbleBg: 'linear-gradient(135deg, #2563EB, #06B6D4)', peerBubbleBg: 'rgba(30,64,175,0.58)', accentColor: '#60A5FA', textColor: '#EFF6FF', badgeEmoji: '⚡' },
  { id: 'street-neon', name: 'Street Neon', tier: 'premium', bgGradient: 'linear-gradient(160deg, #18181B, #27272A)', headerBg: 'rgba(24,24,27,0.95)', ownBubbleBg: 'linear-gradient(135deg, #10B981, #22D3EE)', peerBubbleBg: 'rgba(63,63,70,0.75)', accentColor: '#34D399', textColor: '#FAFAFA', badgeEmoji: '🛹' },
  { id: 'moonlight-shadow', name: 'Moonlight Shadow', tier: 'premium', bgGradient: 'linear-gradient(160deg, #020617, #1E293B)', headerBg: 'rgba(9,13,26,0.94)', ownBubbleBg: 'linear-gradient(135deg, #4F46E5, #6366F1)', peerBubbleBg: 'rgba(30,41,59,0.78)', accentColor: '#A5B4FC', textColor: '#F1F5F9', badgeEmoji: '🌙' },
  { id: 'cherry-blossom', name: 'Cherry Blossom', tier: 'premium', bgGradient: 'linear-gradient(160deg, #3D0F24, #6B1D45)', headerBg: 'rgba(65,16,38,0.90)', ownBubbleBg: 'linear-gradient(135deg, #F472B6, #EC4899)', peerBubbleBg: 'rgba(131,24,67,0.55)', accentColor: '#F9A8D4', textColor: '#FDF2F8', badgeEmoji: '🌺' },
  { id: 'deep-space', name: 'Deep Space', tier: 'premium', bgGradient: 'linear-gradient(160deg, #030308, #17153B)', headerBg: 'rgba(8,8,24,0.94)', ownBubbleBg: 'linear-gradient(135deg, #5B21B6, #3B82F6)', peerBubbleBg: 'rgba(30,27,75,0.72)', accentColor: '#818CF8', textColor: '#E0E7FF', badgeEmoji: '🚀' },
  { id: 'rainbow-aura', name: 'Rainbow Aura', tier: 'premium', bgGradient: 'linear-gradient(160deg, #311042, #1D4ED8)', headerBg: 'rgba(34,20,68,0.90)', ownBubbleBg: 'linear-gradient(135deg, #EC4899, #8B5CF6, #06B6D4)', peerBubbleBg: 'rgba(49,46,129,0.60)', accentColor: '#FDE047', textColor: '#FFFFFF', badgeEmoji: '🌈' },
  { id: 'monochrome-pro', name: 'Monochrome Pro', tier: 'premium', bgGradient: 'linear-gradient(160deg, #09090B, #18181B)', headerBg: 'rgba(18,18,22,0.96)', ownBubbleBg: 'linear-gradient(135deg, #3F3F46, #52525B)', peerBubbleBg: 'rgba(39,39,42,0.85)', accentColor: '#F4F4F5', textColor: '#FAFAFA', badgeEmoji: '🎞️' },
  { id: 'golden-sunset', name: 'Golden Sunset', tier: 'premium', bgGradient: 'linear-gradient(160deg, #451A03, #9A3412)', headerBg: 'rgba(69,26,3,0.92)', ownBubbleBg: 'linear-gradient(135deg, #F59E0B, #EF4444)', peerBubbleBg: 'rgba(120,53,15,0.62)', accentColor: '#FCD34D', textColor: '#FFFBEB', badgeEmoji: '🌇' },
  { id: 'creator-edition', name: 'Creator Edition', tier: 'premium', bgGradient: 'linear-gradient(160deg, #1A0F2E, #0F172A)', headerBg: 'rgba(24,16,52,0.94)', ownBubbleBg: 'linear-gradient(135deg, #38BDF8, #8B5CF6)', peerBubbleBg: 'rgba(30,41,59,0.75)', accentColor: '#38BDF8', textColor: '#F8FAFC', badgeEmoji: '🎙️' },
];

export function canUseGroupTheme(themeId: string, isPremium: boolean): boolean {
  const found = GROUP_THEMES.find((t) => t.id === themeId);
  if (!found) return false;
  return found.tier === 'free' || isPremium;
}

export function canEditGroupSettings(memberRole: string | null | undefined): boolean {
  return memberRole === 'owner' || memberRole === 'admin';
}
