import { useEffect } from 'react';
import { Copy, ExternalLink, ShieldCheck, X } from 'lucide-react';
import {
  PRIVACY_POLICY_SECTIONS,
  VIBE_TRIBE_APP_NAME,
  VIBE_TRIBE_PRIVACY_CONTACT_EMAIL,
  VIBE_TRIBE_PRIVACY_UPDATED,
  renderPrivacyPolicyPlainText,
} from '../lib/privacyPolicy';
import { registerChildBackHandler } from '../lib/backNavigation';

interface PrivacyPolicyModalProps {
  open: boolean;
  onClose: () => void;
  onNotify?: (msg: string) => void;
}

export function PrivacyPolicyModal({
  open,
  onClose,
  onNotify,
}: PrivacyPolicyModalProps) {
  useEffect(() => {
    if (!open) return;
    return registerChildBackHandler(() => {
      onClose();
      return true;
    });
  }, [open, onClose]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const publicUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}/privacy-policy`
      : '/privacy-policy';

  async function handleCopyPolicy() {
    try {
      await navigator.clipboard.writeText(renderPrivacyPolicyPlainText());
      onNotify?.('Privacy Policy text copied!');
    } catch {
      onNotify?.('Unable to copy Privacy Policy text.');
    }
  }

  async function handleCopyUrl() {
    try {
      await navigator.clipboard.writeText(publicUrl);
      onNotify?.('Privacy Policy URL copied!');
    } catch {
      onNotify?.(publicUrl);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="VIBE TRIBE Privacy Policy"
      data-testid="privacy-policy-modal"
      className="fixed inset-0 z-[75] flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-sm p-0 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full sm:max-w-2xl h-[88dvh] sm:max-h-[85dvh] rounded-t-3xl sm:rounded-3xl bg-[#131026] border border-white/15 text-white flex flex-col overflow-hidden shadow-2xl">
        {/* Header */}
        <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between gap-3 bg-[#16122E] shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <ShieldCheck className="w-5 h-5 text-emerald-400 shrink-0" />
            <div className="min-w-0">
              <h3 className="font-display text-base sm:text-lg font-bold text-white truncate">
                {VIBE_TRIBE_APP_NAME} Privacy Policy
              </h3>
              <p className="text-[11px] text-slate-400 truncate">
                Last Updated: {VIBE_TRIBE_PRIVACY_UPDATED} · {VIBE_TRIBE_PRIVACY_CONTACT_EMAIL}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close privacy policy"
            className="min-h-[40px] min-w-[40px] rounded-xl bg-white/5 hover:bg-white/10 text-slate-300 flex items-center justify-center shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
          <div className="rounded-2xl bg-[#0B0918] border border-white/10 p-3.5 flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="text-[11px] text-slate-400">Public Privacy Policy Link (Play Store / App)</p>
              <p className="text-xs font-mono text-violet-300 truncate">{publicUrl}</p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleCopyUrl}
                className="min-h-[34px] px-3 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-medium text-white flex items-center gap-1.5"
              >
                <Copy className="w-3.5 h-3.5" />
                Copy Link
              </button>
              <a
                href="/privacy-policy"
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-[34px] px-3 rounded-xl bg-violet-500/20 hover:bg-violet-500/30 border border-violet-400/35 text-xs font-medium text-violet-100 flex items-center gap-1"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                Open Page
              </a>
            </div>
          </div>

          {PRIVACY_POLICY_SECTIONS.map((sec) => (
            <section
              key={sec.id}
              className="rounded-2xl bg-[#0B0918] border border-white/10 p-4 space-y-2"
            >
              <h4 className="text-xs sm:text-sm font-bold text-white">{sec.title}</h4>
              <ul className="space-y-1.5 text-xs text-slate-300 leading-relaxed list-disc pl-4">
                {sec.bullets.map((bullet, idx) => (
                  <li key={idx}>{bullet}</li>
                ))}
              </ul>
            </section>
          ))}
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-white/10 bg-[#16122E] flex items-center justify-between gap-3 shrink-0">
          <button
            type="button"
            onClick={handleCopyPolicy}
            className="min-h-[40px] px-4 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-semibold text-white flex items-center gap-1.5"
          >
            <Copy className="w-3.5 h-3.5" />
            Copy Full Policy
          </button>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] px-5 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-xs font-semibold text-white"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
