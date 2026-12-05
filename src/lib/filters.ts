export const FILTER_CATEGORIES = [
  'Aesthetic',
  'Cinematic',
  'Vintage',
  'Retro',
  'Black & White',
  'Portrait',
  'Nature',
  'Sunset',
  'Neon',
  'Luxury',
  'Warm Tone',
  'Cool Tone',
  'Dreamy',
  'Pastel',
  'Moody',
  'Film Camera',
  'Artistic',
  'Night Photography',
  'Trending',
  'Instagram-inspired',
] as const;

export type FilterCategory = (typeof FILTER_CATEGORIES)[number];

export interface PhotoFilter {
  id: string;
  name: string;
  tier: 'free' | 'premium';
  pack: string;
  category: FilterCategory;
  brightness: number; // multiplier around 1
  contrast: number;   // multiplier around 1
  saturate: number;   // multiplier around 1
  sepia: number;      // 0..1
  hueRotate: number;  // deg
  grayscale: number;  // 0..1
  tint?: string;      // optional subtle overlay rgba
  sparkle?: boolean;
}

export const INITIAL_FILTERS: PhotoFilter[] = [
  // 15 FREE FILTERS
  { id: 'natural-glow', name: 'Natural Glow', tier: 'free', pack: 'Core Essentials', category: 'Portrait', brightness: 1.06, contrast: 1.04, saturate: 1.1, sepia: 0.04, hueRotate: 0, grayscale: 0 },
  { id: 'soft-glow', name: 'Soft Glow', tier: 'free', pack: 'Core Essentials', category: 'Dreamy', brightness: 1.09, contrast: 0.94, saturate: 1.05, sepia: 0.08, hueRotate: 0, grayscale: 0, tint: 'rgba(255, 245, 250, 0.08)' },
  { id: 'golden-hour', name: 'Golden Hour', tier: 'free', pack: 'Core Essentials', category: 'Sunset', brightness: 1.08, contrast: 1.08, saturate: 1.25, sepia: 0.24, hueRotate: -6, grayscale: 0, tint: 'rgba(245, 158, 11, 0.10)' },
  { id: 'dreamy-pink', name: 'Dreamy Pink', tier: 'free', pack: 'Core Essentials', category: 'Aesthetic', brightness: 1.05, contrast: 0.98, saturate: 1.12, sepia: 0.06, hueRotate: 340, grayscale: 0, tint: 'rgba(244, 114, 182, 0.12)' },
  { id: 'cinematic', name: 'Cinematic', tier: 'free', pack: 'Core Essentials', category: 'Cinematic', brightness: 0.96, contrast: 1.2, saturate: 0.9, sepia: 0.1, hueRotate: -8, grayscale: 0, tint: 'rgba(15, 23, 42, 0.12)' },
  { id: 'y2k-retro', name: 'Y2K Retro', tier: 'free', pack: 'Core Essentials', category: 'Retro', brightness: 1.04, contrast: 1.18, saturate: 1.32, sepia: 0.12, hueRotate: 12, grayscale: 0, tint: 'rgba(124, 58, 237, 0.08)' },
  { id: 'vintage-film', name: 'Vintage Film', tier: 'free', pack: 'Core Essentials', category: 'Vintage', brightness: 0.98, contrast: 1.1, saturate: 0.85, sepia: 0.36, hueRotate: -4, grayscale: 0 },
  { id: 'korean-aesthetic', name: 'Korean Aesthetic', tier: 'free', pack: 'Core Essentials', category: 'Instagram-inspired', brightness: 1.1, contrast: 0.92, saturate: 0.95, sepia: 0.04, hueRotate: 4, grayscale: 0, tint: 'rgba(237, 233, 254, 0.09)' },
  { id: 'clean-girl', name: 'Clean Girl', tier: 'free', pack: 'Core Essentials', category: 'Trending', brightness: 1.07, contrast: 1.03, saturate: 1.04, sepia: 0.05, hueRotate: 0, grayscale: 0 },
  { id: 'dark-moody', name: 'Dark Moody', tier: 'free', pack: 'Core Essentials', category: 'Moody', brightness: 0.84, contrast: 1.25, saturate: 0.8, sepia: 0.08, hueRotate: 0, grayscale: 0, tint: 'rgba(11, 16, 38, 0.18)' },
  { id: 'flash-camera', name: 'Flash Camera', tier: 'free', pack: 'Core Essentials', category: 'Film Camera', brightness: 1.14, contrast: 1.28, saturate: 1.08, sepia: 0, hueRotate: 0, grayscale: 0 },
  { id: 'sunset-glow', name: 'Sunset Glow', tier: 'free', pack: 'Core Essentials', category: 'Nature', brightness: 1.04, contrast: 1.1, saturate: 1.3, sepia: 0.2, hueRotate: -14, grayscale: 0, tint: 'rgba(251, 146, 60, 0.12)' },
  { id: 'warm-tone', name: 'Warm Tone', tier: 'free', pack: 'Core Essentials', category: 'Warm Tone', brightness: 1.03, contrast: 1.05, saturate: 1.14, sepia: 0.22, hueRotate: -4, grayscale: 0 },
  { id: 'black-and-white', name: 'Black & White', tier: 'free', pack: 'Core Essentials', category: 'Black & White', brightness: 1.02, contrast: 1.22, saturate: 0, sepia: 0, hueRotate: 0, grayscale: 1 },
  { id: 'pastel-dream', name: 'Pastel Dream', tier: 'free', pack: 'Core Essentials', category: 'Pastel', brightness: 1.12, contrast: 0.9, saturate: 1.15, sepia: 0.04, hueRotate: 8, grayscale: 0, tint: 'rgba(196, 181, 253, 0.12)' },

  // 5 INITIAL PREMIUM FILTERS
  { id: 'neon-purple', name: 'Neon Purple', tier: 'premium', pack: 'Signature Luxe', category: 'Neon', brightness: 1.02, contrast: 1.24, saturate: 1.4, sepia: 0, hueRotate: 270, grayscale: 0, tint: 'rgba(124, 58, 237, 0.20)' },
  { id: 'glitter-glow', name: 'Glitter Glow', tier: 'premium', pack: 'Signature Luxe', category: 'Luxury', brightness: 1.12, contrast: 1.12, saturate: 1.22, sepia: 0.08, hueRotate: 6, grayscale: 0, tint: 'rgba(236, 72, 153, 0.10)', sparkle: true },
  { id: 'chrome-effect', name: 'Chrome Effect', tier: 'premium', pack: 'Signature Luxe', category: 'Artistic', brightness: 1.08, contrast: 1.38, saturate: 0.4, sepia: 0, hueRotate: 195, grayscale: 0.55 },
  { id: 'diamond-shine', name: 'Diamond Shine', tier: 'premium', pack: 'Signature Luxe', category: 'Cool Tone', brightness: 1.16, contrast: 1.2, saturate: 1.08, sepia: 0, hueRotate: 185, grayscale: 0, tint: 'rgba(224, 242, 254, 0.15)', sparkle: true },
  { id: 'luxury-aura', name: 'Luxury Aura', tier: 'premium', pack: 'Signature Luxe', category: 'Night Photography', brightness: 1.04, contrast: 1.16, saturate: 1.18, sepia: 0.16, hueRotate: -5, grayscale: 0, tint: 'rgba(109, 40, 217, 0.14)', sparkle: true },
];

