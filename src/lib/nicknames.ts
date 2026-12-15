export type NicknameCategory =
  | 'Aesthetic'
  | 'Attitude'
  | 'Gaming'
  | 'Cute'
  | 'Stylish English'
  | 'Hindi'
  | 'Love & Friendship';

export interface NicknameDesign {
  id: string;
  label: string;
  styledText: string;
  category: NicknameCategory;
  tier: 'free' | 'premium';
  styleId: string;
  prefix: string;
  suffix: string;
}

export interface UnicodeFontStyle {
  id: string;
  name: string;
  tier: 'free' | 'premium';
  transform: (text: string) => string;
}

function mapAlphaDigits(
  input: string,
  upperStart: number,
  lowerStart: number,
  digitStart?: number
): string {
  return Array.from(input)
    .map((ch) => {
      const code = ch.charCodeAt(0);
      if (code >= 65 && code <= 90) return String.fromCodePoint(upperStart + (code - 65));
      if (code >= 97 && code <= 122) return String.fromCodePoint(lowerStart + (code - 97));
      if (digitStart && code >= 48 && code <= 57) return String.fromCodePoint(digitStart + (code - 48));
      return ch;
    })
    .join('');
}

const SMALL_CAPS_MAP: Record<string, string> = {
  a: 'ᴀ', b: 'ʙ', c: 'ᴄ', d: 'ᴅ', e: 'ᴇ', f: 'ꜰ', g: 'ɢ', h: 'ʜ', i: 'ɪ', j: 'ᴊ',
  k: 'ᴋ', l: 'ʟ', m: 'ᴍ', n: 'ɴ', o: 'ᴏ', p: 'ᴘ', q: 'ǫ', r: 'ʀ', s: 'ꜱ', t: 'ᴛ',
  u: 'ᴜ', v: 'ᴠ', w: 'ᴡ', x: 'x', y: 'ʏ', z: 'ᴢ',
};

export const UNICODE_FONT_STYLES: UnicodeFontStyle[] = [
  { id: 'classic', name: 'Clean Classic', tier: 'free', transform: (s) => s },
  { id: 'small-caps', name: 'Small Caps', tier: 'free', transform: (s) => Array.from(s.toLowerCase()).map((c) => SMALL_CAPS_MAP[c] || c).join('') },
  { id: 'bold-sans', name: 'Bold Sans', tier: 'free', transform: (s) => mapAlphaDigits(s, 0x1d5d4, 0x1d5ee, 0x1d7ec) },
  { id: 'italic-serif', name: 'Editorial Italic', tier: 'premium', transform: (s) => mapAlphaDigits(s, 0x1d434, 0x1d44e) },
  { id: 'bold-script', name: 'Royal Script', tier: 'premium', transform: (s) => mapAlphaDigits(s, 0x1d4d0, 0x1d4ea) },
  { id: 'fraktur', name: 'Gothic Attitude', tier: 'premium', transform: (s) => mapAlphaDigits(s, 0x1d56c, 0x1d586) },
  { id: 'double-struck', name: 'Double Outline', tier: 'premium', transform: (s) => mapAlphaDigits(s, 0x1d538, 0x1d552, 0x1d7d8) },
  { id: 'mono-tech', name: 'Cyber Mono', tier: 'premium', transform: (s) => mapAlphaDigits(s, 0x1d670, 0x1d68a, 0x1d7f6) },
  { id: 'bold-serif', name: 'Luxury Serif', tier: 'premium', transform: (s) => mapAlphaDigits(s, 0x1d400, 0x1d41a, 0x1d7ce) },
  { id: 'vaporwave', name: 'Wide Vaporwave', tier: 'premium', transform: (s) => Array.from(s).map((c) => {
    const code = c.charCodeAt(0);
    if (code >= 33 && code <= 126) return String.fromCodePoint(code + 0xfee0);
    return c;
  }).join('') },
  { id: 'sparkle-case', name: 'Sparkle Spaced', tier: 'premium', transform: (s) => s.split('').join('·') },
  { id: 'circled', name: 'Bubble Badges', tier: 'premium', transform: (s) => mapAlphaDigits(s, 0x24b6, 0x24d0) },
];

