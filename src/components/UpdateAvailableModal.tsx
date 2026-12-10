import { useEffect, useState } from 'react';
import { CheckCircle2, Download, RefreshCw, Sparkles, X } from 'lucide-react';
import { clearAppCachesAndReload, formatReleaseTimestamp } from '../lib/appVersion';

export interface PendingApkUpdateInfo {
  versionCode: number;
  versionName: string;
  downloadUrl: string;
}

type ApkInstallStage =
  | 'idle'
  | 'downloading'
  | 'installing'
  | 'permission_needed'
  | 'installer_opened'
  | 'error';

declare global {
  interface Window {
    __vtApkInstallProgress?: (status: string, progress: number, message: string) => void;
  }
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
  const [apkStage, setApkStage] = useState<ApkInstallStage>('idle');
  const [apkProgress, setApkProgress] = useState(0);
  const [apkStatusMsg, setApkStatusMsg] = useState('');

  useEffect(() => {
    if (!open) {
      setApkStage('idle');
      setApkProgress(0);
      setApkStatusMsg('');
      return;
    }
    window.__vtApkInstallProgress = (status, progress, message) => {
      const normalized: ApkInstallStage =
        status === 'downloading'
          ? 'downloading'
          : status === 'installing'
            ? 'installing'
            : status === 'permission_needed' || status === 'permission_required'
              ? 'permission_needed'
              : status === 'installer_opened'
                ? 'installer_opened'
                : status === 'error' || status === 'fallback'
                  ? 'error'
                  : 'idle';
      setApkStage(normalized);
      setApkProgress(Math.max(0, Math.min(100, Number.isFinite(progress) ? progress : 0)));
      setApkStatusMsg(message || '');
    };
    return () => {
      if (window.__vtApkInstallProgress) {
        delete window.__vtApkInstallProgress;
      }
    };
  }, [open]);

  if (!open) return null;

  const nativeBridge =
    typeof window !== 'undefined'
      ? (
          window as {
            VibeTribeAndroid?: {
              downloadAndInstallApk?: (rawUrl: string, fileName?: string) => void;
            };
          }
        ).VibeTribeAndroid
      : undefined;
  const hasInAppInstaller = Boolean(nativeBridge?.downloadAndInstallApk);

  async function handleUpdateNow() {
    if (updating) return;
    setUpdating(true);
    await clearAppCachesAndReload(serverBuildId);
  }

  function handleDownloadApk() {
    if (!apkUpdate?.downloadUrl) return;
    const targetUrl = apkUpdate.downloadUrl;
    if (hasInAppInstaller && nativeBridge?.downloadAndInstallApk) {
      setApkStage('downloading');
      setApkProgress(2);
      setApkStatusMsg(`Downloading v${apkUpdate.versionName} inside app...`);
      nativeBridge.downloadAndInstallApk(
        targetUrl,
        `VIBE-TRIBE-v${apkUpdate.versionName}.apk`
      );
      return;
    }
    onApkDownloadStarted?.();
    window.location.href = targetUrl;
  }

  const hasWebUpdate = Boolean(serverBuildId && serverBuildId !== 'dev');
  const isApkPrompt = Boolean(apkUpdate);
  const apkBusy = apkStage === 'downloading' || apkStage === 'installing';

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
                  ? hasInAppInstaller
                    ? 'In-App Auto Download & Install · Stay Signed In'
                    : 'Android App Upgrade · Keep App Installed'
                  : `Released ${formatReleaseTimestamp(builtAt)} · Live OTA Update`}
              </p>
            </div>
          </div>
          {!updating && !apkBusy && (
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
            A newer VIBE TRIBE Android app (<strong className="text-white">v{apkUpdate?.versionName}</strong>) is ready.{' '}
            {hasInAppInstaller
              ? 'Tap Update Now — the app will download automatically and open Android Install right here without leaving the app or opening Chrome.'
              : 'Tap Update Now to download and install directly over your current app — your login and chats stay saved.'}
          </p>
        ) : (
          <p className="text-sm text-slate-200 leading-relaxed">
            Fresh features and improvements are ready on VIBE TRIBE. Tap{' '}
            <strong className="text-white">Update Now</strong> to load the newest version right inside your app —{' '}
            <span className="text-emerald-300 font-medium">no uninstall, no Chrome download, and you stay signed in</span>.
          </p>
        )}

        {isApkPrompt && apkStage !== 'idle' && (
          <div className="p-3.5 rounded-2xl bg-[#0D0A1B] border border-white/10 space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-white flex items-center gap-1.5">
                {apkStage === 'installer_opened' && <CheckCircle2 className="w-4 h-4 text-emerald-400" />}
                <span>{apkStatusMsg || 'Preparing update...'}</span>
              </span>
              <span className="font-mono text-pink-300 tabular-nums">{apkProgress}%</span>
            </div>
            <div className="h-2 rounded-full bg-white/10 overflow-hidden">
              <div
                className="h-full bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] transition-all duration-200"
                style={{ width: `${apkProgress}%` }}
              />
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2.5 pt-1">
          <button
            type="button"
            disabled={updating || apkBusy}
            onClick={onDismiss}
            className="min-h-[44px] px-4 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-semibold text-slate-200 whitespace-nowrap disabled:opacity-50"
          >
            {apkStage === 'installer_opened' ? 'Done' : 'Later'}
          </button>
          {isApkPrompt && (
            <button
              type="button"
              disabled={apkBusy}
              onClick={handleDownloadApk}
              className="flex-1 min-h-[44px] px-5 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] hover:opacity-95 text-xs font-bold text-white flex items-center justify-center gap-2 shadow-lg whitespace-nowrap disabled:opacity-70"
            >
              <Download className={`w-4 h-4 ${apkBusy ? 'animate-bounce' : ''}`} />
              {apkStage === 'downloading'
                ? `Downloading ${apkProgress}%...`
                : apkStage === 'installing'
                  ? 'Opening Installer...'
                  : apkStage === 'permission_needed'
                    ? 'Allow & Install'
                    : apkStage === 'installer_opened'
                      ? 'Re-open Installer'
                      : hasInAppInstaller
                        ? `Update Now (v${apkUpdate?.versionName})`
                        : `Download APK v${apkUpdate?.versionName}`}
            </button>
          )}
          {hasWebUpdate && !apkBusy && (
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
