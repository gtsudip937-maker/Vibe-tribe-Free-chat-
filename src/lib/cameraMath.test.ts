import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCameraPreviewTransform,
  computeCaptureCropRect,
  formatRecordingClock,
  resolveCameraMirrorState,
} from './cameraMath';

test('front camera mirrors by default while rear camera stays un-mirrored', () => {
  const front = resolveCameraMirrorState({ facingMode: 'user', mirrorPreference: 'auto' });
  assert.equal(front.shouldMirrorPreview, true);
  assert.equal(front.shouldMirrorCapture, true);
  assert.equal(front.label, 'Mirror On');

  const back = resolveCameraMirrorState({ facingMode: 'environment', mirrorPreference: 'auto' });
  assert.equal(back.shouldMirrorPreview, false);
  assert.equal(back.shouldMirrorCapture, false);
  assert.equal(back.label, 'Mirror Off');
});

test('explicit mirror overrides work on both front and rear cameras', () => {
  const frontNatural = resolveCameraMirrorState({ facingMode: 'user', mirrorPreference: 'natural' });
  assert.equal(frontNatural.shouldMirrorPreview, false);
  assert.equal(frontNatural.shouldMirrorCapture, false);

  const backMirrored = resolveCameraMirrorState({ facingMode: 'environment', mirrorPreference: 'mirrored' });
  assert.equal(backMirrored.shouldMirrorPreview, true);
  assert.equal(backMirrored.shouldMirrorCapture, true);
});

test('buildCameraPreviewTransform combines horizontal mirror and zoom cleanly', () => {
  assert.equal(buildCameraPreviewTransform({ mirrored: true, zoom: 1 }), 'scaleX(-1) scale(1)');
  assert.equal(buildCameraPreviewTransform({ mirrored: true, zoom: 2 }), 'scaleX(-1) scale(2)');
  assert.equal(buildCameraPreviewTransform({ mirrored: false, zoom: 1.5 }), 'scaleX(1) scale(1.5)');
  assert.equal(buildCameraPreviewTransform({ mirrored: false, zoom: 1 }), 'none');
  assert.equal(buildCameraPreviewTransform({ mirrored: false, zoom: 10 }), 'scaleX(1) scale(3)');
});

test('computeCaptureCropRect centers crop across aspect ratios and zoom levels', () => {
  const full1x = computeCaptureCropRect({
    sourceWidth: 1280,
    sourceHeight: 720,
    aspectRatio: 'full',
    zoom: 1,
  });
  assert.deepEqual(full1x, {
    sx: 0,
    sy: 0,
    sw: 1280,
    sh: 720,
    outWidth: 1280,
    outHeight: 720,
  });

  const square2x = computeCaptureCropRect({
    sourceWidth: 1280,
    sourceHeight: 720,
    aspectRatio: '1:1',
    zoom: 2,
  });
  assert.equal(square2x.outWidth, 720);
  assert.equal(square2x.outHeight, 720);
  assert.equal(square2x.sw, 360);
  assert.equal(square2x.sh, 360);
  assert.equal(square2x.sx, 460);
  assert.equal(square2x.sy, 180);

  const vertical = computeCaptureCropRect({
    sourceWidth: 1280,
    sourceHeight: 720,
    aspectRatio: '9:16',
    zoom: 1,
  });
  assert.equal(vertical.outWidth, 405);
  assert.equal(vertical.outHeight, 720);
  assert.equal(vertical.sx, Math.round((1280 - 405) / 2));
});

test('formatRecordingClock formats mm:ss consistently', () => {
  assert.equal(formatRecordingClock(0), '00:00');
  assert.equal(formatRecordingClock(9), '00:09');
  assert.equal(formatRecordingClock(75), '01:15');
});