interface CategoryRecipe {
  category: FilterCategory;
  pack: string;
  names: string[];
  b: number;
  c: number;
  s: number;
  sep: number;
  hueBase: number;
  hueStep: number;
  gray: number;
  tint: string;
  sparkleEvery?: number;
}

const PREMIUM_CATEGORY_RECIPES: CategoryRecipe[] = [
  {
    category: 'Aesthetic',
    pack: 'Aesthetic Studio',
    names: ['Seoul Silk', 'Cloud Nine', 'Lavender Haze', 'Rose Milk', 'Vanilla Latte', 'Mocha Muse', 'Pearl Gloss', 'Cherry Whisper', 'Blush Velvet', 'Iris Bloom'],
    b: 1.07, c: 0.96, s: 1.08, sep: 0.05, hueBase: -6, hueStep: 4, gray: 0, tint: 'rgba(244, 114, 182, 0.10)', sparkleEvery: 4,
  },
  {
    category: 'Cinematic',
    pack: 'Cinema Pro LUTs',
    names: ['Anamorphic Teal', 'Blockbuster', 'Silver Screen', 'A24 Slate', 'Saffron Drama', 'Nocturne 35mm', 'Golden Lens', 'Crimson Frame', 'Blue Hour', 'Director Cut'],
    b: 0.95, c: 1.22, s: 0.94, sep: 0.09, hueBase: -12, hueStep: 5, gray: 0, tint: 'rgba(15, 23, 42, 0.14)',
  },
  {
    category: 'Vintage',
    pack: 'Heritage Archive',
    names: ['Polaroid 78', 'Sepia Tea', 'Bandra 1994', 'Faded Postcard', 'Brass Grain', 'Amber Tape', 'Old Bombay', 'Velvet Vinyl', 'Suede Classic', 'Heirloom Gold'],
    b: 0.99, c: 1.06, s: 0.82, sep: 0.34, hueBase: -8, hueStep: 3, gray: 0.08, tint: 'rgba(217, 119, 6, 0.11)',
  },
  {
    category: 'Retro',
    pack: 'Y2K & Arcade',
    names: ['VHS 1999', 'Disco Fever', 'Synth Pop', 'Pixel Punch', 'Cassette Tape', 'MTV Glow', 'Walkman Chrome', '90s Polar', 'Laser Lounge', 'Vapor Grid'],
    b: 1.03, c: 1.2, s: 1.32, sep: 0.1, hueBase: 8, hueStep: 14, gray: 0, tint: 'rgba(168, 85, 247, 0.12)', sparkleEvery: 5,
  },
  {
    category: 'Black & White',
    pack: 'Silver Gelatin Noir',
    names: ['Leica Mono', 'Silvertone', 'High Contrast Noir', 'Editorial Ink', 'Charcoal Mist', 'Street B&W', 'Tri-X 400', 'Velvet Shadow', 'Pearl Mono', 'Obsidian Fade'],
    b: 1.0, c: 1.28, s: 0, sep: 0.03, hueBase: 0, hueStep: 0, gray: 1, tint: 'rgba(15, 23, 42, 0.08)',
  },
  {
    category: 'Portrait',
    pack: 'Studio Portrait',
    names: ['Porcelain Skin', 'Studio Key', 'Honey Glow', 'Matte Beauty', 'Soft Peach', 'Glamour Soft', 'Golden Skin', 'Headshot Pro', 'Clear Glow', 'Runway Face'],
    b: 1.06, c: 1.04, s: 1.06, sep: 0.07, hueBase: -4, hueStep: 2, gray: 0, tint: 'rgba(253, 186, 116, 0.08)', sparkleEvery: 6,
  },
  {
    category: 'Nature',
    pack: 'Wild & Botanical',
    names: ['Monsoon Leaf', 'Himalayan Air', 'Moss Dew', 'Emerald Valley', 'Pine Mist', 'Munnar Tea', 'Coastal Breeze', 'Rainforest', 'Meadow Bloom', 'Alpine crisp'],
    b: 1.02, c: 1.12, s: 1.22, sep: 0.04, hueBase: 10, hueStep: 6, gray: 0, tint: 'rgba(16, 185, 129, 0.10)',
  },
  {
    category: 'Sunset',
    pack: 'Horizon Hues',
    names: ['Amber Dusk', 'Goa Twilight', 'Saffron Ray', 'Tangerine Sky', 'Coral Reef', 'Mirage Flame', 'Terracotta', 'Solstice Gold', 'Mango Sunset', 'Apricot Haze'],
    b: 1.05, c: 1.12, s: 1.28, sep: 0.22, hueBase: -16, hueStep: 4, gray: 0, tint: 'rgba(249, 115, 22, 0.14)', sparkleEvery: 5,
  },
  {
    category: 'Neon',
    pack: 'Cyber Nights',
    names: ['Cyber Magenta', 'Electric Cyan', 'Tokyo Arcade', 'Laser Violet', 'Ultraviolet', 'Neon Acid', 'Night Matrix', 'Synth Pink', 'Plasma Glow', 'Pulse Overdrive'],
    b: 1.03, c: 1.28, s: 1.48, sep: 0, hueBase: 210, hueStep: 18, gray: 0, tint: 'rgba(139, 92, 246, 0.18)', sparkleEvery: 3,
  },
  {
    category: 'Luxury',
    pack: 'Crown Atelier',
    names: ['24K Champagne', 'Royal Onyx', 'Cartier Cream', 'Diamond Dust', 'Sapphire Sheen', 'Velvet Gold', 'Silk Emerald', 'Gala Shimmer', 'Prestige Warm', 'Obsidian Luxe'],
    b: 1.04, c: 1.16, s: 1.12, sep: 0.14, hueBase: -5, hueStep: 5, gray: 0, tint: 'rgba(234, 179, 8, 0.12)', sparkleEvery: 2,
  },
  {
    category: 'Warm Tone',
    pack: 'Sunlit Earth',
    names: ['Spiced Chai', 'Caramel Melt', 'Toasted Almond', 'Sienna Heat', 'Cinnamon Mist', 'Bronze Sun', 'Copper Glow', 'Maple Crisp', 'Honeycomb', 'Autumn Hearth'],
    b: 1.04, c: 1.08, s: 1.16, sep: 0.24, hueBase: -10, hueStep: 3, gray: 0, tint: 'rgba(245, 158, 11, 0.10)',
  },
  {
    category: 'Cool Tone',
    pack: 'Arctic Prism',
    names: ['Glacier Ice', 'Nordic Blue', 'Silver Frost', 'Sapphire Chill', 'Cobalt Breeze', 'Winter Dew', 'Crystal Air', 'Oceanic Mint', 'Slate Mist', 'Deep Fjord'],
    b: 1.02, c: 1.1, s: 0.98, sep: 0, hueBase: 175, hueStep: 6, gray: 0.05, tint: 'rgba(56, 189, 248, 0.12)',
  },
  {
    category: 'Dreamy',
    pack: 'Cloud Fantasy',
    names: ['Angel Halo', 'Cotton Candy', 'Fairy Bloom', 'Starlight Veil', 'Whisper Glow', 'Moonlit Silk', 'Ethereal Bloom', 'Aurora Soft', 'Cloudburst', 'Sugar Haze'],
    b: 1.12, c: 0.92, s: 1.1, sep: 0.06, hueBase: 320, hueStep: 8, gray: 0, tint: 'rgba(244, 114, 182, 0.11)', sparkleEvery: 3,
  },
  {
    category: 'Pastel',
    pack: 'Macaron Palette',
    names: ['Mint Macaron', 'Lilac Milk', 'Peach Sorbet', 'Baby Blue', 'Buttercream', 'Rosewater', 'Pistachio Soft', 'Matcha Latte', 'Periwinkle', 'Lemon Chiffon'],
    b: 1.11, c: 0.91, s: 1.12, sep: 0.04, hueBase: 14, hueStep: 12, gray: 0, tint: 'rgba(196, 181, 253, 0.12)',
  },
  {
    category: 'Moody',
    pack: 'Shadow & Storm',
    names: ['Midnight Rain', 'Espresso Noir', 'Foggy Pier', 'Matte Slate', 'Dark Cedar', 'Thundercloud', 'Deep Burgundy', 'Shadow Velvet', 'Stormy Indigo', 'Ink Wash'],
    b: 0.86, c: 1.24, s: 0.78, sep: 0.1, hueBase: -14, hueStep: 6, gray: 0.15, tint: 'rgba(15, 23, 42, 0.20)',
  },
  {
    category: 'Film Camera',
    pack: '35mm Stock',
    names: ['Kodak Portra', 'Fuji Superia', 'CineStill 800T', 'Ilford Grain', 'Ektar Vivid', 'Agfa Vista', 'Gold 200', 'Lomography 100', 'Medium Format', '35mm Daylight'],
    b: 1.01, c: 1.14, s: 1.14, sep: 0.15, hueBase: -4, hueStep: 5, gray: 0, tint: 'rgba(251, 191, 36, 0.09)',
  },
  {
    category: 'Artistic',
    pack: 'Gallery Studio',
    names: ['Pop Art Hue', 'Duotone Prism', 'Oil Pastel', 'Watercolor Mist', 'Cubic Chrome', 'Prism Shift', 'Infrared Leaf', 'Gallery Matte', 'Abstract Tint', 'Bauhaus Color'],
    b: 1.05, c: 1.26, s: 1.38, sep: 0.02, hueBase: 45, hueStep: 26, gray: 0, tint: 'rgba(168, 85, 247, 0.14)', sparkleEvery: 4,
  },
  {
    category: 'Night Photography',
    pack: 'After Hours',
    names: ['Mumbai Neon', 'Street Bokeh', 'Halogen Gold', 'Midnight Drive', 'Club Strobe', 'Moonbeam Blue', 'Lantern Glow', 'Sodium Night', 'Rooftop 2AM', 'Starlit Lens'],
    b: 0.94, c: 1.3, s: 1.24, sep: 0.04, hueBase: 195, hueStep: 14, gray: 0, tint: 'rgba(30, 58, 138, 0.18)', sparkleEvery: 4,
  },
  {
    category: 'Trending',
    pack: 'Viral Picks',
    names: ['Reels Crisp', 'Main Character', 'Clean Fit', 'Soft Rich', '90s Flash Pop', 'Cinematic Warm', 'Aesthetic Dark', 'Viral Glow', 'Gen-Z Film', 'Creator Pro'],
    b: 1.05, c: 1.15, s: 1.18, sep: 0.08, hueBase: -6, hueStep: 7, gray: 0, tint: 'rgba(139, 92, 246, 0.10)', sparkleEvery: 3,
  },
  {
    category: 'Instagram-inspired',
    pack: 'Social Classics',
    names: ['Clarendon Pro', 'Juno Glow', 'Lark Air', 'Gingham Soft', 'Valencia Warm', 'Aden Pastel', 'Ludwig Bold', 'Sierra Haze', 'Perpetua Cool', 'Hudson Crisp'],
    b: 1.04, c: 1.12, s: 1.15, sep: 0.09, hueBase: 5, hueStep: 9, gray: 0, tint: 'rgba(236, 72, 153, 0.08)', sparkleEvery: 5,
  },
];

