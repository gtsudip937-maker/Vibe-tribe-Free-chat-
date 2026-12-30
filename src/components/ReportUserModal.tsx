import { useEffect, useState } from 'react';
import { AlertTriangle, Flag, Info, ShieldAlert, X } from 'lucide-react';
import {
  REPORT_MAX_DETAILS_LENGTH,
  REPORT_REASONS,
  type ReportReasonKey,
} from '../lib/reporting';
import { apiFetch } from '../utils/api';

export interface ReportTargetUser {
  id: string;
  username: string;
  displayName?: string;
}

interface ReportUserModalProps {
  target: ReportTargetUser | null;
  reporterUsername?: string;
  onClose: () => void;
  onNotify: (msg: string) => void;
  onSubmitted?: (info: { reportId: string; reasonLabel: string; totalReportsForTarget: number }) => void;
}

export function ReportUserModal({
  target,
  reporterUsername,
  onClose,
  onNotify,
  onSubmitted,
}: ReportUserModalProps) {
  const [reason, setReason] = useState<ReportReasonKey>('harassment');
  const [details, setDetails] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!target) return;
    setReason('harassment');
    setDetails('');
    setSubmitting(false);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [target, onClose]);

  if (!target) return null;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!target || submitting) return;
    setSubmitting(true);
    try {
      const res = await apiFetch<{
        ok: boolean;
        reportId: string;
        reasonLabel: string;
        totalReportsForTarget: number;
      }>(`/api/social/users/${target.id}/report`, {
        method: 'POST',
        body: JSON.stringify({ reason, details: details.trim() }),
      });
      onNotify(
        `Report sent to Admin Panel for @${target.username}. They have been notified with your username.`
      );
      onSubmitted?.({
        reportId: res.reportId,
        reasonLabel: res.reasonLabel,
        totalReportsForTarget: res.totalReportsForTarget,
      });
      onClose();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to submit report');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Report @${target.username}`}
      data-testid="report-user-modal"
      className="fixed inset-0 z-[130] flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget && !submitting) onClose();
      }}
    >
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-md max-h-[90dvh] flex flex-col rounded-3xl bg-[#141028] border border-white/10 shadow-2xl text-white overflow-hidden"
      >
        <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-white/10 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-2xl bg-rose-500/15 border border-rose-400/30 flex items-center justify-center text-rose-300 shrink-0">
              <Flag className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="font-display text-base font-semibold truncate">
                Report @{target.username}
              </h3>
              <p className="text-[11px] text-slate-400 truncate">
                {target.displayName || 'Select what happened so admins can take action'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            aria-label="Close report modal"
            className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl text-slate-300 hover:bg-white/10 transition-colors shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          <div className="space-y-1.5">
            <p className="text-xs font-medium text-slate-300">Why are you reporting this account?</p>
            <div className="grid grid-cols-1 gap-1.5">
              {REPORT_REASONS.map((opt) => {
                const selected = reason === opt.key;
                const isHigh = opt.severity === 'high';
                return (
                  <button
                    key={opt.key}
                    type="button"
                    data-testid={`report-reason-${opt.key}`}
                    onClick={() => setReason(opt.key)}
                    className={`w-full text-left px-3.5 py-2.5 rounded-2xl border transition-colors ${
                      selected
                        ? isHigh
                          ? 'bg-rose-500/20 border-rose-400/60 text-white'
                          : 'bg-violet-500/20 border-violet-400/60 text-white'
                        : 'bg-[#0B0918] border-white/10 text-slate-200 hover:border-white/25'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold flex items-center gap-1.5">
                        {isHigh && <ShieldAlert className="w-3.5 h-3.5 text-rose-400 shrink-0" />}
                        {opt.label}
                      </span>
                      {isHigh && (
                        <span className="px-1.5 py-0.5 rounded text-[9px] font-bold uppercase tracking-wider bg-rose-500/25 text-rose-200 shrink-0">
                          Urgent
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-slate-400 mt-0.5 leading-snug">
                      {opt.description}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <label htmlFor="report-details" className="text-xs font-medium text-slate-300">
                Additional details (optional)
              </label>
              <span className="text-[10px] text-slate-400">
                {details.length}/{REPORT_MAX_DETAILS_LENGTH}
              </span>
            </div>
            <textarea
              id="report-details"
              rows={3}
              maxLength={REPORT_MAX_DETAILS_LENGTH}
              value={details}
              onChange={(e) => setDetails(e.target.value)}
              placeholder="Explain what happened (messages, time, or behavior)..."
              className="w-full p-3 rounded-2xl bg-[#0B0918] border border-white/10 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-rose-400/60"
            />
          </div>

          <div className="p-3 rounded-2xl bg-amber-500/10 border border-amber-400/25 flex items-start gap-2.5 text-[11px] text-amber-100 leading-relaxed">
            <Info className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
            <p>
              This report goes straight to the Admin Panel for review (warn, suspend, or ban).{' '}
              <span className="font-semibold text-white">@{target.username}</span> will also receive a notification showing{' '}
              <span className="font-semibold text-white">
                @{reporterUsername || 'your username'}
              </span>{' '}
              reported them.
            </p>
          </div>
        </div>

        <div className="px-5 py-3.5 border-t border-white/10 flex items-center gap-2.5 shrink-0 bg-[#110D22]">
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="flex-1 min-h-[42px] rounded-xl bg-white/10 hover:bg-white/15 text-xs font-semibold text-white transition-colors"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={submitting}
            data-testid="submit-report-btn"
            className="flex-1 min-h-[42px] rounded-xl bg-rose-600 hover:bg-rose-500 disabled:opacity-60 text-xs font-semibold text-white flex items-center justify-center gap-1.5 transition-colors"
          >
            <AlertTriangle className="w-3.5 h-3.5" />
            {submitting ? 'Sending...' : 'Submit Report'}
          </button>
        </div>
      </form>
    </div>
  );
}
