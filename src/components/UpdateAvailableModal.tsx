import { useState } from 'react';
import { Download, RefreshCw, Sparkles, X } from 'lucide-react';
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
  apkUpdate?: PendingApkUpdateInfo | null;
  onApkDownloadStarted?: () => void;
  onDismiss: () => void;
}

export function UpdateAvailableModal({
  open,
  serverBuildId,
  builtAt,
  apkUpdate = null,
  onApkDownloadStarted,
  onDismiss,
}: UpdateAvailableModalProps) {
  const [updating, setUpdating] = useState(false);

  if (!open) return null;

  async function handleUpdateNow() {
    if (updating) return;
    setUpdating(true);
    await clearAppCachesAndReload(serverBuildId);
  }

  function handleDownloadApk() {
    if (!apkUpdate?.downloadUrl) return;
    const targetUrl = apkUpdate.downloadUrl;
    onApkDownloadStarted?.();
    window.location.href = targetUrl;
  }

  const hasWebUpdate = Boolean(serverBuildId && serverBuildId !== 'dev');
  const isApkPrompt = Boolean(apkUpdate);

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
                {isApkPrompt ? `App Update Ready (v${apkUpdate?.versionName})` : 'New Update Available'}
              </h3>
              <p className="text-xs text-violet-200/90 mt-0.5 truncate">
                {isApkPrompt
                  ? 'Native Android APK Upgrade · Keep App Installed'
                  : `Released ${formatReleaseTimestamp(builtAt)} · Live OTA Update`}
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

        {isApkPrompt ? (
          <p className="text-sm text-slate-200 leading-relaxed">
            A newer VIBE TRIBE Android app (<strong className="text-white">v{apkUpdate?.versionName}</strong>) is ready with the Back-button navigation fix and native call/notification upgrades. Tap{' '}
            <strong className="text-white">Download Update</strong> and install it directly over your current app —{' '}
            <span className="text-emerald-300 font-medium">do not uninstall; your login and chats stay saved</span>.
          </p>
        ) : (
          <p className="text-sm text-slate-200 leading-relaxed">
            Fresh features and improvements are ready on VIBE TRIBE. Tap{' '}
            <strong className="text-white">Update Now</strong> to load the newest version right inside your app —{' '}
            <span className="text-emerald-300 font-medium">no uninstall, no cache clear, and you stay signed in</span>.
          </p>
        )}

        <div className="flex flex-wrap items-center gap-2.5 pt-1">
          <button
            type="button"
            disabled={updating}
            onClick={onDismiss}
            className="min-h-[44px] px-4 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-semibold text-slate-200 whitespace-nowrap disabled:opacity-50"
          >
            Later
          </button>
          {isApkPrompt && (
            <button
              type="button"
              onClick={handleDownloadApk}
              className="flex-1 min-h-[44px] px-5 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] hover:opacity-95 text-xs font-bold text-white flex items-center justify-center gap-2 shadow-lg whitespace-nowrap"
            >
              <Download className="w-4 h-4" />
              Download APK v{apkUpdate?.versionName}
            </button>
          )}
          {hasWebUpdate && (
            <button
              type="button"
              disabled={updating}
              onClick={handleUpdateNow}
              className={`${
                isApkPrompt
                  ? 'w-full min-h-[40px] px-4 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-semibold text-violet-100'
                  : 'flex-1 min-h-[44px] px-5 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] hover:opacity-95 text-xs font-bold text-white shadow-lg'
              } flex items-center justify-center gap-2 whitespace-nowrap disabled:opacity-75`}
            >
              <RefreshCw className={`w-4 h-4 ${updating ? 'animate-spin' : ''}`} />
              {updating ? 'Updating App...' : isApkPrompt ? 'Refresh Web Features Only' : 'Update Now'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
