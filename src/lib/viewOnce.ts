export type ViewOnceLimit = 0 | 1 | 2;
export type ViewOnceKind = 'image' | 'video' | 'audio' | 'file' | 'message';

export function normalizeViewLimit(raw: unknown): ViewOnceLimit {
  const num = Number(raw);
  if (num === 1) return 1;
  if (num === 2) return 2;
  return 0;
}

export function inferViewOnceKind(input: { mediaType?: string; text?: string }): ViewOnceKind {
  const mt = String(input.mediaType || '').toLowerCase();
  if (mt === 'image') return 'image';
  if (mt === 'video') return 'video';
  if (mt === 'audio') return 'audio';
  if (mt === 'file') return 'file';
  return 'message';
}

export function getViewOnceKindLabel(kind: ViewOnceKind): string {
  if (kind === 'image') return 'Photo';
  if (kind === 'video') return 'Video';
  if (kind === 'audio') return 'Voice note';
  if (kind === 'file') return 'File';
  return 'Secret message';
}

export function formatViewOncePreview(viewLimit: ViewOnceLimit, kind: ViewOnceKind): string {
  const label = getViewOnceKindLabel(kind);
  if (viewLimit === 1) return `① 1-time ${label}`;
  if (viewLimit === 2) return `② 2-time ${label}`;
  return label;
}

export function shouldMaskViewOnceContent(input: {
  viewLimit: number;
  isSender: boolean;
}): boolean {
  return normalizeViewLimit(input.viewLimit) > 0 && !input.isSender;
}

export interface ViewOnceState {
  isLimited: boolean;
  viewLimit: ViewOnceLimit;
  viewsUsed: number;
  remainingViews: number;
  expired: boolean;
  canOpen: boolean;
  senderBadge: string;
}

export function computeViewOnceState(input: {
  viewLimit?: number;
  viewsUsed?: number;
  isSender: boolean;
}): ViewOnceState {
  const limit = normalizeViewLimit(input.viewLimit);
  const used = Math.max(0, Math.floor(Number(input.viewsUsed) || 0));
  if (limit === 0) {
    return {
      isLimited: false,
      viewLimit: 0,
      viewsUsed: used,
      remainingViews: Infinity,
      expired: false,
      canOpen: false,
      senderBadge: '',
    };
  }
  const remaining = Math.max(0, limit - used);
  const expired = remaining === 0;
  let senderBadge = `${limit}× view`;
  if (expired) {
    senderBadge = 'Opened';
  } else if (used > 0) {
    senderBadge = `${used}/${limit} viewed`;
  }
  return {
    isLimited: true,
    viewLimit: limit,
    viewsUsed: used,
    remainingViews: remaining,
    expired,
    canOpen: !input.isSender && !expired,
    senderBadge,
  };
}