export type NicknameCaseMode = 'normal' | 'upper' | 'lower' | 'title';
export type NicknameSpacerMode = 'none' | 'dot' | 'star' | 'dash' | 'space';

export const NICKNAME_SYMBOL_CHIPS = [
  '✨', '👑', '🔥', '💎', '🦋', '⚡', '★', '✿',
  '🖤', '🎧', '🎯', '🌙', '💫', '꧁', '꧂', '『', '』', '♡',
];

export const NICKNAME_CUSTOM_FRAMES: Array<{ label: string; prefix: string; suffix: string }> = [
  { label: 'None', prefix: '', suffix: '' },
  { label: 'Sparkles', prefix: '✨ ', suffix: ' ✨' },
  { label: 'Crown', prefix: '♛ ', suffix: ' ♛' },
  { label: 'Wings', prefix: '꧁ ', suffix: ' ꧂' },
  { label: 'Brackets', prefix: '『', suffix: '』' },
  { label: 'Heart', prefix: '𓆩♡𓆪 ', suffix: ' 𓆩♡𓆪' },
  { label: 'Bolt', prefix: '⚡ ', suffix: ' ⚡' },
  { label: 'Star', prefix: '★ ', suffix: ' ★' },
  { label: 'Diamond', prefix: '💎 ', suffix: ' 💎' },
  { label: 'Butterfly', prefix: '🦋 ', suffix: ' 🦋' },
  { label: 'Flora', prefix: '✿ ', suffix: ' ✿' },
  { label: 'Royal', prefix: '༺ ', suffix: ' ༻' },
];

export function applyNicknameCase(input: string, mode: NicknameCaseMode): string {
  if (mode === 'upper') return input.toUpperCase();
  if (mode === 'lower') return input.toLowerCase();
  if (mode === 'title') {
    return input.replace(/\b\w/g, (ch) => ch.toUpperCase());
  }
  return input;
}

export function applyNicknameSpacer(input: string, mode: NicknameSpacerMode): string {
  if (mode === 'none') return input;
  const sep =
    mode === 'dot'
      ? '·'
      : mode === 'star'
        ? '✦'
        : mode === 'dash'
          ? '•'
          : ' ';
  return Array.from(input).join(sep);
}

export function transformNicknameText(
  rawText: string,
  styleId: string,
  prefix = '',
  suffix = ''
): string {
  const clean = rawText.trim().slice(0, 28) || 'VibeStar';
  const style = UNICODE_FONT_STYLES.find((u) => u.id === styleId) || UNICODE_FONT_STYLES[0];
  const core = style.transform(clean);
  return `${prefix}${core}${suffix}`.slice(0, 48);
}

export function buildCustomNickname(opts: {
  baseText: string;
  styleId: string;
  prefix?: string;
  suffix?: string;
  caseMode?: NicknameCaseMode;
  spacerMode?: NicknameSpacerMode;
}): string {
  const trimmed = opts.baseText.trim().slice(0, 28) || 'VibeStar';
  const cased = applyNicknameCase(trimmed, opts.caseMode || 'normal');
  const style = UNICODE_FONT_STYLES.find((u) => u.id === opts.styleId) || UNICODE_FONT_STYLES[0];
  const fontApplied = style.transform(cased);
  const spaced = applyNicknameSpacer(fontApplied, opts.spacerMode || 'none');
  return `${opts.prefix || ''}${spaced}${opts.suffix || ''}`.slice(0, 48);
}

const DECOR_FRAMES: Array<[string, string]> = [
  ['✨ ', ' ✨'], ['♛ ', ' ♛'], ['꧁ ', ' ꧂'], ['★ ', ' ★'], ['『', '』'],
  ['×͜× ', ''], ['𓆩♡𓆪 ', ' 𓆩♡𓆪'], ['⚡ ', ' ⚡'], ['✿ ', ' ✿'], ['༺ ', ' ༻'],
  ['💎 ', ' 💎'], ['彡 ', ' 彡'], ['☾ ', ' ☽'], ['【', '】'], ['🦋 ', ' 🦋'],
];

