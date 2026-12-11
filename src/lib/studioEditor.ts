import { buildCanvasFilterString, type PhotoFilter } from './filters';

export type StudioEditorStep = 'edit' | 'publish';
export type StudioToolTab = 'filters' | 'effects' | 'templates' | 'adjust' | 'overlay';

export interface StudioAdjustments {
  intensity: number;
  brightness: number;
  contrast: number;
  saturation: number;
}

export const DEFAULT_STUDIO_ADJUSTMENTS: StudioAdjustments = {
  intensity: 100,
  brightness: 100,
  contrast: 100,
  saturation: 100,
};

export function hasCustomAdjustments(adj: StudioAdjustments): boolean {
  return (
    adj.intensity !== DEFAULT_STUDIO_ADJUSTMENTS.intensity ||
    adj.brightness !== DEFAULT_STUDIO_ADJUSTMENTS.brightness ||
    adj.contrast !== DEFAULT_STUDIO_ADJUSTMENTS.contrast ||
    adj.saturation !== DEFAULT_STUDIO_ADJUSTMENTS.saturation
  );
}

export function buildFilterThumbnailCss(filter: PhotoFilter): string {
  return buildCanvasFilterString(filter, DEFAULT_STUDIO_ADJUSTMENTS);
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
  if (input.cropSquare) count += 1;
  if (input.hasOverlayText) count += 1;
  if (input.stickersCount > 0) count += 1;
  return count;
}
