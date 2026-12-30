import { useCallback, useEffect, useRef, useState } from 'react';
import { registerChildBackHandler } from '../lib/backNavigation';
import {
  ActiveCallSession,
  IncomingCallOffer,
  buildRtcIceServers,
  clearPendingIceCandidates,
  drainPendingIceCandidates,
  enqueuePendingIceCandidate,
  formatCallMediaErrorMessage,
  formatScreenShareErrorMessage,
  isScreenShareSupported,
  resolveCallBackAction,
  shouldPreserveCallOnVisibilityChange,
  shouldShowRemoteVideoLayer,
  shouldTriggerIceRestart,
  syncNativeAndroidCallState,
} from '../lib/callSignaling';
import type { UserProfile } from '../types/vibe';

interface UseGlobalCallOptions {
  currentUser: UserProfile | null;
  ws: WebSocket | null;
  incomingCall: IncomingCallOffer | null;
  onClearIncomingCall: () => void;
  onRequireAuth: () => void;
  onUnlockClick: () => void;
  onNotify: (msg: string) => void;
  onRequestWsReconnect?: () => void;
  onCallEnded?: () => void;
}

export interface StartCallPeer {
  id: string;
  displayName: string;
  avatarUrl?: string;
}

export function useGlobalCall({
  currentUser,
  ws,
  incomingCall,
  onClearIncomingCall,
  onRequireAuth,
  onUnlockClick,
  onNotify,
  onRequestWsReconnect,
  onCallEnded,
}: UseGlobalCallOptions) {
  const [activeCall, setActiveCall] = useState<ActiveCallSession | null>(null);
  const [callMinimized, setCallMinimized] = useState(false);
  const [callSec, setCallSec] = useState(0);
  const [micMuted, setMicMuted] = useState(false);
  const [camOff, setCamOff] = useState(false);
  const [speakerOn, setSpeakerOn] = useState(true);
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');
  const [screenSharing, setScreenSharing] = useState(false);
  const [peerScreenSharing, setPeerScreenSharing] = useState(false);
  const screenShareSupported = isScreenShareSupported();

  const pcRef = useRef<RTCPeerConnection | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const screenStreamRef = useRef<MediaStream | null>(null);
  const savedCamTrackRef = useRef<MediaStreamTrack | null>(null);
  const remoteStreamRef = useRef<MediaStream | null>(null);
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteAudioRef = useRef<HTMLAudioElement | null>(null);

  const wsRef = useRef<WebSocket | null>(ws);
  wsRef.current = ws;

  const activeCallRef = useRef<ActiveCallSession | null>(activeCall);
  activeCallRef.current = activeCall;

  const callMinimizedRef = useRef<boolean>(callMinimized);
  callMinimizedRef.current = callMinimized;

  const callSecRef = useRef<number>(callSec);
  callSecRef.current = callSec;

  const speakerOnRef = useRef<boolean>(speakerOn);
  speakerOnRef.current = speakerOn;

  const screenSharingRef = useRef<boolean>(screenSharing);
  screenSharingRef.current = screenSharing;

  const peerScreenSharingRef = useRef<boolean>(peerScreenSharing);
  peerScreenSharingRef.current = peerScreenSharing;

  const wakeLockRef = useRef<WakeLockSentinel | null>(null);
  const iceRestartTimerRef = useRef<number | null>(null);
  const iceRestartInFlightRef = useRef<boolean>(false);

  const isUnlocked = Boolean(currentUser);

  const releaseWakeLock = useCallback(async () => {
    const lock = wakeLockRef.current;
    wakeLockRef.current = null;
    if (lock) {
      try {
        await lock.release();
      } catch {
        // Ignore release race
      }
    }
  }, []);

  const acquireVideoWakeLock = useCallback(async () => {
    if (typeof navigator === 'undefined' || !('wakeLock' in navigator)) return;
    try {
      const sentinel = await navigator.wakeLock.request('screen');
      wakeLockRef.current = sentinel;
      sentinel.addEventListener('release', () => {
        if (wakeLockRef.current === sentinel) {
          wakeLockRef.current = null;
        }
      });
    } catch {
      // Browser may block wake lock when tab is hidden
    }
  }, []);

  const attachRemoteStream = useCallback((stream: MediaStream, callType: 'voice' | 'video') => {
    remoteStreamRef.current = stream;
    const showVideo = shouldShowRemoteVideoLayer(callType, peerScreenSharingRef.current);
    if (showVideo && remoteVideoRef.current) {
      if (remoteVideoRef.current.srcObject !== stream) {
        remoteVideoRef.current.srcObject = stream;
      }
      remoteVideoRef.current.muted = !speakerOnRef.current;
      remoteVideoRef.current.play().catch(() => {});
    }
    if (remoteAudioRef.current) {
      if (remoteAudioRef.current.srcObject !== stream) {
        remoteAudioRef.current.srcObject = stream;
      }
      // Keep root audio unmuted during voice calls OR if video DOM element isn't currently mounted
      const videoElementPlaying = showVideo && Boolean(remoteVideoRef.current);
      remoteAudioRef.current.muted = videoElementPlaying ? true : !speakerOnRef.current;
      remoteAudioRef.current.play().catch(() => {});
    }
  }, []);

  const cleanupCall = useCallback(() => {
    if (iceRestartTimerRef.current !== null) {
      window.clearTimeout(iceRestartTimerRef.current);
      iceRestartTimerRef.current = null;
    }
    iceRestartInFlightRef.current = false;

    const currentCall = activeCallRef.current;
    if (currentCall?.callId) {
      clearPendingIceCandidates(currentCall.callId);
    }
    if (pcRef.current) {
      try {
        pcRef.current.oniceconnectionstatechange = null;
        pcRef.current.onconnectionstatechange = null;
        pcRef.current.onicecandidate = null;
        pcRef.current.ontrack = null;
        pcRef.current.close();
      } catch {
        // Ignore
      }
      pcRef.current = null;
    }
    if (screenStreamRef.current) {
      for (const tr of screenStreamRef.current.getTracks()) {
        try {
          tr.onended = null;
          tr.stop();
        } catch {
          // Ignore
        }
      }
      screenStreamRef.current = null;
    }
    savedCamTrackRef.current = null;
    if (localStreamRef.current) {
      for (const tr of localStreamRef.current.getTracks()) {
        try {
          tr.stop();
        } catch {
          // Ignore
        }
      }
      localStreamRef.current = null;
    }
    remoteStreamRef.current = null;
    if (localVideoRef.current) localVideoRef.current.srcObject = null;
    if (remoteVideoRef.current) remoteVideoRef.current.srcObject = null;
    if (remoteAudioRef.current) remoteAudioRef.current.srcObject = null;
    setActiveCall(null);
    setCallMinimized(false);
    setMicMuted(false);
    setCamOff(false);
    setScreenSharing(false);
    setPeerScreenSharing(false);
    syncNativeAndroidCallState(false, false);
    void releaseWakeLock();

    try {
      if (typeof navigator !== 'undefined' && 'mediaSession' in navigator) {
        navigator.mediaSession.playbackState = 'none';
        navigator.mediaSession.metadata = null;
      }
    } catch {
      // Ignore MediaSession cleanup errors
    }
  }, [releaseWakeLock]);

  const attemptIceRecovery = useCallback(async () => {
    const pc = pcRef.current;
    const call = activeCallRef.current;
    const socket = wsRef.current;
    if (!pc || !call || !socket || socket.readyState !== WebSocket.OPEN) return;
    if (iceRestartInFlightRef.current) return;

    iceRestartInFlightRef.current = true;
    try {
      if (typeof pc.restartIce === 'function') {
        pc.restartIce();
      }
      const offer = await pc.createOffer({ iceRestart: true });
      await pc.setLocalDescription(offer);
      socket.send(
        JSON.stringify({
          event: 'call:renegotiate',
          payload: {
            callId: call.callId,
            peerId: call.peerId,
            kind: 'offer',
            sdp: offer,
          },
        })
      );
    } catch {
      // Ignore renegotiation race if peer already hung up
    } finally {
      window.setTimeout(() => {
        iceRestartInFlightRef.current = false;
      }, 6000);
    }
  }, []);

  const bindConnectionRecoveryHandlers = useCallback(
    (pc: RTCPeerConnection) => {
      const scheduleCheck = () => {
        const call = activeCallRef.current;
        if (
          !shouldTriggerIceRestart({
            hasActiveCall: Boolean(call),
            iceConnectionState: pc.iceConnectionState,
            connectionState: pc.connectionState,
            hasPendingRestart: iceRestartInFlightRef.current,
          })
        ) {
          if (
            (pc.iceConnectionState === 'connected' || pc.iceConnectionState === 'completed') &&
            iceRestartTimerRef.current !== null
          ) {
            window.clearTimeout(iceRestartTimerRef.current);
            iceRestartTimerRef.current = null;
          }
          return;
        }
        if (iceRestartTimerRef.current !== null) return;
        iceRestartTimerRef.current = window.setTimeout(() => {
          iceRestartTimerRef.current = null;
          const livePc = pcRef.current;
          if (!livePc || livePc !== pc || !activeCallRef.current) return;
          if (
            livePc.iceConnectionState === 'disconnected' ||
            livePc.iceConnectionState === 'failed' ||
            livePc.connectionState === 'failed'
          ) {
            void attemptIceRecovery();
          }
        }, 2200);
      };

      pc.oniceconnectionstatechange = scheduleCheck;
      pc.onconnectionstatechange = scheduleCheck;
    },
    [attemptIceRecovery]
  );

  // Sync Android native call foreground service + partial wake lock + MediaSession while call is live
  useEffect(() => {
    if (!activeCall) {
      syncNativeAndroidCallState(false, false);
      void releaseWakeLock();
      return;
    }

    const isVideo = activeCall.callType === 'video';
    syncNativeAndroidCallState(true, isVideo);
    if (isVideo) {
      void acquireVideoWakeLock();
    } else {
      void releaseWakeLock();
    }

    try {
      if (typeof navigator !== 'undefined' && 'mediaSession' in navigator) {
        if (typeof MediaMetadata !== 'undefined') {
          navigator.mediaSession.metadata = new MediaMetadata({
            title: activeCall.peerName || 'VIBE TRIBE Call',
            artist: isVideo ? 'VIBE TRIBE Video Call' : 'VIBE TRIBE Voice Call',
            album: 'Encrypted Call',
          });
        }
        navigator.mediaSession.playbackState = 'playing';
      }
    } catch {
      // Ignore MediaSession errors on older WebViews
    }
  }, [activeCall?.callId, activeCall?.callType, activeCall?.peerName, acquireVideoWakeLock, releaseWakeLock]);

  // Call duration timer
  useEffect(() => {
    if (!activeCall || activeCall.status !== 'connected') {
      setCallSec(0);
      return;
    }
    const i = window.setInterval(() => setCallSec((s) => s + 1), 1000);
    return () => window.clearInterval(i);
  }, [activeCall?.status, activeCall?.callId]);

  // Bind local and remote MediaStreams AFTER call UI mounts or toggles between expanded and minimized
  useEffect(() => {
    if (!activeCall) return;
    const localPreviewStream = screenSharing && screenStreamRef.current ? screenStreamRef.current : localStreamRef.current;
    if (localVideoRef.current && localPreviewStream) {
      if (localVideoRef.current.srcObject !== localPreviewStream) {
        localVideoRef.current.srcObject = localPreviewStream;
      }
      localVideoRef.current.play().catch(() => {});
    }
    const showVideo = shouldShowRemoteVideoLayer(activeCall.callType, peerScreenSharing);
    if (showVideo && remoteVideoRef.current && remoteStreamRef.current) {
      if (remoteVideoRef.current.srcObject !== remoteStreamRef.current) {
        remoteVideoRef.current.srcObject = remoteStreamRef.current;
      }
      remoteVideoRef.current.muted = !speakerOn;
      remoteVideoRef.current.play().catch(() => {});
    }
    if (remoteAudioRef.current && remoteStreamRef.current) {
      if (remoteAudioRef.current.srcObject !== remoteStreamRef.current) {
        remoteAudioRef.current.srcObject = remoteStreamRef.current;
      }
      const videoElementPlaying = showVideo && Boolean(remoteVideoRef.current);
      remoteAudioRef.current.muted = videoElementPlaying ? true : !speakerOn;
      remoteAudioRef.current.play().catch(() => {});
    }
  }, [activeCall?.callId, activeCall?.status, activeCall?.callType, speakerOn, callMinimized, screenSharing, peerScreenSharing]);

  // Preserve active call across screen-off / visibilitychange / network hiccups; resume playback & WS on wake
  useEffect(() => {
    const handleVisibilityOrFocus = () => {
      const currentCall = activeCallRef.current;
      if (!shouldPreserveCallOnVisibilityChange(currentCall)) return;

      if (document.visibilityState === 'hidden') {
        // Never disconnect WebRTC tracks or peer connection when screen locks or app goes background
        return;
      }

      if (currentCall?.callType === 'video') {
        void acquireVideoWakeLock();
      }
      if (remoteAudioRef.current && remoteStreamRef.current) {
        remoteAudioRef.current.play().catch(() => {});
      }
      if (remoteVideoRef.current && remoteStreamRef.current) {
        remoteVideoRef.current.play().catch(() => {});
      }
      if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) {
        onRequestWsReconnect?.();
      } else if (
        pcRef.current &&
        shouldTriggerIceRestart({
          hasActiveCall: true,
          iceConnectionState: pcRef.current.iceConnectionState,
          connectionState: pcRef.current.connectionState,
          hasPendingRestart: iceRestartInFlightRef.current,
        })
      ) {
        void attemptIceRecovery();
      }
    };

    const handleOnline = () => {
      if (!activeCallRef.current) return;
      if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) {
        onRequestWsReconnect?.();
      }
      window.setTimeout(() => {
        if (pcRef.current && activeCallRef.current) {
          void attemptIceRecovery();
        }
      }, 900);
    };

    document.addEventListener('visibilitychange', handleVisibilityOrFocus);
    window.addEventListener('focus', handleVisibilityOrFocus);
    window.addEventListener('online', handleOnline);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
      window.removeEventListener('focus', handleVisibilityOrFocus);
      window.removeEventListener('online', handleOnline);
    };
  }, [acquireVideoWakeLock, attemptIceRecovery, onRequestWsReconnect]);

  // Hardware Back / Escape minimizes an expanded active call into a floating bar instead of cutting the call
  useEffect(() => {
    if (!activeCall) return;
    return registerChildBackHandler(() => {
      const decision = resolveCallBackAction({
        hasActiveCall: Boolean(activeCallRef.current),
        isMinimized: callMinimizedRef.current,
      });
      if (decision === 'minimize_call') {
        setCallMinimized(true);
        return true;
      }
      return false;
    });
  }, [activeCall?.callId]);

  // Root-level WebRTC WebSocket signaling listeners (kept alive across all app sections)
  useEffect(() => {
    if (!ws) return;
    function onMsg(ev: MessageEvent) {
      try {
        const { event, payload } = JSON.parse(ev.data) as {
          event: string;
          payload: Record<string, unknown>;
        };
        if (event === 'call:answer' && pcRef.current) {
          const pc = pcRef.current;
          const answerCallId = String(payload.callId || activeCallRef.current?.callId || '');
          pc.setRemoteDescription(
            new RTCSessionDescription(payload.sdp as RTCSessionDescriptionInit)
          )
            .then(async () => {
              const queued = drainPendingIceCandidates(answerCallId);
              for (const cand of queued) {
                await pc.addIceCandidate(new RTCIceCandidate(cand)).catch(() => {});
              }
            })
            .catch(() => {});
          setActiveCall((c) => (c ? { ...c, status: 'connected', startedAt: Date.now() } : c));
        } else if (event === 'call:renegotiate' && pcRef.current) {
          const pc = pcRef.current;
          const call = activeCallRef.current;
          const msgCallId = String(payload.callId || '');
          if (!call || (msgCallId && msgCallId !== call.callId)) return;
          const kind = payload.kind === 'answer' ? 'answer' : 'offer';
          const sdp = payload.sdp as RTCSessionDescriptionInit;
          if (!sdp) return;
          if (kind === 'offer') {
            void (async () => {
              try {
                await pc.setRemoteDescription(new RTCSessionDescription(sdp));
                const answer = await pc.createAnswer();
                await pc.setLocalDescription(answer);
                wsRef.current?.send(
                  JSON.stringify({
                    event: 'call:renegotiate',
                    payload: {
                      callId: call.callId,
                      peerId: call.peerId,
                      kind: 'answer',
                      sdp: answer,
                    },
                  })
                );
              } catch {
                // Ignore glare race
              }
            })();
          } else {
            pc.setRemoteDescription(new RTCSessionDescription(sdp)).catch(() => {});
          }
        } else if (event === 'call:screen-share') {
          const call = activeCallRef.current;
          const msgCallId = String(payload.callId || '');
          if (!call || (msgCallId && msgCallId !== call.callId)) return;
          const isActive = Boolean(payload.active);
          peerScreenSharingRef.current = isActive;
          setPeerScreenSharing(isActive);
          if (isActive && remoteStreamRef.current) {
            attachRemoteStream(remoteStreamRef.current, call.callType);
          }
          if (isActive) {
            onNotify(`${call.peerName} started screen sharing.`);
          }
        } else if (event === 'call:ice' && payload.candidate) {
          const cid = String(payload.callId || '');
          const candidate = payload.candidate as RTCIceCandidateInit;
          if (pcRef.current && pcRef.current.remoteDescription) {
            pcRef.current.addIceCandidate(new RTCIceCandidate(candidate)).catch(() => {});
          } else if (cid) {
            enqueuePendingIceCandidate(cid, candidate);
          }
        } else if (event === 'call:error') {
          cleanupCall();
          onNotify(String(payload.error || 'Call could not be connected.'));
        } else if (event === 'call:reject' || event === 'call:end') {
          cleanupCall();
          onNotify(event === 'call:reject' ? 'Call declined.' : 'Call ended.');
          onCallEnded?.();
        }
      } catch {
        // Ignore non-JSON or unrelated frames
      }
    }
    ws.addEventListener('message', onMsg);
    return () => ws.removeEventListener('message', onMsg);
  }, [ws, cleanupCall, onNotify, onCallEnded]);

  // Ensure hardware resources release only when the entire SPA is unmounted
  useEffect(() => {
    return () => {
      cleanupCall();
    };
  }, [cleanupCall]);

  async function startWebRtcCall(peer: StartCallPeer, callType: 'voice' | 'video') {
    if (!currentUser) {
      onRequireAuth();
      return;
    }
    if (!isUnlocked) {
      onUnlockClick();
      return;
    }
    if (!peer.id) {
      onNotify('Select a chat to start a call.');
      return;
    }
    if (activeCallRef.current) {
      setCallMinimized(false);
      onNotify('A call is already in progress.');
      return;
    }
    const socket = wsRef.current;
    if (!socket || socket.readyState !== WebSocket.OPEN) {
      onRequestWsReconnect?.();
      onNotify('Connecting to call server... please tap Call again in a moment.');
      return;
    }
    if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
      onNotify('Voice and video calling requires HTTPS or an updated Android/Chrome browser.');
      return;
    }

    const callId = `call_${Date.now()}`;
    clearPendingIceCandidates(callId);

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: true,
        video: callType === 'video' ? { facingMode } : false,
      });
      localStreamRef.current = stream;

      const pc = new RTCPeerConnection({
        iceServers: buildRtcIceServers(),
      });
      pcRef.current = pc;
      bindConnectionRecoveryHandlers(pc);
      for (const track of stream.getTracks()) pc.addTrack(track, stream);

      pc.ontrack = (ev) => {
        const currentStream = remoteStreamRef.current;
        const incomingStream = ev.streams?.[0];
        let remoteStream: MediaStream;
        if (incomingStream) {
          remoteStream = incomingStream;
          if (ev.track.kind === 'video' && currentStream && currentStream !== incomingStream) {
            for (const audioTrack of currentStream.getAudioTracks()) {
              if (!remoteStream.getAudioTracks().some((t) => t.id === audioTrack.id)) {
                remoteStream.addTrack(audioTrack);
              }
            }
          }
        } else if (currentStream) {
          if (!currentStream.getTracks().some((t) => t.id === ev.track.id)) {
            currentStream.addTrack(ev.track);
          }
          remoteStream = currentStream;
        } else {
          remoteStream = new MediaStream([ev.track]);
        }
        attachRemoteStream(remoteStream, activeCallRef.current?.callType || callType);
      };

      pc.onicecandidate = (ev) => {
        if (ev.candidate && wsRef.current?.readyState === WebSocket.OPEN) {
          wsRef.current.send(
            JSON.stringify({
              event: 'call:ice',
              payload: { callId, peerId: peer.id, candidate: ev.candidate },
            })
          );
        }
      };

      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);

      setCallMinimized(false);
      setActiveCall({
        callId,
        peerId: peer.id,
        peerName: peer.displayName || 'Peer',
        peerAvatar: peer.avatarUrl,
        callType,
        status: 'calling',
        startedAt: Date.now(),
        isCaller: true,
      });

      socket.send(
        JSON.stringify({
          event: 'call:offer',
          payload: { callId, peerId: peer.id, callType, sdp: offer },
        })
      );
    } catch (err) {
      onNotify(formatCallMediaErrorMessage(err, callType));
      cleanupCall();
    }
  }

  async function acceptIncomingCall() {
    if (!incomingCall) return;
    const socket = wsRef.current;
    if (!socket || socket.readyState !== WebSocket.OPEN) {
      onRequestWsReconnect?.();
      onNotify('Reconnecting call server... please try accepting again.');
      return;
    }
    if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
      onNotify('Voice and video calling requires HTTPS or an updated Android/Chrome browser.');
      return;
    }

    if (activeCallRef.current) {
      cleanupCall();
    }

    const callToAccept = incomingCall;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: true,
        video: callToAccept.callType === 'video' ? { facingMode } : false,
      });
      localStreamRef.current = stream;

      const pc = new RTCPeerConnection({
        iceServers: buildRtcIceServers(),
      });
      pcRef.current = pc;
      bindConnectionRecoveryHandlers(pc);
      for (const track of stream.getTracks()) pc.addTrack(track, stream);

      pc.ontrack = (ev) => {
        const currentStream = remoteStreamRef.current;
        const incomingStream = ev.streams?.[0];
        let remoteStream: MediaStream;
        if (incomingStream) {
          remoteStream = incomingStream;
          if (ev.track.kind === 'video' && currentStream && currentStream !== incomingStream) {
            for (const audioTrack of currentStream.getAudioTracks()) {
              if (!remoteStream.getAudioTracks().some((t) => t.id === audioTrack.id)) {
                remoteStream.addTrack(audioTrack);
              }
            }
          }
        } else if (currentStream) {
          if (!currentStream.getTracks().some((t) => t.id === ev.track.id)) {
            currentStream.addTrack(ev.track);
          }
          remoteStream = currentStream;
        } else {
          remoteStream = new MediaStream([ev.track]);
        }
        attachRemoteStream(remoteStream, activeCallRef.current?.callType || callToAccept.callType);
      };

      pc.onicecandidate = (ev) => {
        if (ev.candidate && wsRef.current?.readyState === WebSocket.OPEN) {
          wsRef.current.send(
            JSON.stringify({
              event: 'call:ice',
              payload: {
                callId: callToAccept.callId,
                peerId: callToAccept.fromUserId,
                candidate: ev.candidate,
              },
            })
          );
        }
      };

      await pc.setRemoteDescription(new RTCSessionDescription(callToAccept.sdp));
      const queuedIce = drainPendingIceCandidates(callToAccept.callId);
      for (const cand of queuedIce) {
        await pc.addIceCandidate(new RTCIceCandidate(cand)).catch(() => {});
      }

      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);

      socket.send(
        JSON.stringify({
          event: 'call:answer',
          payload: { callId: callToAccept.callId, peerId: callToAccept.fromUserId, sdp: answer },
        })
      );

      setCallMinimized(false);
      setActiveCall({
        callId: callToAccept.callId,
        peerId: callToAccept.fromUserId,
        peerName: callToAccept.fromName,
        peerAvatar: callToAccept.fromAvatar,
        callType: callToAccept.callType,
        status: 'connected',
        startedAt: Date.now(),
        isCaller: false,
      });
      onClearIncomingCall();
    } catch (err) {
      onNotify(formatCallMediaErrorMessage(err, callToAccept.callType));
      cleanupCall();
    }
  }

  function rejectIncomingCall() {
    if (!incomingCall) return;
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(
        JSON.stringify({
          event: 'call:reject',
          payload: { callId: incomingCall.callId, peerId: incomingCall.fromUserId },
        })
      );
    }
    clearPendingIceCandidates(incomingCall.callId);
    onClearIncomingCall();
  }

  function endActiveCall() {
    const call = activeCallRef.current;
    if (call && wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(
        JSON.stringify({
          event: 'call:end',
          payload: {
            callId: call.callId,
            peerId: call.peerId,
            durationSec: callSecRef.current,
            missed: call.status !== 'connected',
          },
        })
      );
    }
    cleanupCall();
    onCallEnded?.();
  }

  async function switchCamera() {
    const call = activeCallRef.current;
    if (!call || call.callType !== 'video' || !localStreamRef.current) return;
    if (screenSharingRef.current) {
      onNotify('Stop screen sharing before switching camera.');
      return;
    }
    const prevFacing = facingMode;
    const nextFacing: 'user' | 'environment' = prevFacing === 'user' ? 'environment' : 'user';
    const currentVideoTrack = localStreamRef.current.getVideoTracks()[0];
    const currentDeviceId = currentVideoTrack?.getSettings?.()?.deviceId;

    // Release active camera first because most Android phones/WebViews cannot open front + rear cameras simultaneously
    for (const old of localStreamRef.current.getVideoTracks()) {
      localStreamRef.current.removeTrack(old);
      try {
        old.stop();
      } catch {
        // Ignore stop race
      }
    }

    const acquireTrack = async (targetFacing: 'user' | 'environment'): Promise<MediaStreamTrack | null> => {
      const attempts: MediaTrackConstraints[] = [
        { facingMode: { exact: targetFacing } },
        { facingMode: targetFacing },
      ];
      for (const videoConstraint of attempts) {
        try {
          const s = await navigator.mediaDevices.getUserMedia({ video: videoConstraint });
          const tr = s.getVideoTracks()[0];
          if (tr) return tr;
        } catch {
          // Try next strategy
        }
      }
      if (typeof navigator.mediaDevices.enumerateDevices === 'function') {
        try {
          const devices = await navigator.mediaDevices.enumerateDevices();
          const cameras = devices.filter((d) => d.kind === 'videoinput');
          const otherCameras = cameras.filter((d) => !currentDeviceId || d.deviceId !== currentDeviceId);
          const preferred =
            otherCameras.find((d) =>
              targetFacing === 'environment'
                ? /back|rear|environment/i.test(d.label)
                : /front|user|selfie/i.test(d.label)
            ) || otherCameras[0];
          if (preferred?.deviceId) {
            const s = await navigator.mediaDevices.getUserMedia({
              video: { deviceId: { exact: preferred.deviceId } },
            });
            const tr = s.getVideoTracks()[0];
            if (tr) return tr;
          }
        } catch {
          // Fall through
        }
      }
      return null;
    };

    try {
      let newVideoTrack = await acquireTrack(nextFacing);
      let appliedFacing: 'user' | 'environment' = nextFacing;

      if (!newVideoTrack) {
        // Restore previous camera if device genuinely has only one camera
        newVideoTrack = await acquireTrack(prevFacing);
        appliedFacing = prevFacing;
        if (newVideoTrack) {
          onNotify('Only one camera available on this device.');
        } else {
          onNotify('Camera switch is not supported on this device.');
          return;
        }
      }

      newVideoTrack.enabled = !camOff;
      localStreamRef.current.addTrack(newVideoTrack);

      const sender = pcRef.current?.getSenders().find((s) => s.track?.kind === 'video' || !s.track);
      if (sender) {
        await sender.replaceTrack(newVideoTrack);
      } else if (pcRef.current) {
        pcRef.current.addTrack(newVideoTrack, localStreamRef.current);
      }

      if (localVideoRef.current) {
        localVideoRef.current.srcObject = localStreamRef.current;
        localVideoRef.current.play().catch(() => {});
      }
      setFacingMode(appliedFacing);
    } catch {
      onNotify('Camera switch is not supported on this device.');
    }
  }

  function toggleMic() {
    setMicMuted((prev) => {
      const next = !prev;
      localStreamRef.current?.getAudioTracks().forEach((tr) => {
        tr.enabled = !next;
      });
      return next;
    });
  }

  function toggleCam() {
    setCamOff((prev) => {
      const next = !prev;
      localStreamRef.current?.getVideoTracks().forEach((tr) => {
        tr.enabled = !next;
      });
      return next;
    });
  }

  function sendScreenShareSignal(active: boolean) {
    const call = activeCallRef.current;
    const socket = wsRef.current;
    if (!call || !socket || socket.readyState !== WebSocket.OPEN) return;
    socket.send(
      JSON.stringify({
        event: 'call:screen-share',
        payload: {
          callId: call.callId,
          peerId: call.peerId,
          active,
        },
      })
    );
  }

  async function stopScreenShare(notifyPeer = true) {
    const screenStream = screenStreamRef.current;
    if (screenStream) {
      for (const tr of screenStream.getTracks()) {
        try {
          tr.onended = null;
          tr.stop();
        } catch {
          // Ignore
        }
      }
      screenStreamRef.current = null;
    }

    const pc = pcRef.current;
    const restoredCam = savedCamTrackRef.current;
    savedCamTrackRef.current = null;

    if (pc) {
      const videoSender = pc.getSenders().find((s) => s.track?.kind === 'video' || (!s.track && s !== pc.getSenders().find((a) => a.track?.kind === 'audio')));
      if (videoSender) {
        if (restoredCam && restoredCam.readyState === 'live') {
          restoredCam.enabled = !camOff;
          await videoSender.replaceTrack(restoredCam).catch(() => {});
        } else {
          await videoSender.replaceTrack(null).catch(() => {});
        }
      }
    }

    if (localVideoRef.current) {
      localVideoRef.current.srcObject = localStreamRef.current;
      localVideoRef.current.play().catch(() => {});
    }

    screenSharingRef.current = false;
    setScreenSharing(false);
    if (notifyPeer) {
      sendScreenShareSignal(false);
    }
  }

  async function toggleScreenShare() {
    const call = activeCallRef.current;
    const pc = pcRef.current;
    if (!call || !pc) {
      onNotify('Start a call first to share your screen.');
      return;
    }
    if (screenSharingRef.current) {
      await stopScreenShare(true);
      onNotify('Screen sharing stopped.');
      return;
    }
    if (!isScreenShareSupported()) {
      onNotify('Screen sharing is supported in Chrome/Edge desktop and modern Android browsers over HTTPS.');
      return;
    }

    try {
      const displayStream = await navigator.mediaDevices.getDisplayMedia({
        video: { frameRate: { ideal: 24, max: 30 } },
        audio: false,
      });
      const screenTrack = displayStream.getVideoTracks()[0];
      if (!screenTrack) {
        for (const tr of displayStream.getTracks()) tr.stop();
        onNotify('No screen video track selected.');
        return;
      }

      const existingVideoSender = pc
        .getSenders()
        .find((s) => s.track?.kind === 'video' || (!s.track && s.dtmf === null && call.callType === 'video'));
      const currentCamTrack = localStreamRef.current?.getVideoTracks()[0] || null;
      savedCamTrackRef.current = currentCamTrack && currentCamTrack.readyState === 'live' ? currentCamTrack : null;

      screenStreamRef.current = displayStream;
      screenTrack.onended = () => {
        void stopScreenShare(true);
        onNotify('Screen sharing stopped.');
      };

      if (existingVideoSender) {
        await existingVideoSender.replaceTrack(screenTrack);
      } else {
        pc.addTrack(screenTrack, displayStream);
        // Renegotiate so voice-only calls smoothly open the remote screen share view
        const socket = wsRef.current;
        if (socket && socket.readyState === WebSocket.OPEN) {
          const offer = await pc.createOffer();
          await pc.setLocalDescription(offer);
          socket.send(
            JSON.stringify({
              event: 'call:renegotiate',
              payload: {
                callId: call.callId,
                peerId: call.peerId,
                kind: 'offer',
                sdp: offer,
              },
            })
          );
        }
      }

      if (localVideoRef.current) {
        localVideoRef.current.srcObject = displayStream;
        localVideoRef.current.play().catch(() => {});
      }

      screenSharingRef.current = true;
      setScreenSharing(true);
      sendScreenShareSignal(true);
      onNotify('You are now sharing your screen.');
    } catch (err) {
      onNotify(formatScreenShareErrorMessage(err));
    }
  }

  function toggleSpeaker() {
    setSpeakerOn((s) => !s);
  }

  return {
    activeCall,
    callMinimized,
    setCallMinimized,
    callSec,
    micMuted,
    camOff,
    speakerOn,
    facingMode,
    screenSharing,
    peerScreenSharing,
    screenShareSupported,
    localVideoRef,
    remoteVideoRef,
    remoteAudioRef,
    startWebRtcCall,
    acceptIncomingCall,
    rejectIncomingCall,
    endActiveCall,
    switchCamera,
    toggleMic,
    toggleCam,
    toggleScreenShare,
    toggleSpeaker,
  };
}