const NICKNAME_SEEDS: Record<NicknameCategory, string[]> = {
  Aesthetic: ['Moonlight', 'VelvetAura', 'DreamWeaver', 'CloudNine', 'SoftSoul', 'StarryHaze', 'AuraLush', 'PastelMist', 'SilverMuse', 'GoldenDusk'],
  Attitude: ['RoyalKing', 'Fearless', 'Badshah', 'LoneWolf', 'NoMercy', 'AlphaVibe', 'RebelSoul', 'BossMode', 'Unstoppable', 'SavageHeart'],
  Gaming: ['ShadowSniper', 'CyberNinja', 'ApexClutch', 'HeadshotPro', 'DragonSlayer', 'PhantomOps', 'VortexGG', 'NovaStrike', 'BlazeFury', 'TitanX'],
  Cute: ['HoneyBunny', 'SugarPlum', 'CherryPop', 'SweetPea', 'CutiePie', 'TeddyHug', 'BubblyStar', 'AngelDew', 'MochiSmile', 'SunnyBeam'],
  'Stylish English': ['IconicVibe', 'MidnightLux', 'VelvetCrown', 'NeonPulse', 'UrbanLegend', 'CrystalEdge', 'RoyalFlame', 'DapperSoul', 'EliteSpirit', 'LuxeWave'],
  Hindi: ['दिलवाला', 'राजकुमार', 'नवाबज़ादा', 'चाँदनी', 'शहज़ादी', 'मुस्कान', 'तूफ़ानी', 'सितारा', 'सुकून', 'दोस्ती'],
  'Love & Friendship': ['HeartBeat', 'BestieForever', 'SoulMate', 'PureBond', 'SweetHeart', 'DayOneHomie', 'ForeverUs', 'LoveSpark', 'TribeBond', 'GoldenHeart'],
};

// Generate 525 stylish nickname designs (7 categories x 75 designs = 525)
export const NICKNAME_DESIGNS: NicknameDesign[] = (Object.keys(NICKNAME_SEEDS) as NicknameCategory[]).flatMap((category) => {
  const words = NICKNAME_SEEDS[category];
  const items: NicknameDesign[] = [];
  for (let i = 0; i < 75; i++) {
    const baseWord = words[i % words.length];
    const frame = DECOR_FRAMES[i % DECOR_FRAMES.length];
    const style = UNICODE_FONT_STYLES[i % UNICODE_FONT_STYLES.length];
    const slug = category.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    const styledText = transformNicknameText(baseWord, style.id, frame[0], frame[1]);
    items.push({
      id: `nick-${slug}-${i + 1}`,
      label: `${baseWord} · ${style.name}`,
      styledText,
      category,
      tier: i < 6 ? 'free' : 'premium', // 42 free starter designs + 483 premium designs
      styleId: style.id,
      prefix: frame[0],
      suffix: frame[1],
    });
  }
  return items;
});

export function validateCustomNickname(
  nickname: string,
  tier: 'free' | 'premium',
  userIsPremium: boolean
): { valid: boolean; sanitized?: string; error?: string } {
  const trimmed = nickname.trim();
  if (!trimmed) {
    return { valid: true, sanitized: '' };
  }
  if (trimmed.length > 48) {
    return { valid: false, error: 'Custom nickname must be 48 characters or fewer.' };
  }
  if (/[<>]/.test(trimmed)) {
    return { valid: false, error: 'Custom nickname cannot contain HTML brackets.' };
  }
  if (tier === 'premium' && !userIsPremium) {
    return { valid: false, error: 'This stylish nickname design requires VIBE TRIBE Premium.' };
  }
  return { valid: true, sanitized: trimmed };
}
