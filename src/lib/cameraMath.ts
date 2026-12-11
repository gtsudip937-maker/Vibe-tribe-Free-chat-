export type CameraFacingMode = 'user' | 'environment';
export type CameraMirrorPreference = 'auto' | 'mirrored' | 'natural';
export type CameraAspectRatio = 'full' | '9:16' | '3:4' | '1:1';
export type CameraCaptureMode = 'photo' | 'video';

export interface CameraMirrorResolution {
  shouldMirrorPreview: boolean;
  shouldMirrorCapture: boolean;
  label: string;
}

/**
 * Resolves whether the camera viewfinder and captured output should be horizontally mirrored.
 * - Front camera ('user') mirrors by default ('auto') so moving right moves right on screen like a real mirror.
 * - Rear camera ('environment') stays natural un-mirrored by default ('auto') so real-world text & left/right match reality.
 */
export function resolveCameraMirrorState(input: {
  facingMode: CameraFacingMode;
  mirrorPreference: CameraMirrorPreference;
}): CameraMirrorResolution {
  const { facingMode, mirrorPreference } = input;
  let mirrored: boolean;
  if (mirrorPreference === 'mirrored') {
    mirrored = true;
  } else if (mirrorPreference === 'natural') {
    mirrored = false;
  } else {
    mirrored = facingMode === 'user';
  }

  return {
    shouldMirrorPreview: mirrored,
    shouldMirrorCapture: mirrored,
    label: mirrored ? 'Mirror On' : 'Mirror Off',
  };
}

export function buildCameraPreviewTransform(input: {
  mirrored: boolean;
  zoom: number;
  flipHorizontal?: boolean;
}): string {
  const safeZoom = Math.min(3, Math.max(1, Number.isFinite(input.zoom) ? input.zoom : 1));
  const xSign = input.mirrored !== Boolean(input.flipHorizontal) ? -1 : 1;
  if (xSign === 1 && safeZoom === 1) return 'none';
  return `scaleX(${xSign}) scale(${safeZoom})`;
}

export interface CropRect {
  sx: number;
  sy: number;
  sw: number;
  sh: number;
  outWidth: number;
  outHeight: number;
}

export function parseAspectRatioValue(aspect: CameraAspectRatio): number | null {
  switch (aspect) {
    case '9:16':
      return 9 / 16;
    case '3:4':
      return 3 / 4;
    case '1:1':
      return 1;
    case 'full':
    default:
      return null;
  }
}

/**
 * Computes a centered source crop rectangle matching the selected aspect ratio & digital zoom.
 */
export function computeCaptureCropRect(input: {
  sourceWidth: number;
  sourceHeight: number;
  aspectRatio: CameraAspectRatio;
  zoom: number;
}): CropRect {
  const srcW = Math.max(1, Math.round(input.sourceWidth));
  const srcH = Math.max(1, Math.round(input.sourceHeight));
  const zoom = Math.min(3, Math.max(1, Number.isFinite(input.zoom) ? input.zoom : 1));
  const targetRatio = parseAspectRatioValue(input.aspectRatio);

  let baseW = srcW;
  let baseH = srcH;
  if (targetRatio !== null) {
    const srcRatio = srcW / srcH;
    if (srcRatio > targetRatio) {
      baseH = srcH;
      baseW = Math.round(srcH * targetRatio);
    } else {
      baseW = srcW;
      baseH = Math.round(srcW / targetRatio);
    }
  }

  const sw = Math.max(1, Math.round(baseW / zoom));
  const sh = Math.max(1, Math.round(baseH / zoom));
  const sx = Math.max(0, Math.round((srcW - sw) / 2));
  const sy = Math.max(0, Math.round((srcH - sh) / 2));

  return {
    sx,
    sy,
    sw,
    sh,
    outWidth: baseW,
    outHeight: baseH,
  };
}

export function formatRecordingClock(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}
