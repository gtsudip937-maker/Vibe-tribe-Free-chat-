import { useEffect, useState } from 'react';
import { CheckCircle2, AlertCircle, Smartphone, Trash2, Send } from 'lucide-react';
import { apiFetch } from '../utils/api';

interface SmsSettingsStatus {
  configured: boolean;
  provider: string | null;
  savedInOwnerPanel: boolean;
  hasFast2Sms: boolean;
  fast2smsRoute?: 'otp' | 'q' | 'dlt';
  fast2smsSenderId?: string;
  fast2smsDltMessageId?: string;
  hasTwilio: boolean;
  hasMsg91: boolean;
  hasTwoFactor: boolean;
  hasWebhook: boolean;
  twilioAccountSid: string;
  twilioFromNumber: string;
  msg91TemplateId: string;
  webhookUrl: string;
}

interface OwnerSmsSettingsCardProps {
  onNotify: (msg: string) => void;
}

export function OwnerSmsSettingsCard({ onNotify }: OwnerSmsSettingsCardProps) {
  const [status, setStatus] = useState<SmsSettingsStatus | null>(null);
  const [fast2smsApiKey, setFast2smsApiKey] = useState('');
  const [fast2smsRoute, setFast2smsRoute] = useState<'otp' | 'q' | 'dlt'>('otp');
  const [fast2smsSenderId, setFast2smsSenderId] = useState('');
  const [fast2smsDltMessageId, setFast2smsDltMessageId] = useState('');
  const [twilioAccountSid, setTwilioAccountSid] = useState('');
  const [twilioAuthToken, setTwilioAuthToken] = useState('');
  const [twilioFromNumber, setTwilioFromNumber] = useState('');
  const [msg91AuthKey, setMsg91AuthKey] = useState('');
  const [msg91TemplateId, setMsg91TemplateId] = useState('');
  const [twofactorApiKey, setTwofactorApiKey] = useState('');
  const [webhookUrl, setWebhookUrl] = useState('');
  const [webhookSecret, setWebhookSecret] = useState('');
  const [testPhone, setTestPhone] = useState('');
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  async function loadSmsSettings() {
    try {
      const res = await apiFetch<{ smsSettings: SmsSettingsStatus }>('/api/owner/sms-settings');
      setStatus(res.smsSettings);
      setFast2smsRoute(res.smsSettings.fast2smsRoute || 'otp');
      setFast2smsSenderId(res.smsSettings.fast2smsSenderId || '');
      setFast2smsDltMessageId(res.smsSettings.fast2smsDltMessageId || '');
      setTwilioAccountSid(res.smsSettings.twilioAccountSid || '');
      setTwilioFromNumber(res.smsSettings.twilioFromNumber || '');
      setMsg91TemplateId(res.smsSettings.msg91TemplateId || '');
      setWebhookUrl(res.smsSettings.webhookUrl || '');
    } catch {
      // Ignore quietly
    }
  }

  useEffect(() => {
    void loadSmsSettings();
  }, []);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setFeedback(null);
    try {
      const res = await apiFetch<{ smsSettings: SmsSettingsStatus }>('/api/owner/sms-settings', {
        method: 'PUT',
        body: JSON.stringify({
          fast2smsApiKey: fast2smsApiKey.trim() || undefined,
          fast2smsRoute,
          fast2smsSenderId,
          fast2smsDltMessageId,
          twilioAccountSid,
          twilioAuthToken: twilioAuthToken.trim() || undefined,
          twilioFromNumber,
          msg91AuthKey: msg91AuthKey.trim() || undefined,
          msg91TemplateId,
          twofactorApiKey: twofactorApiKey.trim() || undefined,
          webhookUrl,
          webhookSecret: webhookSecret.trim() || undefined,
        }),
      });
      setStatus(res.smsSettings);
      setFast2smsApiKey('');
      setFast2smsRoute(res.smsSettings.fast2smsRoute || 'otp');
      setFast2smsSenderId(res.smsSettings.fast2smsSenderId || '');
      setFast2smsDltMessageId(res.smsSettings.fast2smsDltMessageId || '');
      setTwilioAuthToken('');
      setMsg91AuthKey('');
      setTwofactorApiKey('');
      setWebhookSecret('');
      const msg = res.smsSettings.configured
        ? `Saved! Active SMS OTP provider: ${res.smsSettings.provider?.toUpperCase()}.`
        : 'Saved, but no SMS provider is complete yet.';
      setFeedback({ ok: res.smsSettings.configured, text: msg });
      onNotify(msg);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to save SMS OTP settings.';
      setFeedback({ ok: false, text: msg });
    } finally {
      setSaving(false);
    }
  }

  async function handleClear() {
    setSaving(true);
    setFeedback(null);
    try {
      const res = await apiFetch<{ smsSettings: SmsSettingsStatus }>('/api/owner/sms-settings', {
        method: 'PUT',
        body: JSON.stringify({ clearCredentials: true }),
      });
      setStatus(res.smsSettings);
      setFast2smsRoute('otp');
      setFast2smsSenderId('');
      setFast2smsDltMessageId('');
      setTwilioAccountSid('');
      setTwilioFromNumber('');
      setMsg91TemplateId('');
      setWebhookUrl('');
      setFeedback({ ok: true, text: 'Cleared saved SMS OTP credentials.' });
      onNotify('Cleared saved SMS OTP settings.');
    } catch (err) {
      setFeedback({ ok: false, text: err instanceof Error ? err.message : 'Failed to clear SMS settings.' });
    } finally {
      setSaving(false);
    }
  }

  async function handleTestSms(e: React.FormEvent) {
    e.preventDefault();
    if (!testPhone.trim()) return;
    setTesting(true);
    setFeedback(null);
    try {
      const res = await apiFetch<{ sentTo: string; provider: string }>('/api/owner/sms-settings/test', {
        method: 'POST',
        body: JSON.stringify({ phoneNumber: testPhone.trim(), countryCode: '+91' }),
      });
      const msg = `Test SMS OTP sent via ${res.provider.toUpperCase()} to ${res.sentTo}!`;
      setFeedback({ ok: true, text: msg });
      onNotify(msg);
    } catch (err) {
      setFeedback({ ok: false, text: err instanceof Error ? err.message : 'SMS test failed.' });
    } finally {
      setTesting(false);
    }
  }

  return (
    <div className="mt-6 grid grid-cols-1 lg:grid-cols-2 gap-6">
      <form
        onSubmit={handleSave}
        className="rounded-3xl bg-[#131026] border border-white/10 p-6 space-y-4"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="font-display text-lg font-bold text-white flex items-start gap-2">
              <Smartphone className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
              <span>Phone SMS OTP Delivery (Login &amp; Forgot Password)</span>
            </h3>
            <p className="text-xs text-slate-400 mt-1">
              Add credentials for <strong>any one</strong> provider — <strong>Fast2SMS (India)</strong>, <strong>Twilio</strong>, <strong>MSG91</strong>, <strong>2Factor.in</strong>, or an <strong>HTTPS Webhook</strong>. Keys are encrypted on the server and never exposed to browsers.
            </p>
          </div>
          <span
            className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold shrink-0 ${
              status?.configured
                ? 'bg-emerald-500/20 text-emerald-300'
                : 'bg-amber-500/20 text-amber-200'
            }`}
          >
            {status?.configured ? `Active: ${status.provider?.toUpperCase()}` : 'Not Configured'}
          </span>
        </div>

        {feedback && (
          <div
            className={`p-3 rounded-2xl border text-xs flex items-start gap-2 ${
              feedback.ok
                ? 'bg-emerald-500/10 border-emerald-400/30 text-emerald-200'
                : 'bg-rose-500/10 border-rose-400/30 text-rose-200'
            }`}
          >
            {feedback.ok ? (
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            )}
            <span>{feedback.text}</span>
          </div>
        )}

        <div className="p-3.5 rounded-2xl bg-[#0B0918] border border-white/10 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <label htmlFor="sms-fast2sms" className="text-xs font-semibold text-white">
              Fast2SMS API Key (India Recommended)
            </label>
            {status?.hasFast2Sms && (
              <span className="text-[10px] text-emerald-300 font-semibold shrink-0">Saved</span>
            )}
          </div>
          <input
            id="sms-fast2sms"
            type="password"
            value={fast2smsApiKey}
            onChange={(e) => setFast2smsApiKey(e.target.value)}
            placeholder={status?.hasFast2Sms ? 'Leave blank to keep saved key' : 'Paste Fast2SMS Authorization Key'}
            className="w-full h-10 px-3 rounded-xl bg-[#131026] border border-white/10 text-xs text-white placeholder:text-slate-500"
          />
          <div>
            <label htmlFor="sms-fast2sms-route" className="block text-[11px] text-slate-400 mb-1">
              Fast2SMS Route
            </label>
            <select
              id="sms-fast2sms-route"
              value={fast2smsRoute}
              onChange={(e) => setFast2smsRoute(e.target.value as 'otp' | 'q' | 'dlt')}
              className="w-full h-10 px-3 rounded-xl bg-[#131026] border border-white/10 text-xs text-white"
            >
              <option value="otp">OTP Route (Requires Fast2SMS website verification)</option>
              <option value="q">Quick SMS Route (No verification — higher cost ~₹5/SMS)</option>
              <option value="dlt">DLT SMS Route (Requires Sender ID &amp; Message ID)</option>
            </select>
            {fast2smsRoute === 'otp' && (
              <p className="text-[11px] text-slate-400 mt-1">
                If Fast2SMS returns error 996, verify your website inside Fast2SMS Dashboard → OTP Message menu.
              </p>
            )}
            {fast2smsRoute === 'q' && (
              <p className="text-[11px] text-amber-300 mt-1">
                Quick SMS bypasses website/DLT verification for testing, but Fast2SMS charges higher per-SMS balance.
              </p>
            )}
          </div>
          {fast2smsRoute === 'dlt' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <input
                type="text"
                value={fast2smsSenderId}
                onChange={(e) => setFast2smsSenderId(e.target.value)}
                placeholder="DLT Sender ID (e.g. VTRB)"
                maxLength={11}
                className="h-10 px-3 rounded-xl bg-[#131026] border border-white/10 text-xs text-white placeholder:text-slate-500"
              />
              <input
                type="text"
                value={fast2smsDltMessageId}
                onChange={(e) => setFast2smsDltMessageId(e.target.value)}
                placeholder="DLT Message / Template ID"
                maxLength={64}
                className="h-10 px-3 rounded-xl bg-[#131026] border border-white/10 text-xs text-white placeholder:text-slate-500"
              />
            </div>
          )}
        </div>

        <div className="p-3.5 rounded-2xl bg-[#0B0918] border border-white/10 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-white">Twilio (Global + India)</span>
            {status?.hasTwilio && (
              <span className="text-[10px] text-emerald-300 font-semibold">Saved</span>
            )}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <input
              type="text"
              value={twilioAccountSid}
              onChange={(e) => setTwilioAccountSid(e.target.value)}
              placeholder="Account SID (AC...)"
              className="h-10 px-3 rounded-xl bg-[#131026] border border-white/10 text-xs text-white placeholder:text-slate-500"
            />
            <input
              type="text"
              value={twilioFromNumber}
              onChange={(e) => setTwilioFromNumber(e.target.value)}
              placeholder="From (+1...)"
              className="h-10 px-3 rounded-xl bg-[#131026] border border-white/10 text-xs text-white placeholder:text-slate-500"
            />
          </div>
          <input
            type="password"
            value={twilioAuthToken}
            onChange={(e) => setTwilioAuthToken(e.target.value)}
            placeholder={status?.hasTwilio ? 'Leave blank to keep saved Auth Token' : 'Twilio Auth Token'}
            className="w-full h-10 px-3 rounded-xl bg-[#131026] border border-white/10 text-xs text-white placeholder:text-slate-500"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="p-3.5 rounded-2xl bg-[#0B0918] border border-white/10 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-white">MSG91</span>
              {status?.hasMsg91 && (
                <span className="text-[10px] text-emerald-300 font-semibold">Saved</span>
              )}
            </div>
            <input
              type="password"
              value={msg91AuthKey}
              onChange={(e) => setMsg91AuthKey(e.target.value)}
              placeholder={status?.hasMsg91 ? 'Saved — leave blank' : 'MSG91 Auth Key'}
              className="w-full h-10 px-3 rounded-xl bg-[#131026] border border-white/10 text-xs text-white placeholder:text-slate-500"
            />
            <input
              type="text"
              value={msg91TemplateId}
              onChange={(e) => setMsg91TemplateId(e.target.value)}
              placeholder="Template ID"
              className="w-full h-10 px-3 rounded-xl bg-[#131026] border border-white/10 text-xs text-white placeholder:text-slate-500"
            />
          </div>

          <div className="p-3.5 rounded-2xl bg-[#0B0918] border border-white/10 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-white">2Factor.in</span>
              {status?.hasTwoFactor && (
                <span className="text-[10px] text-emerald-300 font-semibold">Saved</span>
              )}
            </div>
            <input
              type="password"
              value={twofactorApiKey}
              onChange={(e) => setTwofactorApiKey(e.target.value)}
              placeholder={status?.hasTwoFactor ? 'Saved — leave blank' : '2Factor API Key'}
              className="w-full h-10 px-3 rounded-xl bg-[#131026] border border-white/10 text-xs text-white placeholder:text-slate-500"
            />
          </div>
        </div>

        <div className="p-3.5 rounded-2xl bg-[#0B0918] border border-white/10 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-white">Custom HTTPS SMS Webhook (Optional)</span>
            {status?.hasWebhook && (
              <span className="text-[10px] text-emerald-300 font-semibold">Saved</span>
            )}
          </div>
          <input
            type="url"
            value={webhookUrl}
            onChange={(e) => setWebhookUrl(e.target.value)}
            placeholder="https://your-sms-gateway.example/send"
            className="w-full h-10 px-3 rounded-xl bg-[#131026] border border-white/10 text-xs text-white placeholder:text-slate-500"
          />
          <input
            type="password"
            value={webhookSecret}
            onChange={(e) => setWebhookSecret(e.target.value)}
            placeholder="Optional X-Webhook-Secret header value"
            className="w-full h-10 px-3 rounded-xl bg-[#131026] border border-white/10 text-xs text-white placeholder:text-slate-500"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="submit"
            disabled={saving}
            className="h-11 px-5 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-xs font-semibold text-white disabled:opacity-50"
          >
            {saving ? 'Saving...' : 'Save SMS OTP Settings'}
          </button>
          {status?.savedInOwnerPanel && (
            <button
              type="button"
              disabled={saving}
              onClick={handleClear}
              className="h-11 px-4 rounded-xl bg-white/10 hover:bg-rose-500/20 text-xs font-medium text-rose-200 flex items-center gap-1.5"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Clear Saved Keys
            </button>
          )}
        </div>
      </form>

      <form
        onSubmit={handleTestSms}
        className="rounded-3xl bg-[#131026] border border-white/10 p-6 space-y-4 self-start"
      >
        <div>
          <h3 className="font-display text-lg font-bold text-white flex items-start gap-2">
            <Send className="w-5 h-5 text-sky-400 shrink-0 mt-0.5" />
            <span>Test Live Phone SMS OTP</span>
          </h3>
          <p className="text-xs text-slate-400 mt-1">
            Send a real 6-digit test SMS to your mobile number to confirm Login &amp; Forgot Password OTP delivery works end-to-end.
          </p>
        </div>

        <div>
          <label htmlFor="test-sms-phone" className="block text-xs text-slate-300 mb-1">
            Recipient Mobile Number (+91 default or full +country code)
          </label>
          <input
            id="test-sms-phone"
            type="tel"
            required
            value={testPhone}
            onChange={(e) => setTestPhone(e.target.value)}
            placeholder="e.g. 9876543210 or +919876543210"
            className="w-full h-11 px-3.5 rounded-xl bg-[#0B0918] border border-white/10 text-sm text-white placeholder:text-slate-500"
          />
        </div>

        <button
          type="submit"
          disabled={testing || !status?.configured}
          className="h-11 px-6 rounded-xl bg-white/10 hover:bg-white/15 disabled:opacity-45 text-xs font-semibold text-white"
        >
          {testing ? 'Sending Test SMS...' : 'Send Test SMS OTP'}
        </button>
      </form>
    </div>
  );
}
