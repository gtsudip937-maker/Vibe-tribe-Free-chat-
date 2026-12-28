import { buildCanvasFilterString, type PhotoFilter } from './filters';

export type StudioEditorStep = 'edit' | 'publish';
export type StudioToolTab = 'filters' | 'effects' | 'adjust' | 'crop' | 'text' | 'draw' | 'templates';
export type StudioCropAspect = 'original' | '1:1' | '4:5' | '9:16' | '16:9';
export type StudioTextStyle = 'classic' | 'pill' | 'neon' | 'outline';
export type StudioAdjustParam =
  | 'intensity'
  | 'brightness'
  | 'contrast'
  | 'saturation'
  | 'warmth'
  | 'fade'
  | 'vignette'
  | 'softBlur';

export interface StudioAdjustments {
  intensity: number;
  brightness: number;
  contrast: number;
  saturation: number;
  warmth?: number; // -50..50
  fade?: number; // 0..60
  vignette?: number; // 0..100
  softBlur?: number; // 0..6 px
}

export const DEFAULT_STUDIO_ADJUSTMENTS: Required<StudioAdjustments> = {
  intensity: 100,
  brightness: 100,
  contrast: 100,
  saturation: 100,
  warmth: 0,
  fade: 0,
  vignette: 0,
  softBlur: 0,
};

export function hasCustomAdjustments(adj: StudioAdjustments): boolean {
  return (
    adj.intensity !== DEFAULT_STUDIO_ADJUSTMENTS.intensity ||
    adj.brightness !== DEFAULT_STUDIO_ADJUSTMENTS.brightness ||
    adj.contrast !== DEFAULT_STUDIO_ADJUSTMENTS.contrast ||
    adj.saturation !== DEFAULT_STUDIO_ADJUSTMENTS.saturation ||
    (adj.warmth ?? 0) !== 0 ||
    (adj.fade ?? 0) !== 0 ||
    (adj.vignette ?? 0) !== 0 ||
    (adj.softBlur ?? 0) !== 0
  );
}

export function buildFilterThumbnailCss(filter: PhotoFilter): string {
  return buildCanvasFilterString(filter, DEFAULT_STUDIO_ADJUSTMENTS);
}

export function buildExtendedFilterCss(
  filter: PhotoFilter,
  adj: StudioAdjustments,
  extraCss?: string,
  effectBlurPx?: number
): string {
  const fadeVal = Math.max(0, Math.min(60, adj.fade ?? 0));
  const warmthVal = Math.max(-50, Math.min(50, adj.warmth ?? 0));
  const softBlurVal = Math.max(0, Math.min(6, adj.softBlur ?? 0));

  const adjustedContrast = Math.max(40, Math.round(adj.contrast - fadeVal * 0.35));
  const adjustedBrightness = Math.max(40, Math.round(adj.brightness + fadeVal * 0.22));
  const base = buildCanvasFilterString(filter, {
    intensity: adj.intensity,
    brightness: adjustedBrightness,
    contrast: adjustedContrast,
    saturation: adj.saturation,
  });

  const extras: string[] = [];
  if (warmthVal > 0) {
    extras.push(`sepia(${(warmthVal / 120).toFixed(2)})`);
    extras.push(`hue-rotate(${Math.round(-warmthVal * 0.14)}deg)`);
  } else if (warmthVal < 0) {
    extras.push(`hue-rotate(${Math.round(Math.abs(warmthVal) * 0.3)}deg)`);
  }
  const totalBlur = softBlurVal + (effectBlurPx ?? 0);
  if (totalBlur > 0) {
    extras.push(`blur(${totalBlur.toFixed(1)}px)`);
  }
  if (extraCss) extras.push(extraCss);

  return [base, ...extras].filter(Boolean).join(' ');
}

export function computeAspectCropDimensions(
  srcWidth: number,
  srcHeight: number,
  aspect: StudioCropAspect
): { sx: number; sy: number; sw: number; sh: number } {
  if (srcWidth <= 0 || srcHeight <= 0 || aspect === 'original') {
    return { sx: 0, sy: 0, sw: Math.max(1, srcWidth), sh: Math.max(1, srcHeight) };
  }
  const ratioMap: Record<Exclude<StudioCropAspect, 'original'>, number> = {
    '1:1': 1,
    '4:5': 4 / 5,
    '9:16': 9 / 16,
    '16:9': 16 / 9,
  };
  const targetRatio = ratioMap[aspect];
  const srcRatio = srcWidth / srcHeight;
  if (srcRatio > targetRatio) {
    const sw = Math.max(1, Math.round(srcHeight * targetRatio));
    return { sx: Math.round((srcWidth - sw) / 2), sy: 0, sw, sh: srcHeight };
  }
  const sh = Math.max(1, Math.round(srcWidth / targetRatio));
  return { sx: 0, sy: Math.round((srcHeight - sh) / 2), sw: srcWidth, sh };
}

export function getCropAspectCss(aspect: StudioCropAspect): string | undefined {
  switch (aspect) {
    case '1:1':
      return '1 / 1';
    case '4:5':
      return '4 / 5';
    case '9:16':
      return '9 / 16';
    case '16:9':
      return '16 / 9';
    default:
      return undefined;
  }
}

export function countActiveEdits(input: {
  filterId: string;
  defaultFilterId: string;
  hasEffect: boolean;
  hasTemplate: boolean;
  adjustments: StudioAdjustments;
  rotation: number;
  flipHorizontal?: boolean;
  cropSquare: boolean;
  cropAspect?: StudioCropAspect;
  hasOverlayText: boolean;
  stickersCount: number;
}): number {
  let count = 0;
  if (input.filterId !== input.defaultFilterId) count += 1;
  if (input.hasEffect) count += 1;
  if (input.hasTemplate) count += 1;
  if (hasCustomAdjustments(input.adjustments)) count += 1;
  if (input.rotation % 360 !== 0) count += 1;
  if (input.flipHorizontal) count += 1;
  if (input.cropAspect ? input.cropAspect !== 'original' : input.cropSquare) count += 1;
  if (input.hasOverlayText) count += 1;
  if (input.stickersCount > 0) count += 1;
  return count;
}