export const EXTENDED_PREMIUM_FILTERS: PhotoFilter[] = PREMIUM_CATEGORY_RECIPES.flatMap((recipe) =>
  recipe.names.map((name, idx) => ({
    id: `${recipe.category.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${idx + 1}`,
    name,
    tier: 'premium' as const,
    pack: recipe.pack,
    category: recipe.category,
    brightness: Number((recipe.b + ((idx % 5) - 2) * 0.025).toFixed(2)),
    contrast: Number((recipe.c + ((idx % 4) - 1.5) * 0.04).toFixed(2)),
    saturate: recipe.gray >= 1 ? 0 : Number((recipe.s + ((idx % 5) - 2) * 0.05).toFixed(2)),
    sepia: Number(Math.max(0, recipe.sep + ((idx % 3) - 1) * 0.04).toFixed(2)),
    hueRotate: (recipe.hueBase + idx * recipe.hueStep + 360) % 360,
    grayscale: recipe.gray,
    tint: recipe.tint,
    sparkle: recipe.sparkleEvery ? idx % recipe.sparkleEvery === 0 : false,
  }))
);

export const ALL_CATALOG_FILTERS: PhotoFilter[] = [
  ...INITIAL_FILTERS,
  ...EXTENDED_PREMIUM_FILTERS,
];

