export interface QueuedIceCandidate {
  callId: string;
  candidate: RTCIceCandidateInit;
  queuedAt: number;
}

export interface ActiveCallSession {
  callId: string;
  peerId: string;
  peerName: string;
  peerAvatar?: string;
  callType: 'voice' | 'video';
  status: 'calling' | 'connected';
  startedAt: number;
  isCaller?: boolean;
}

export interface IncomingCallOffer {
  callId: string;
  callType: 'voice' | 'video';
  fromUserId: string;
  fromName: string;
  fromAvatar: string;
  sdp: RTCSessionDescriptionInit;
}

const pendingIceByCallId = new Map<string, QueuedIceCandidate[]>();

export function enqueuePendingIceCandidate(
  callId: string,
  candidate: RTCIceCandidateInit,
  nowMs = Date.now()
): void {
  if (!callId || !candidate) return;
  const list = pendingIceByCallId.get(callId) || [];
  list.push({ callId, candidate, queuedAt: nowMs });
  if (list.length > 60) {
    list.shift();
  }
  pendingIceByCallId.set(callId, list);
}

export function drainPendingIceCandidates(callId: string): RTCIceCandidateInit[] {
  if (!callId) return [];
  const list = pendingIceByCallId.get(callId) || [];
  pendingIceByCallId.delete(callId);
  const cutoff = Date.now() - 120_000;
  return list.filter((entry) => entry.queuedAt >= cutoff).map((entry) => entry.candidate);
}

export function clearPendingIceCandidates(callId?: string): void {
  if (!callId) {
    pendingIceByCallId.clear();
    return;
  }
  pendingIceByCallId.delete(callId);
}

export function buildRtcIceServers(): RTCIceServer[] {
  return [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun.cloudflare.com:3478' },
    { urls: 'stun:global.stun.twilio.com:3478' },
  ];
}

export function computeIncomingCallBannerTopPx(input: {
  safeTopPx: number;
  viewportWidth: number;
  extraGapPx?: number;
}): number {
  const safeTop = Math.max(0, Math.round(input.safeTopPx || 0));
  const extraGap = Math.max(8, Math.round(input.extraGapPx ?? 22));
  if (input.viewportWidth < 768) {
    // Always leave generous breathing room below the mobile/APK status bar & cutout
    return Math.max(safeTop, 42) + extraGap;
  }
  return safeTop + 18;
}

export function resolveCallBackAction(input: {
  hasActiveCall: boolean;
  isMinimized: boolean;
}): 'minimize_call' | 'pass_through' {
  if (input.hasActiveCall && !input.isMinimized) {
    return 'minimize_call';
  }
  return 'pass_through';
}

export function shouldPreserveCallOnVisibilityChange(
  activeCall: Pick<ActiveCallSession, 'callId'> | null | undefined
): boolean {
  return Boolean(activeCall?.callId);
}

export function shouldTriggerIceRestart(input: {
  hasActiveCall: boolean;
  iceConnectionState?: string;
  connectionState?: string;
  hasPendingRestart?: boolean;
}): boolean {
  if (!input.hasActiveCall || input.hasPendingRestart) return false;
  return (
    input.iceConnectionState === 'disconnected' ||
    input.iceConnectionState === 'failed' ||
    input.connectionState === 'disconnected' ||
    input.connectionState === 'failed'
  );
}

export function syncNativeAndroidCallState(active: boolean, isVideo: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    const win = window as {
      VibeTribeAndroid?: {
        setCallActive?: (active: boolean, isVideo: boolean) => void;
      };
    };
    win.VibeTribeAndroid?.setCallActive?.(Boolean(active), Boolean(isVideo));
  } catch {
    // Ignore outside Android APK WebView
  }
}

export function formatCallMediaErrorMessage(err: unknown, callType: 'voice' | 'video'): string {
  const name = err && typeof err === 'object' && 'name' in err ? String((err as { name?: string }).name) : '';
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
    return callType === 'video'
      ? 'Allow Camera & Microphone permission in your browser/app settings to start a video call.'
      : 'Allow Microphone permission in your browser/app settings to start a voice call.';
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return callType === 'video'
      ? 'No camera or microphone found on this device.'
      : 'No microphone found on this device.';
  }
  if (name === 'NotReadableError' || name === 'TrackStartError') {
    return 'Microphone or camera is currently busy in another app. Close it and try again.';
  }
  return callType === 'video'
    ? 'Unable to access camera/microphone for video call.'
    : 'Unable to access microphone for voice call.';
}

export function isScreenShareSupported(nav?: {
  mediaDevices?: { getDisplayMedia?: unknown } | null;
}): boolean {
  const target = nav ?? (typeof navigator !== 'undefined' ? navigator : undefined);
  return Boolean(target?.mediaDevices && typeof target.mediaDevices.getDisplayMedia === 'function');
}

export function formatScreenShareErrorMessage(err: unknown): string {
  const name = err && typeof err === 'object' && 'name' in err ? String((err as { name?: string }).name) : '';
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError' || name === 'AbortError') {
    return 'Screen share cancelled or permission denied.';
  }
  if (name === 'NotSupportedError' || name === 'TypeError') {
    return 'Screen sharing is not supported in this browser or WebView. Open VIBE TRIBE in Chrome/Edge over HTTPS.';
  }
  if (name === 'NotReadableError' || name === 'TrackStartError') {
    return 'Unable to capture screen right now. Close other screen-capture apps and try again.';
  }
  return 'Could not start screen sharing on this device.';
}

export function resolveRemoteVideoFitMode(peerScreenSharing: boolean): 'object-contain' | 'object-cover' {
  return peerScreenSharing ? 'object-contain' : 'object-cover';
}

export function shouldShowRemoteVideoLayer(
  callType: 'voice' | 'video',
  peerScreenSharing: boolean
): boolean {
  return callType === 'video' || peerScreenSharing;
}
