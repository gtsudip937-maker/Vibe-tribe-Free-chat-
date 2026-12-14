import { useEffect, useState } from 'react';
import { RefreshCw, Sparkles, X } from 'lucide-react';
import { clearAppCachesAndReload, formatReleaseTimestamp } from '../lib/appVersion';

export interface PendingApkUpdateInfo {
  versionCode: number;
  versionName: string;
  downloadUrl: string;
}

interface UpdateAvailableModalProps {
  open: boolean;
  serverBuildId: string;
  builtAt: number;
  onDismiss: () => void;
}

export function UpdateAvailableModal({
  open,
  serverBuildId,
  builtAt,
  onDismiss,
}: UpdateAvailableModalProps) {
  const [updating, setUpdating] = useState(false);
  const [progress, setProgress] = useState(0);
  const [statusLabel, setStatusLabel] = useState('Applying live update inside app...');

  useEffect(() => {
    if (!open) {
      setUpdating(false);
      setProgress(0);
      setStatusLabel('Applying live update inside app...');
    }
  }, [open]);

  if (!open) return null;

  async function handleUpdateNow() {
    if (updating) return;
    setUpdating(true);
    setProgress(25);
    setStatusLabel('Syncing new app features...');

    window.setTimeout(() => {
      setProgress(68);
      setStatusLabel('Refreshing app modules...');
    }, 180);

    window.setTimeout(() => {
      setProgress(92);
      setStatusLabel('Launching updated VIBE TRIBE...');
    }, 420);

    await clearAppCachesAndReload(serverBuildId);
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Update Available"
      data-testid="live-update-modal"
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-sm p-4"
    >
      <div className="w-full max-w-md rounded-3xl bg-[#15112B] border border-violet-400/35 shadow-2xl p-6 text-white space-y-5">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="relative shrink-0">
              <img
                src="/app-icon.png"
                alt="VIBE TRIBE App Icon"
                className="w-12 h-12 rounded-2xl object-cover ring-2 ring-pink-400/50 shadow-lg"
              />
              <span className="absolute -bottom-1 -right-1 w-5 h-5 rounded-full bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] flex items-center justify-center shadow">
                <Sparkles className="w-3 h-3 text-white" />
              </span>
            </div>
            <div className="min-w-0">
              <h3 className="font-display text-lg font-bold text-white leading-tight">
                New Update Available
              </h3>
              <p className="text-xs text-violet-200/90 mt-0.5 truncate">
                Released {formatReleaseTimestamp(builtAt)} · Instant In-App Update
              </p>
            </div>
          </div>
          {!updating && (
            <button
              type="button"
              onClick={onDismiss}
              aria-label="Dismiss update popup"
              className="min-h-[40px] min-w-[40px] rounded-xl bg-white/5 hover:bg-white/10 text-slate-300 hover:text-white flex items-center justify-center shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        <p className="text-sm text-slate-200 leading-relaxed">
          Fresh features and improvements are ready on VIBE TRIBE. Tap{' '}
          <strong className="text-white">Update Now</strong> — all new features apply automatically right inside the app while keeping your account, chats, and login intact.
        </p>

        {updating && (
          <div className="p-3.5 rounded-2xl bg-[#0D0A1B] border border-white/10 space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-white">{statusLabel}</span>
              <span className="font-mono text-pink-300 tabular-nums">{progress}%</span>
            </div>
            <div className="h-2 rounded-full bg-white/10 overflow-hidden">
              <div
                className="h-full bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] transition-all duration-300"
                style={{ width: `${progress}%` }}
              />
            </div>
          </div>
        )}

        <div className="flex items-center gap-2.5 pt-1">
          <button
            type="button"
            disabled={updating}
            onClick={onDismiss}
            className="min-h-[44px] px-4 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-semibold text-slate-200 whitespace-nowrap disabled:opacity-50"
          >
            Later
          </button>
          <button
            type="button"
            data-testid="update-web-now-btn"
            disabled={updating}
            onClick={handleUpdateNow}
            className="flex-1 min-h-[44px] px-5 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] hover:opacity-95 text-xs font-bold text-white shadow-lg flex items-center justify-center gap-2 whitespace-nowrap disabled:opacity-75"
          >
            <RefreshCw className={`w-4 h-4 ${updating ? 'animate-spin' : ''}`} />
            {updating ? 'Updating App...' : 'Update Now'}
          </button>
        </div>
      </div>
    </div>
  );
}
