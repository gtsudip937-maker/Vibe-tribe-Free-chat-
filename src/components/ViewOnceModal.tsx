import { EyeOff, Lock, ShieldCheck, X } from 'lucide-react';
import { getViewOnceKindLabel, type ViewOnceKind, type ViewOnceLimit } from '../lib/viewOnce';
import { stripVoiceWaveToken } from '../lib/chatHelpers';

export interface ActiveViewOncePayload {
  messageId: string;
  senderName: string;
  text: string;
  mediaUrl: string;
  mediaType: string;
  fileName: string;
  viewLimit: ViewOnceLimit;
  viewsUsed: number;
  remainingViews: number;
  kind: ViewOnceKind;
}

interface ViewOnceModalProps {
  item: ActiveViewOncePayload | null;
  onClose: () => void;
}

export function ViewOnceModal({ item, onClose }: ViewOnceModalProps) {
  if (!item) return null;

  const cleanText = stripVoiceWaveToken(item.text || '');
  const label = getViewOnceKindLabel(item.kind);

  return (
    <div
      data-testid="view-once-modal"
      role="dialog"
      aria-modal="true"
      aria-label={`Protected ${label} from ${item.senderName}`}
      onContextMenu={(e) => e.preventDefault()}
      className="fixed inset-0 z-[95] bg-[#05040A]/97 backdrop-blur-xl flex flex-col select-none"
    >
      {/* Top Bar */}
      <div
        style={{ paddingTop: 'calc(0.9rem + var(--vt-safe-top, 0px))' }}
        className="px-4 sm:px-6 pb-3 flex items-center justify-between gap-3 border-b border-white/10 bg-black/40"
      >
        <div className="flex items-center gap-3 min-w-0">
          <span className="w-9 h-9 rounded-full bg-emerald-500/20 border border-emerald-400/50 text-emerald-200 font-bold text-sm flex items-center justify-center shrink-0">
            {item.viewLimit === 2 ? '2' : '1'}
          </span>
          <div className="min-w-0">
            <p className="text-sm font-semibold text-white truncate">
              {item.senderName} · {label}
            </p>
            <p className="text-[11px] text-emerald-300 flex items-center gap-1">
              <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
              {item.remainingViews > 0
                ? `${item.remainingViews} view${item.remainingViews === 1 ? '' : 's'} left after closing`
                : 'Last view · Closes & locks permanently'}
            </p>
          </div>
        </div>
        <button
          type="button"
          data-testid="view-once-close-btn"
          onClick={onClose}
          aria-label="Close protected message"
          className="min-h-[40px] min-w-[40px] rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center shrink-0"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Main Protected Stage */}
      <div className="relative flex-1 overflow-auto flex flex-col items-center justify-center p-4 sm:p-8">
        {/* Subtle watermark deterrent */}
        <div className="pointer-events-none fixed inset-0 flex items-center justify-center opacity-[0.04] rotate-[-18deg]">
          <p className="font-display text-4xl sm:text-6xl font-black tracking-widest text-white">
            VIBE TRIBE · {item.viewLimit}× VIEW
          </p>
        </div>

        {item.kind === 'image' && item.mediaUrl ? (
          <img
            src={item.mediaUrl}
            alt="Protected photo"
            draggable={false}
            className="max-h-[72vh] max-w-full rounded-2xl object-contain shadow-2xl border border-white/10"
          />
        ) : item.kind === 'video' && item.mediaUrl ? (
          <video
            src={item.mediaUrl}
            controls
            autoPlay
            playsInline
            controlsList="nodownload noplaybackrate"
            disablePictureInPicture
            className="max-h-[72vh] max-w-full rounded-2xl bg-black shadow-2xl border border-white/10"
          />
        ) : item.kind === 'audio' && item.mediaUrl ? (
          <div className="w-full max-w-md rounded-3xl bg-[#131026] border border-emerald-400/35 p-6 space-y-4 shadow-2xl text-center">
            <div className="w-16 h-16 mx-auto rounded-full bg-gradient-to-br from-emerald-500/30 to-violet-500/30 border border-emerald-400/40 flex items-center justify-center">
              <span className="font-display text-2xl font-bold text-emerald-200">
                {item.viewLimit === 2 ? '②' : '①'}
              </span>
            </div>
            <div>
              <p className="text-sm font-semibold text-white">{item.fileName || 'Protected Voice Note'}</p>
              <p className="text-xs text-slate-400 mt-0.5">No download · Protected playback</p>
            </div>
            <audio
              src={item.mediaUrl}
              controls
              autoPlay
              controlsList="nodownload"
              className="w-full"
            />
            {cleanText && (
              <p className="text-xs text-violet-200/90 bg-black/30 rounded-xl px-3 py-2 border border-white/10">
                &ldquo;{cleanText}&rdquo;
              </p>
            )}
          </div>
        ) : (
          <div className="w-full max-w-md rounded-3xl bg-[#15112B] border border-emerald-400/35 p-6 sm:p-8 shadow-2xl space-y-4 text-center">
            <div className="w-12 h-12 mx-auto rounded-2xl bg-emerald-500/20 border border-emerald-400/40 flex items-center justify-center">
              <Lock className="w-5 h-5 text-emerald-300" />
            </div>
            <p className="text-base sm:text-lg font-medium text-white whitespace-pre-wrap break-words leading-relaxed">
              {cleanText || 'Protected message'}
            </p>
          </div>
        )}
      </div>

      {/* Footer Notice */}
      <div
        style={{ paddingBottom: 'calc(1rem + var(--vt-safe-bottom, 0px))' }}
        className="px-4 pt-3 border-t border-white/10 bg-black/40 flex items-center justify-center gap-2 text-[11px] text-slate-400 text-center"
      >
        <EyeOff className="w-3.5 h-3.5 text-emerald-300 shrink-0" />
        <span>
          Download disabled. {item.remainingViews === 0 ? 'Once closed, this cannot be opened again.' : 'Closing uses 1 view.'}
        </span>
      </div>
    </div>
  );
}