export interface AdjustmentValues {
  intensity: number;  // 0..100
  brightness: number; // 50..150 (100 = neutral)
  contrast: number;   // 50..150 (100 = neutral)
  saturation: number; // 0..200 (100 = neutral)
}

export function canUseFilter(filter: PhotoFilter, userIsPremium: boolean): boolean {
  if (filter.tier === 'free') return true;
  return userIsPremium;
}

export function searchAndFilterCatalog(
  filters: PhotoFilter[],
  query: string,
  category: string = 'All'
): PhotoFilter[] {
  const q = query.trim().toLowerCase();
  return filters.filter((f) => {
    if (category && category !== 'All' && f.category !== category) return false;
    if (!q) return true;
    return (
      f.name.toLowerCase().includes(q) ||
      f.category.toLowerCase().includes(q) ||
      f.pack.toLowerCase().includes(q)
    );
  });
}

export function buildCanvasFilterString(
  filter: PhotoFilter,
  adjustments: AdjustmentValues
): string {
  const ratio = Math.max(0, Math.min(100, adjustments.intensity)) / 100;

  const lerp = (neutral: number, target: number) => neutral + (target - neutral) * ratio;

  const b = lerp(1, filter.brightness) * (adjustments.brightness / 100);
  const c = lerp(1, filter.contrast) * (adjustments.contrast / 100);
  const s = lerp(1, filter.saturate) * (adjustments.saturation / 100);
  const sep = lerp(0, filter.sepia);
  const hue = lerp(0, filter.hueRotate);
  const gray = lerp(0, filter.grayscale);

  return [
    `brightness(${b.toFixed(3)})`,
    `contrast(${c.toFixed(3)})`,
    `saturate(${s.toFixed(3)})`,
    `sepia(${sep.toFixed(3)})`,
    `hue-rotate(${hue.toFixed(1)}deg)`,
    `grayscale(${gray.toFixed(3)})`,
  ].join(' ');
}
