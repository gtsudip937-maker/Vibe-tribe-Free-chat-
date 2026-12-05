import { useEffect, useState } from 'react';
import {
  X,
  MessageCircle,
  Instagram,
  Send,
  Mail,
  ExternalLink,
  Copy,
  Headphones,
} from 'lucide-react';
import type { SupportSettings } from '../types/vibe';
import { apiFetch } from '../utils/api';

interface SupportModalProps {
  open: boolean;
  onClose: () => void;
  onNotify: (msg: string) => void;
}

export function SupportModal({ open, onClose, onNotify }: SupportModalProps) {
  const [support, setSupport] = useState<SupportSettings | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open) return;
    setLoading(true);
    apiFetch<{ support: SupportSettings }>('/api/social/support')
      .then((res) => setSupport(res.support))
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [open]);

  if (!open) return null;

  const channels = [
    {
      id: 'whatsapp',
      label: 'WhatsApp Support',
      subtitle: support?.whatsappUrl
        ? 'Chat directly with our support team'
        : 'Not linked yet · Owner can add in Owner Admin > Support',
      href: support?.whatsappUrl || '',
      accent: 'from-emerald-500/20 to-teal-500/10 border-emerald-400/30 text-emerald-200',
      Icon: MessageCircle,
      iconColor: 'text-emerald-300',
    },
    {
      id: 'instagram',
      label: 'Instagram Support',
      subtitle: support?.instagramUrl
        ? 'DM us on our official Instagram page'
        : 'Not linked yet · Owner can add in Owner Admin > Support',
      href: support?.instagramUrl || '',
      accent: 'from-pink-500/20 to-violet-500/15 border-pink-400/30 text-pink-200',
      Icon: Instagram,
      iconColor: 'text-pink-300',
    },
    {
      id: 'telegram',
      label: 'Telegram Support',
      subtitle: support?.telegramUrl
        ? 'Instant help channel on Telegram'
        : 'Not linked yet · Owner can add in Owner Admin > Support',
      href: support?.telegramUrl || '',
      accent: 'from-sky-500/20 to-indigo-500/15 border-sky-400/30 text-sky-200',
      Icon: Send,
      iconColor: 'text-sky-300',
    },
  ];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="support-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4 overflow-y-auto"
    >
      <div className="w-full max-w-md rounded-3xl bg-[#141028] border border-white/15 shadow-2xl overflow-hidden text-white my-auto">
        <div className="flex items-center justify-between px-6 py-4 border-b border-white/10">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-tr from-[#8B5CF6] to-[#EC4899] flex items-center justify-center">
              <Headphones className="w-4 h-4 text-white" />
            </div>
            <div>
              <h2 id="support-modal-title" className="font-display text-base font-bold text-white">
                VIBE TRIBE Support
              </h2>
              <p className="text-[11px] text-violet-200/75">WhatsApp · Instagram · Telegram</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close support dialog"
            className="min-h-[40px] min-w-[40px] rounded-xl flex items-center justify-center text-slate-300 hover:text-white hover:bg-white/5"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-4">
          <p className="text-xs text-slate-300 leading-relaxed">
            {support?.supportNote ||
              'Need help with your account, stories, or payment verification? Reach out through any support channel below.'}
          </p>

          {loading ? (
            <p className="text-xs text-slate-400 py-4 text-center">Loading support channels...</p>
          ) : (
            <div className="space-y-2.5">
              {channels.map(({ id, label, subtitle, href, accent, Icon, iconColor }) =>
                href ? (
                  <a
                    key={id}
                    href={href}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={`flex items-center justify-between gap-3 p-3.5 rounded-2xl bg-gradient-to-r ${accent} border hover:opacity-95 transition-opacity`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <Icon className={`w-5 h-5 shrink-0 ${iconColor}`} />
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-white">{label}</p>
                        <p className="text-[11px] text-slate-300 truncate">{subtitle}</p>
                      </div>
                    </div>
                    <ExternalLink className="w-4 h-4 shrink-0 text-white/80" />
                  </a>
                ) : (
                  <div
                    key={id}
                    className="flex items-center justify-between gap-3 p-3.5 rounded-2xl bg-[#0B0918] border border-white/10 opacity-80"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <Icon className={`w-5 h-5 shrink-0 ${iconColor}`} />
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-white">{label}</p>
                        <p className="text-[11px] text-slate-400">{subtitle}</p>
                      </div>
                    </div>
                  </div>
                )
              )}

              {support?.supportEmail && (
                <div className="flex items-center justify-between gap-3 p-3.5 rounded-2xl bg-[#0B0918] border border-white/10">
                  <div className="flex items-center gap-3 min-w-0">
                    <Mail className="w-5 h-5 shrink-0 text-violet-300" />
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-white">Direct Email</p>
                      <p className="text-[11px] font-mono text-violet-300 truncate">
                        {support.supportEmail}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard?.writeText(support.supportEmail);
                        onNotify('Support email copied!');
                      }}
                      aria-label="Copy support email"
                      className="p-2 rounded-lg bg-white/10 hover:bg-white/15 text-slate-200"
                    >
                      <Copy className="w-3.5 h-3.5" />
                    </button>
                    <a
                      href={`mailto:${support.supportEmail}`}
                      className="px-3 py-1.5 rounded-lg bg-white/15 hover:bg-white/20 text-xs font-semibold text-white"
                    >
                      Email
                    </a>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
