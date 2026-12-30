import { useEffect, useState, type RefObject } from 'react';
import {
  ChevronDown,
  Maximize2,
  Mic,
  MicOff,
  Minimize2,
  MonitorOff,
  MonitorUp,
  Phone,
  PhoneOff,
  ShieldAlert,
  SwitchCamera,
  Video,
  VideoOff,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { Avatar } from './Avatar';
import {
  computeIncomingCallBannerTopPx,
  resolveRemoteVideoFitMode,
  shouldShowRemoteVideoLayer,
  type ActiveCallSession,
  type IncomingCallOffer,
} from '../lib/callSignaling';

interface GlobalCallOverlayProps {
  incomingCall: IncomingCallOffer | null;
  activeCall: ActiveCallSession | null;
  callMinimized: boolean;
  callSec: number;
  micMuted: boolean;
  camOff: boolean;
  speakerOn: boolean;
  facingMode: 'user' | 'environment';
  screenSharing: boolean;
  peerScreenSharing: boolean;
  screenShareSupported: boolean;
  hasBottomNav: boolean;
  localVideoRef: RefObject<HTMLVideoElement | null>;
  remoteVideoRef: RefObject<HTMLVideoElement | null>;
  remoteAudioRef: RefObject<HTMLAudioElement | null>;
  onAcceptIncoming: () => void;
  onRejectIncoming: () => void;
  onMinimizeCall: () => void;
  onExpandCall: () => void;
  onEndCall: () => void;
  onToggleMic: () => void;
  onToggleCam: () => void;
  onSwitchCamera: () => void;
  onToggleScreenShare: () => void;
  onToggleSpeaker: () => void;
}

function readSafeTopPx(): number {
  if (typeof window === 'undefined') return 0;
  try {
    const raw = window
      .getComputedStyle(document.documentElement)
      .getPropertyValue('--vt-safe-top')
      .trim();
    const parsed = parseFloat(raw);
    return Number.isFinite(parsed) ? parsed : 0;
  } catch {
    return 0;
  }
}

function formatDuration(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function GlobalCallOverlay({
  incomingCall,
  activeCall,
  callMinimized,
  callSec,
  micMuted,
  camOff,
  speakerOn,
  facingMode,
  screenSharing,
  peerScreenSharing,
  screenShareSupported,
  hasBottomNav,
  localVideoRef,
  remoteVideoRef,
  remoteAudioRef,
  onAcceptIncoming,
  onRejectIncoming,
  onMinimizeCall,
  onExpandCall,
  onEndCall,
  onToggleMic,
  onToggleCam,
  onSwitchCamera,
  onToggleScreenShare,
  onToggleSpeaker,
}: GlobalCallOverlayProps) {
  const [bannerTopPx, setBannerTopPx] = useState<number>(() =>
    typeof window === 'undefined'
      ? 64
      : computeIncomingCallBannerTopPx({
          safeTopPx: readSafeTopPx(),
          viewportWidth: window.innerWidth,
        })
  );
  const [showShareConfirm, setShowShareConfirm] = useState(false);
  const [peerScreenFill, setPeerScreenFill] = useState(false);

  useEffect(() => {
    if (!activeCall) {
      setShowShareConfirm(false);
      setPeerScreenFill(false);
    }
  }, [activeCall?.callId]);

  useEffect(() => {
    if (!peerScreenSharing) {
      setPeerScreenFill(false);
    }
  }, [peerScreenSharing]);

  const handleScreenShareButtonClick = () => {
    if (screenSharing) {
      onToggleScreenShare();
      return;
    }
    if (!screenShareSupported) {
      onToggleScreenShare();
      return;
    }
    setShowShareConfirm(true);
  };

  useEffect(() => {
    const recompute = () => {
      setBannerTopPx(
        computeIncomingCallBannerTopPx({
          safeTopPx: readSafeTopPx(),
          viewportWidth: window.innerWidth,
        })
      );
    };
    recompute();
    window.addEventListener('resize', recompute);
    window.addEventListener('orientationchange', recompute);
    return () => {
      window.removeEventListener('resize', recompute);
      window.removeEventListener('orientationchange', recompute);
    };
  }, [incomingCall?.callId, activeCall?.callId]);

  return (
    <>
      {/* Persistent root-level audio element stays mounted across minimize, section switches, and screen locks */}
      {activeCall && <audio ref={remoteAudioRef} autoPlay playsInline className="hidden" />}

      {/* Floating Incoming Call Notification Banner — positioned cleanly below Android status bar & notch */}
      {incomingCall && (
        <div
          data-testid="incoming-call-banner"
          role="dialog"
          aria-label={`Incoming ${incomingCall.callType} call from ${incomingCall.fromName}`}
          style={{ top: `${bannerTopPx}px` }}
          className="fixed left-3 right-3 sm:left-1/2 sm:right-auto sm:-translate-x-1/2 sm:w-full sm:max-w-lg z-[80] rounded-3xl bg-[#1A1133]/96 backdrop-blur-xl border border-pink-400/50 shadow-[0_20px_50px_rgba(0,0,0,0.65)] px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="relative shrink-0">
              <Avatar
                src={incomingCall.fromAvatar}
                name={incomingCall.fromName}
                size="md"
                frame="violet-aura"
              />
              <span className="absolute -bottom-0.5 -right-0.5 w-3.5 h-3.5 rounded-full bg-emerald-400 border-2 border-[#1A1133] animate-pulse" />
            </div>
            <div className="min-w-0">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-pink-300 flex items-center gap-1.5">
                {incomingCall.callType === 'video' ? (
                  <Video className="w-3.5 h-3.5" />
                ) : (
                  <Phone className="w-3.5 h-3.5" />
                )}
                Incoming {incomingCall.callType} call
              </p>
              <p className="text-sm sm:text-base font-bold text-white truncate">
                {incomingCall.fromName}
              </p>
              <p className="text-[11px] text-violet-200/80">
                End-to-end encrypted WebRTC call
              </p>
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 shrink-0">
            <button
              type="button"
              data-testid="incoming-call-decline"
              onClick={onRejectIncoming}
              className="min-h-[44px] px-4 rounded-2xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold flex items-center gap-1.5 shadow-lg active:scale-95 transition-transform"
            >
              <PhoneOff className="w-4 h-4" />
              Decline
            </button>
            <button
              type="button"
              data-testid="incoming-call-answer"
              onClick={onAcceptIncoming}
              className="min-h-[44px] px-5 rounded-2xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold flex items-center gap-1.5 shadow-lg active:scale-95 transition-transform"
            >
              {incomingCall.callType === 'video' ? (
                <Video className="w-4 h-4" />
              ) : (
                <Phone className="w-4 h-4" />
              )}
              Answer
            </button>
          </div>
        </div>
      )}

      {/* Full-Screen Active WebRTC Call Stage */}
      {activeCall && !callMinimized && (
        <div
          data-testid="active-call-fullscreen"
          className="fixed inset-0 z-[75] bg-[#080614] overflow-hidden select-none"
        >
          {/* Edge-to-Edge Remote Video / WhatsApp-style Screen Share Layer */}
          {screenSharing && !peerScreenSharing ? (
            <div className="absolute inset-0 bg-[#0A1014] flex flex-col items-center justify-center px-6 text-center">
              <div className="relative mb-5">
                <div className="w-24 h-24 rounded-full bg-emerald-500/15 border border-emerald-400/40 flex items-center justify-center">
                  <MonitorUp className="w-10 h-10 text-emerald-300" />
                </div>
                <span className="absolute -bottom-1 -right-1 w-6 h-6 rounded-full bg-emerald-400 border-4 border-[#0A1014] animate-pulse" />
              </div>
              <h2 className="font-display text-xl sm:text-2xl font-bold text-white">
                You&apos;re sharing your screen
              </h2>
              <p className="mt-1.5 max-w-sm text-xs sm:text-sm text-slate-300">
                Everything visible on your screen is being shared live with{' '}
                <span className="font-semibold text-white">{activeCall.peerName}</span>.
              </p>
              <button
                type="button"
                data-testid="whatsapp-stop-share-btn"
                onClick={onToggleScreenShare}
                className="mt-6 min-h-[46px] px-7 rounded-full bg-rose-600 hover:bg-rose-500 active:scale-95 transition-all text-white text-sm font-bold flex items-center gap-2 shadow-[0_12px_30px_rgba(225,29,72,0.4)]"
              >
                <MonitorOff className="w-4 h-4" />
                Stop sharing
              </button>
              {/* Keep remote video element mounted quietly in background when peer video arrives */}
              <video ref={remoteVideoRef} autoPlay playsInline className="hidden" />
            </div>
          ) : shouldShowRemoteVideoLayer(activeCall.callType, peerScreenSharing) ? (
            <div className="absolute inset-0 bg-black">
              <video
                ref={remoteVideoRef}
                data-testid="remote-video-fullscreen"
                autoPlay
                playsInline
                className={`w-full h-full ${
                  peerScreenSharing
                    ? peerScreenFill
                      ? 'object-cover'
                      : resolveRemoteVideoFitMode(true)
                    : 'object-cover'
                }`}
              />
              {activeCall.status === 'calling' && (
                <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-3 bg-[#090616]/75 backdrop-blur-sm">
                  <Avatar
                    src={activeCall.peerAvatar || ''}
                    name={activeCall.peerName}
                    size="xl"
                    frame="violet-aura"
                  />
                  <p className="text-base font-semibold text-white">{activeCall.peerName}</p>
                  <p className="text-xs text-violet-200 animate-pulse">Calling...</p>
                </div>
              )}
            </div>
          ) : (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 px-6 bg-gradient-to-b from-[#140E2C] via-[#0A071A] to-[#080614]">
              <Avatar
                src={activeCall.peerAvatar || ''}
                name={activeCall.peerName}
                size="xl"
                frame="violet-aura"
              />
              <p className="text-lg font-semibold text-white">{activeCall.peerName}</p>
              <p className="text-sm text-violet-300 text-center">
                {activeCall.status === 'calling'
                  ? 'Calling...'
                  : 'Voice call active · Safe to minimize or turn screen off'}
              </p>
            </div>
          )}

          {/* Top Gradient Header Bar */}
          <div
            style={{ paddingTop: 'calc(1rem + var(--vt-safe-top, 0px))' }}
            className="relative z-10 px-4 sm:px-6 pb-8 bg-gradient-to-b from-black/75 via-black/30 to-transparent flex items-center justify-between gap-3"
          >
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                data-testid="minimize-call-btn"
                onClick={onMinimizeCall}
                aria-label="Minimize call and continue browsing"
                title="Minimize call"
                className="min-h-[42px] min-w-[42px] rounded-full bg-black/45 backdrop-blur-md border border-white/15 hover:bg-white/20 text-white flex items-center justify-center shrink-0"
              >
                <ChevronDown className="w-5 h-5" />
              </button>
              <Avatar src={activeCall.peerAvatar || ''} name={activeCall.peerName} size="md" />
              <div className="min-w-0">
                <p className="text-base sm:text-lg font-display font-bold text-white truncate drop-shadow">
                  {activeCall.peerName}
                </p>
                <p className="text-xs text-violet-200 font-mono tabular-nums drop-shadow">
                  {activeCall.status === 'calling' ? 'Ringing...' : formatDuration(callSec)}
                </p>
              </div>
            </div>
            <span className="text-[11px] text-emerald-300 font-medium px-2.5 py-1 rounded-full bg-black/45 backdrop-blur-md border border-emerald-400/30 shrink-0">
              Encrypted Call
            </span>
          </div>

          {/* WhatsApp-style Live Screen Share Status Pill + Zoom Fit/Fill Toggle */}
          {peerScreenSharing && (
            <div
              style={{ top: 'calc(4.75rem + var(--vt-safe-top, 0px))' }}
              className="fixed left-1/2 -translate-x-1/2 z-20 px-3.5 py-1.5 rounded-full bg-black/70 backdrop-blur-md border border-emerald-400/45 shadow-lg flex items-center gap-2 text-[11px] font-semibold text-emerald-100 whitespace-nowrap"
            >
              <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse shrink-0" />
              <span>{activeCall.peerName} is sharing screen</span>
              <button
                type="button"
                onClick={() => setPeerScreenFill((v) => !v)}
                className="ml-1 px-2 py-0.5 rounded-full bg-white/15 hover:bg-white/25 text-white text-[10px] font-bold flex items-center gap-1"
              >
                {peerScreenFill ? (
                  <>
                    <Minimize2 className="w-3 h-3" /> Fit
                  </>
                ) : (
                  <>
                    <Maximize2 className="w-3 h-3" /> Fill
                  </>
                )}
              </button>
            </div>
          )}

          {/* WhatsApp-style Pre-Share Confirmation Sheet */}
          {showShareConfirm && (
            <div
              role="dialog"
              aria-modal="true"
              aria-label="Start screen sharing confirmation"
              className="fixed inset-0 z-[85] bg-black/70 backdrop-blur-sm flex items-end sm:items-center justify-center p-4"
            >
              <div className="w-full max-w-sm rounded-3xl bg-[#161E24] border border-white/15 shadow-2xl p-6 space-y-4 text-center">
                <div className="w-14 h-14 mx-auto rounded-2xl bg-emerald-500/20 border border-emerald-400/35 flex items-center justify-center">
                  <ShieldAlert className="w-7 h-7 text-emerald-300" />
                </div>
                <div className="space-y-1.5">
                  <h3 className="font-display text-lg font-bold text-white">
                    Share your screen?
                  </h3>
                  <p className="text-xs text-slate-300 leading-relaxed">
                    Everything on your screen — including notifications, messages, and media — will
                    be visible to <span className="font-semibold text-white">{activeCall.peerName}</span>.
                  </p>
                </div>
                <div className="flex items-center gap-2.5 pt-1">
                  <button
                    type="button"
                    onClick={() => setShowShareConfirm(false)}
                    className="flex-1 min-h-[44px] rounded-2xl bg-white/10 hover:bg-white/20 text-sm font-semibold text-white transition-colors"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    data-testid="confirm-start-screen-share-btn"
                    onClick={() => {
                      setShowShareConfirm(false);
                      onToggleScreenShare();
                    }}
                    className="flex-1 min-h-[44px] rounded-2xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-sm font-bold transition-colors flex items-center justify-center gap-1.5"
                  >
                    <MonitorUp className="w-4 h-4" />
                    Start sharing
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Compact 9:16 Bottom-Left Self Camera / Screen Share Preview PiP */}
          {(activeCall.callType === 'video' || screenSharing) && (
            <button
              type="button"
              data-testid="local-video-pip"
              onClick={screenSharing ? onToggleScreenShare : onSwitchCamera}
              title={screenSharing ? 'Tap to stop screen share' : 'Tap to switch front/back camera'}
              aria-label={screenSharing ? 'Your shared screen preview. Tap to stop' : 'Self camera preview. Tap to switch camera'}
              style={{ bottom: 'calc(6.5rem + var(--vt-safe-bottom, 0px))' }}
              className={`fixed left-3.5 sm:left-6 z-20 ${
                screenSharing ? 'w-[128px] sm:w-[164px] aspect-video' : 'w-[86px] sm:w-[104px] aspect-[9/16]'
              } rounded-2xl overflow-hidden bg-[#131026] border-2 ${
                screenSharing ? 'border-emerald-400/70' : 'border-white/30'
              } shadow-[0_14px_34px_rgba(0,0,0,0.65)] group`}
            >
              <video
                ref={localVideoRef}
                autoPlay
                muted
                playsInline
                className={`w-full h-full ${
                  screenSharing ? 'object-contain bg-black' : 'object-cover'
                } ${
                  !screenSharing && facingMode === 'user' ? '-scale-x-100' : ''
                } ${!screenSharing && camOff ? 'opacity-20' : 'opacity-100'}`}
              />
              {!screenSharing && camOff && (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-1 bg-black/60 text-white/80">
                  <VideoOff className="w-4 h-4" />
                  <span className="text-[9px] font-semibold">Cam Off</span>
                </div>
              )}
              <span className="absolute bottom-1.5 right-1.5 w-6 h-6 rounded-full bg-black/60 backdrop-blur-sm text-white flex items-center justify-center border border-white/15">
                {screenSharing ? <MonitorOff className="w-3 h-3 text-rose-300" /> : <SwitchCamera className="w-3 h-3" />}
              </span>
            </button>
          )}

          {/* Bottom Frosted Control Dock */}
          <div
            style={{ paddingBottom: 'calc(1.35rem + var(--vt-safe-bottom, 0px))' }}
            className="fixed bottom-0 left-0 right-0 z-10 pt-10 px-4 bg-gradient-to-t from-black/85 via-black/45 to-transparent flex items-center justify-center"
          >
            <div className="px-3.5 py-2.5 rounded-full bg-black/55 backdrop-blur-xl border border-white/15 shadow-2xl flex items-center justify-center gap-2.5 sm:gap-3.5">
              <button
                type="button"
                onClick={onToggleMic}
                aria-label="Toggle microphone"
                className={`min-h-[48px] min-w-[48px] sm:min-h-[52px] sm:min-w-[52px] rounded-full flex items-center justify-center transition-colors ${
                  micMuted ? 'bg-rose-500/80 text-white' : 'bg-white/15 hover:bg-white/25 text-white'
                }`}
              >
                {micMuted ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
              </button>

              {activeCall.callType === 'video' && (
                <>
                  <button
                    type="button"
                    onClick={onToggleCam}
                    aria-label="Toggle camera"
                    className={`min-h-[48px] min-w-[48px] sm:min-h-[52px] sm:min-w-[52px] rounded-full flex items-center justify-center transition-colors ${
                      camOff ? 'bg-rose-500/80 text-white' : 'bg-white/15 hover:bg-white/25 text-white'
                    }`}
                  >
                    <VideoOff className="w-5 h-5" />
                  </button>
                  <button
                    type="button"
                    data-testid="switch-camera-btn"
                    onClick={onSwitchCamera}
                    aria-label="Switch camera"
                    title="Switch Front / Back Camera"
                    className="min-h-[48px] min-w-[48px] sm:min-h-[52px] sm:min-w-[52px] rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center transition-colors"
                  >
                    <SwitchCamera className="w-5 h-5" />
                  </button>
                </>
              )}

              <button
                type="button"
                data-testid="screen-share-btn"
                onClick={handleScreenShareButtonClick}
                aria-label={screenSharing ? 'Stop screen sharing' : 'Share your screen'}
                title={
                  screenSharing
                    ? 'Stop Screen Share'
                    : screenShareSupported
                      ? 'Share Screen'
                      : 'Screen Share (requires supported browser over HTTPS)'
                }
                className={`min-h-[48px] min-w-[48px] sm:min-h-[52px] sm:min-w-[52px] rounded-full flex items-center justify-center transition-colors ${
                  screenSharing
                    ? 'bg-emerald-500 text-slate-950 shadow-lg shadow-emerald-500/30'
                    : screenShareSupported
                      ? 'bg-white/15 hover:bg-white/25 text-white'
                      : 'bg-white/10 text-white/45'
                }`}
              >
                {screenSharing ? <MonitorOff className="w-5 h-5" /> : <MonitorUp className="w-5 h-5" />}
              </button>

              <button
                type="button"
                onClick={onToggleSpeaker}
                aria-label="Toggle speaker"
                className={`min-h-[48px] min-w-[48px] sm:min-h-[52px] sm:min-w-[52px] rounded-full flex items-center justify-center transition-colors ${
                  speakerOn ? 'bg-violet-500/50 text-violet-100' : 'bg-white/15 text-white'
                }`}
              >
                {speakerOn ? <Volume2 className="w-5 h-5" /> : <VolumeX className="w-5 h-5" />}
              </button>

              <button
                type="button"
                data-testid="fullscreen-end-call-btn"
                onClick={onEndCall}
                aria-label="End call"
                className="min-h-[48px] sm:min-h-[52px] px-5 sm:px-6 rounded-full bg-rose-600 hover:bg-rose-500 text-white text-sm font-semibold flex items-center gap-2 shadow-lg"
              >
                <PhoneOff className="w-5 h-5" /> End
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Minimized Floating Ongoing Call Pill / Video PiP — persists across Home, Reels, Explore, Chats & Profile */}
      {activeCall && callMinimized && (
        <div
          data-testid="minimized-call-bar"
          style={{
            bottom: hasBottomNav
              ? 'calc(4.75rem + var(--vt-safe-bottom, 0px))'
              : 'calc(1rem + var(--vt-safe-bottom, 0px))',
          }}
          className="fixed right-3 left-3 sm:left-auto sm:right-5 sm:w-[340px] z-[72] rounded-2xl bg-[#15112B]/96 backdrop-blur-xl border border-emerald-400/45 shadow-[0_14px_40px_rgba(0,0,0,0.6)] p-2.5 flex items-center justify-between gap-2.5"
        >
          {shouldShowRemoteVideoLayer(activeCall.callType, peerScreenSharing) && (
            <button
              type="button"
              onClick={onExpandCall}
              aria-label="Return to full video call"
              className="w-14 h-16 rounded-xl overflow-hidden bg-black shrink-0 relative border border-white/15"
            >
              <video
                ref={remoteVideoRef}
                autoPlay
                playsInline
                className={`w-full h-full ${resolveRemoteVideoFitMode(peerScreenSharing)}`}
              />
            </button>
          )}

          <button
            type="button"
            data-testid="expand-call-btn"
            onClick={onExpandCall}
            className="flex-1 min-w-0 flex items-center gap-2.5 text-left py-1 px-1 rounded-xl hover:bg-white/5 transition-colors"
          >
            {!shouldShowRemoteVideoLayer(activeCall.callType, peerScreenSharing) && (
              <Avatar src={activeCall.peerAvatar || ''} name={activeCall.peerName} size="sm" />
            )}
            <div className="min-w-0">
              <p className="text-xs font-bold text-white truncate flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse shrink-0" />
                <span className="truncate">{activeCall.peerName}</span>
              </p>
              <p className="text-[11px] text-emerald-300 font-mono tabular-nums truncate">
                {activeCall.status === 'calling' ? 'Ringing...' : formatDuration(callSec)} · Tap to open
              </p>
            </div>
          </button>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={onToggleMic}
              aria-label={micMuted ? 'Unmute microphone' : 'Mute microphone'}
              className={`min-h-[38px] min-w-[38px] rounded-xl flex items-center justify-center ${
                micMuted ? 'bg-rose-500/30 text-rose-200' : 'bg-white/10 text-white'
              }`}
            >
              {micMuted ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={onExpandCall}
              aria-label="Expand call screen"
              className="min-h-[38px] min-w-[38px] rounded-xl bg-white/10 text-violet-200 flex items-center justify-center"
            >
              <Maximize2 className="w-4 h-4" />
            </button>
            <button
              type="button"
              data-testid="minimized-end-call-btn"
              onClick={onEndCall}
              aria-label="End ongoing call"
              className="min-h-[38px] min-w-[38px] rounded-xl bg-rose-600 hover:bg-rose-500 text-white flex items-center justify-center"
            >
              <PhoneOff className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}
    </>
  );
}
