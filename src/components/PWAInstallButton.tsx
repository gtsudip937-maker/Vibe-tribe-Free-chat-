import { useEffect, useState } from 'react';
import { Download, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { LATEST_ANDROID_APK_VERSION_NAME } from '../lib/appVersion';

export function PWAInstallButton({
  compact = false,
  apkDownloadReady = false,
  autoOpenInstall = false,
  allowInInstalledMode = false,
  onGuideClose,
}: {
  compact?: boolean;
  apkDownloadReady?: boolean;
  autoOpenInstall?: boolean;
  allowInInstalledMode?: boolean;
  onGuideClose?: () => void;
}) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  useEffect(() => {
    if (autoOpenInstall && !isInstalled) {
      setShowGuide(true);
    }
  }, [autoOpenInstall, isInstalled]);

  if (isInstalled && !allowInInstalledMode) {
    return null;
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      {apkDownloadReady && !isIOS && (
        <a
          href="/download-apk"
          download={`VIBE-TRIBE-v${LATEST_ANDROID_APK_VERSION_NAME}.apk`}
          className={
            compact
              ? 'min-h-[36px] px-3 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-xs font-semibold text-white flex items-center gap-1.5 whitespace-nowrap'
              : 'min-h-[42px] px-4 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-xs font-semibold text-white flex items-center gap-2 whitespace-nowrap'
          }
        >
          <Download className="w-3.5 h-3.5" />
          Download APK v{LATEST_ANDROID_APK_VERSION_NAME}
        </a>
      )}

      {!isInstalled && (isInstallable ? (
        <button
          type="button"
          onClick={install}
          className={
            compact
              ? 'min-h-[36px] px-3 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-semibold text-violet-200 flex items-center gap-1.5 whitespace-nowrap'
              : apkDownloadReady && !isIOS
                ? 'min-h-[42px] px-4 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-semibold text-white flex items-center gap-2 whitespace-nowrap'
                : 'min-h-[42px] px-4 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-xs font-semibold text-white flex items-center gap-2 whitespace-nowrap'
          }
        >
          <Download className="w-3.5 h-3.5" />
          Install App
        </button>
      ) : (
        <button
          type="button"
          onClick={() => setShowGuide(true)}
          className={
            compact
              ? 'min-h-[36px] px-3 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-medium text-violet-200 flex items-center gap-1.5 whitespace-nowrap'
              : 'min-h-[42px] px-4 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-semibold text-white flex items-center gap-2 whitespace-nowrap'
          }
        >
          <Smartphone className="w-3.5 h-3.5 text-pink-300" />
          {isIOS ? 'Install on iPhone' : `Get App (v${LATEST_ANDROID_APK_VERSION_NAME})`}
        </button>
      ))}

      {showGuide && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Install VIBE TRIBE App"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
        >
          <div className="w-full max-w-md rounded-3xl bg-[#141028] border border-white/10 p-6 text-white space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3">
                <img
                  src="/app-icon.png"
                  alt="VIBE TRIBE Logo"
                  className="w-10 h-10 rounded-xl object-cover ring-1 ring-white/15 shrink-0"
                />
                <div>
                  <h3 className="font-display text-lg font-bold leading-tight">
                    Install VIBE TRIBE App (v{LATEST_ANDROID_APK_VERSION_NAME})
                  </h3>
                  <p className="text-[11px] text-violet-300/80">Your World, Your People. · Standalone App</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setShowGuide(false);
                  onGuideClose?.();
                }}
                aria-label="Close install guide"
                className="min-h-[36px] min-w-[36px] rounded-xl flex items-center justify-center text-slate-300 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {apkDownloadReady && !isIOS && (
              <div className="p-3.5 rounded-2xl bg-gradient-to-r from-[#8B5CF6]/20 to-[#EC4899]/20 border border-pink-400/35 space-y-2.5">
                <p className="text-xs font-semibold text-white">
                  Direct Android `.APK` v{LATEST_ANDROID_APK_VERSION_NAME} Installer Ready
                </p>
                <a
                  href="/download-apk"
                  download={`VIBE-TRIBE-v${LATEST_ANDROID_APK_VERSION_NAME}.apk`}
                  className="w-full h-11 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-xs font-semibold text-white flex items-center justify-center gap-2"
                >
                  <Download className="w-4 h-4" />
                  Download VIBE-TRIBE v{LATEST_ANDROID_APK_VERSION_NAME}
                </a>
              </div>
            )}

            {isIOS ? (
              <ol className="text-xs text-slate-300 space-y-2 list-decimal list-inside leading-relaxed">
                <li>Open VIBE TRIBE directly in Safari at <span className="font-mono text-white break-all">{typeof window !== 'undefined' ? window.location.origin : ''}</span>.</li>
                <li>Tap the <strong>Share</strong> icon in the bottom toolbar.</li>
                <li>Select <strong>Add to Home Screen</strong> to launch VIBE TRIBE full-screen with its own icon and zero browser frame.</li>
              </ol>
            ) : (
              <div className="space-y-3 text-xs text-slate-300 leading-relaxed">
                <p>
                  <strong className="text-white">Quick Standalone App Setup:</strong> Tap <strong>Install App</strong> when prompted, or choose <strong>Add to Home screen</strong> from your device menu. VIBE TRIBE runs full-screen with automatic in-app feature updates.
                </p>
                <div className="p-3 rounded-xl bg-[#0B0918] border border-white/10 text-slate-300 space-y-2">
                  <strong className="text-violet-300 block">Official Package: VibeTribeOfficial (`com.VibeTribeOfficial.app`)</strong>
                  <p>
                    Once installed, all new app features sync live right inside the app without needing to re-install or switch browsers.
                  </p>
                </div>
              </div>
            )}
            <button
              type="button"
              onClick={() => {
                setShowGuide(false);
                onGuideClose?.();
              }}
              className="w-full h-11 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-xs font-semibold text-white"
            >
              Got It
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
