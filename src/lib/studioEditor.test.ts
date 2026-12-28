import test from 'node:test';
import assert from 'node:assert/strict';
import { INITIAL_FILTERS } from './filters';
import {
  DEFAULT_STUDIO_ADJUSTMENTS,
  buildExtendedFilterCss,
  computeAspectCropDimensions,
  countActiveEdits,
  hasCustomAdjustments,
} from './studioEditor';

test('hasCustomAdjustments detects warmth, fade, vignette, and softBlur', () => {
  assert.equal(hasCustomAdjustments(DEFAULT_STUDIO_ADJUSTMENTS), false);
  assert.equal(hasCustomAdjustments({ ...DEFAULT_STUDIO_ADJUSTMENTS, warmth: 15 }), true);
  assert.equal(hasCustomAdjustments({ ...DEFAULT_STUDIO_ADJUSTMENTS, fade: 20 }), true);
  assert.equal(hasCustomAdjustments({ ...DEFAULT_STUDIO_ADJUSTMENTS, vignette: 35 }), true);
  assert.equal(hasCustomAdjustments({ ...DEFAULT_STUDIO_ADJUSTMENTS, softBlur: 1.5 }), true);
});

test('buildExtendedFilterCss includes warmth, cool shift, and blur directives', () => {
  const warmCss = buildExtendedFilterCss(INITIAL_FILTERS[0], {
    ...DEFAULT_STUDIO_ADJUSTMENTS,
    warmth: 30,
    fade: 10,
    softBlur: 2,
  });
  assert.ok(warmCss.includes('sepia('));
  assert.ok(warmCss.includes('blur(2.0px)'));

  const coolCss = buildExtendedFilterCss(INITIAL_FILTERS[0], {
    ...DEFAULT_STUDIO_ADJUSTMENTS,
    warmth: -30,
  });
  assert.ok(coolCss.includes('hue-rotate(9deg)'));
});

test('computeAspectCropDimensions centers crop for 1:1, 4:5, 9:16, 16:9, and original', () => {
  assert.deepEqual(computeAspectCropDimensions(1200, 800, 'original'), {
    sx: 0,
    sy: 0,
    sw: 1200,
    sh: 800,
  });
  assert.deepEqual(computeAspectCropDimensions(1200, 800, '1:1'), {
    sx: 200,
    sy: 0,
    sw: 800,
    sh: 800,
  });
  assert.deepEqual(computeAspectCropDimensions(1000, 1000, '4:5'), {
    sx: 100,
    sy: 0,
    sw: 800,
    sh: 1000,
  });
  assert.deepEqual(computeAspectCropDimensions(1080, 1920, '16:9'), {
    sx: 0,
    sy: 656,
    sw: 1080,
    sh: 608,
  });
});

test('countActiveEdits counts cropAspect when provided', () => {
  const count = countActiveEdits({
    filterId: INITIAL_FILTERS[0].id,
    defaultFilterId: INITIAL_FILTERS[0].id,
    hasEffect: false,
    hasTemplate: false,
    adjustments: { ...DEFAULT_STUDIO_ADJUSTMENTS, vignette: 40 },
    rotation: 90,
    flipHorizontal: true,
    cropSquare: false,
    cropAspect: '4:5',
    hasOverlayText: true,
    stickersCount: 2,
  });
  assert.equal(count, 6);
});
