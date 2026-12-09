export interface QueuedIceCandidate {
  callId: string;
  candidate: RTCIceCandidateInit;
  queuedAt: number;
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
