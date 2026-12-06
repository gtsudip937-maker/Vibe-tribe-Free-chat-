export interface SmartColorGradePreset {
  presetName: string;
  brightness: number;
  contrast: number;
  saturation: number;
  intensity: number;
}

const MOOD_PRESETS: Array<{ keywords: string[]; preset: SmartColorGradePreset }> = [
  {
    keywords: ['night', 'neon', 'cyber', 'club', 'midnight', 'party', 'dark'],
    preset: { presetName: 'Midnight Neon', brightness: 96, contrast: 124, saturation: 132, intensity: 88 },
  },
  {
    keywords: ['golden', 'sunset', 'sun', 'warm', 'beach', 'cafe', 'coffee', 'summer'],
    preset: { presetName: 'Golden Hour Warmth', brightness: 108, contrast: 110, saturation: 122, intensity: 82 },
  },
  {
    keywords: ['vintage', 'retro', 'film', 'analog', 'classic', '35mm', 'old'],
    preset: { presetName: '35mm Vintage Film', brightness: 101, contrast: 114, saturation: 84, intensity: 78 },
  },
  {
    keywords: ['pastel', 'korean', 'soft', 'morning', 'bloom', 'cute', 'flower'],
    preset: { presetName: 'Soft Pastel Bloom', brightness: 112, contrast: 95, saturation: 108, intensity: 74 },
  },
  {
    keywords: ['bw', 'mono', 'noir', 'black', 'monochrome', 'portrait', 'studio'],
    preset: { presetName: 'Editorial Noir', brightness: 102, contrast: 128, saturation: 62, intensity: 92 },
  },
  {
    keywords: ['cinema', 'movie', 'dramatic', 'skyline', 'city', 'rain', 'travel'],
    preset: { presetName: 'Twilight Editorial', brightness: 98, contrast: 118, saturation: 112, intensity: 84 },
  },
];

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, Math.round(n)));
}

export function generateSmartColorGrade(rawMood: string | undefined | null): SmartColorGradePreset {
  const mood = (rawMood || '').trim().slice(0, 80);
  const lower = mood.toLowerCase();

  for (const entry of MOOD_PRESETS) {
    if (entry.keywords.some((k) => lower.includes(k))) {
      return { ...entry.preset };
    }
  }

  let hash = 0;
  for (let i = 0; i < lower.length; i += 1) {
    hash = (hash * 31 + lower.charCodeAt(i)) >>> 0;
  }

  const label = mood ? `${mood.slice(0, 24)} Grade` : 'Twilight Editorial';
  return {
    presetName: label,
    brightness: clamp(92 + (hash % 24), 75, 125),
    contrast: clamp(102 + ((hash >> 4) % 26), 80, 135),
    saturation: clamp(90 + ((hash >> 8) % 44), 60, 150),
    intensity: clamp(72 + ((hash >> 12) % 24), 60, 100),
  };
}
