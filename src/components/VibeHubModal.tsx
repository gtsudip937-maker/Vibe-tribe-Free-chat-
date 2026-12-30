import React, { useEffect, useState } from 'react';
import {
  Clock,
  Lock,
  Moon,
  ShieldCheck,
  Sparkles,
  Trash2,
  Unlock,
  X,
} from 'lucide-react';
import { apiFetch } from '../utils/api';
import {
  CAPSULE_THEMES,
  MOOD_AURAS,
  QUIET_MODE_LIMIT_OPTIONS,
  SAFE_CHECKIN_STATUSES,
  formatCountdown,
  type CapsuleThemeId,
  type MoodAuraId,
  type SafeCheckinStatusId,
} from '../lib/vibeUniqueFeatures';

interface VibeHubModalProps {
  open: boolean;
  onClose: () => void;
  onNotify: (msg: string) => void;
  onAuraChanged?: (aura: { emoji: string; label: string; tagline: string; ringGradient: string } | null) => void;
}

type VibeTab = 'aura' | 'capsules' | 'safe' | 'quiet';

interface AuraEntry {
  userId: string;
  auraId: MoodAuraId;
  label: string;
  emoji: string;
  tagline: string;
  ringGradient: string;
  user?: { id: string; username: string; displayName: string; avatarUrl: string };
}

interface TimeCapsuleItem {
  id: string;
  theme: CapsuleThemeId;
  title: string;
  message: string | null;
  unlockAt: number;
  unlocked: boolean;
  openedAt: number;
  isSender: boolean;
  isRecipient: boolean;
  sender: { username: string; displayName: string };
  recipient: { username: string; displayName: string };
}

interface SafeCheckinItem {
  id: string;
  status: SafeCheckinStatusId;
  note: string;
  expiresAt: number;
  resolvedAt: number;
  createdAt: number;
  isMine: boolean;
  user: { username: string; displayName: string };
}

export function VibeHubModal({ open, onClose, onNotify, onAuraChanged }: VibeHubModalProps) {
  const [tab, setTab] = useState<VibeTab>('aura');

  // Mood Aura
  const [selectedAura, setSelectedAura] = useState<MoodAuraId>('chill');
  const [auraNote, setAuraNote] = useState('');
  const [tribeAuras, setTribeAuras] = useState<AuraEntry[]>([]);
  const [savingAura, setSavingAura] = useState(false);

  // Time Capsules
  const [capsules, setCapsules] = useState<TimeCapsuleItem[]>([]);
  const [capTitle, setCapTitle] = useState('');
  const [capMessage, setCapMessage] = useState('');
  const [capRecipient, setCapRecipient] = useState('');
  const [capTheme, setCapTheme] = useState<CapsuleThemeId>('surprise');
  const [capUnlockLocal, setCapUnlockLocal] = useState(() => {
    const dt = new Date(Date.now() + 24 * 60 * 60 * 1000);
    return new Date(dt.getTime() - dt.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
  });
  const [revealedCapsule, setRevealedCapsule] = useState<{ title: string; message: string } | null>(null);
  const [savingCapsule, setSavingCapsule] = useState(false);

  // Safe Circle
  const [checkins, setCheckins] = useState<SafeCheckinItem[]>([]);
  const [safeNote, setSafeNote] = useState('');
  const [safeTimerMin, setSafeTimerMin] = useState(0);
  const [sendingSafe, setSendingSafe] = useState(false);

  // Wellbeing / Quiet Mode
  const [quietEnabled, setQuietEnabled] = useState(false);
  const [quietStart, setQuietStart] = useState(22);
  const [quietEnd, setQuietEnd] = useState(7);
  const [dailyLimit, setDailyLimit] = useState(60);
  const [savingWellbeing, setSavingWellbeing] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (tab === 'aura') {
      apiFetch<{ auras: AuraEntry[] }>('/api/vibe/auras')
        .then((r) => setTribeAuras(r.auras || []))
        .catch(() => {});
    } else if (tab === 'capsules') {
      apiFetch<{ capsules: TimeCapsuleItem[] }>('/api/vibe/capsules')
        .then((r) => setCapsules(r.capsules || []))
        .catch(() => {});
    } else if (tab === 'safe') {
      apiFetch<{ checkins: SafeCheckinItem[] }>('/api/vibe/safe-circle')
        .then((r) => setCheckins(r.checkins || []))
        .catch(() => {});
    } else if (tab === 'quiet') {
      apiFetch<{
        wellbeing: { quietModeEnabled: boolean; quietStartHour: number; quietEndHour: number; dailyLimitMinutes: number };
      }>('/api/vibe/wellbeing')
        .then((r) => {
          setQuietEnabled(r.wellbeing.quietModeEnabled);
          setQuietStart(r.wellbeing.quietStartHour);
          setQuietEnd(r.wellbeing.quietEndHour);
          setDailyLimit(r.wellbeing.dailyLimitMinutes);
        })
        .catch(() => {});
    }
  }, [open, tab]);

  if (!open) return null;

  async function handleSaveAura() {
    setSavingAura(true);
    try {
      const r = await apiFetch<{ aura: { emoji: string; label: string; tagline: string; ringGradient: string } }>(
        '/api/vibe/aura',
        { method: 'PUT', body: JSON.stringify({ auraId: selectedAura, customNote: auraNote }) }
      );
      onAuraChanged?.(r.aura);
      onNotify(`${r.aura.emoji} Mood Aura updated to ${r.aura.label}`);
      const refreshed = await apiFetch<{ auras: AuraEntry[] }>('/api/vibe/auras');
      setTribeAuras(refreshed.auras || []);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to save aura');
    } finally {
      setSavingAura(false);
    }
  }

  async function handleClearAura() {
    await apiFetch('/api/vibe/aura', { method: 'DELETE' }).catch(() => {});
    onAuraChanged?.(null);
    onNotify('Mood Aura cleared.');
    const refreshed = await apiFetch<{ auras: AuraEntry[] }>('/api/vibe/auras').catch(() => ({ auras: [] }));
    setTribeAuras(refreshed.auras || []);
  }

  async function handleCreateCapsule(e: React.FormEvent) {
    e.preventDefault();
    const unlockAt = new Date(capUnlockLocal).getTime();
    setSavingCapsule(true);
    try {
      await apiFetch('/api/vibe/capsules', {
        method: 'POST',
        body: JSON.stringify({
          title: capTitle,
          message: capMessage,
          recipientUsername: capRecipient.trim() || undefined,
          theme: capTheme,
          unlockAt,
        }),
      });
      setCapTitle('');
      setCapMessage('');
      setCapRecipient('');
      onNotify('Time Capsule sealed! It stays locked until unlock time.');
      const r = await apiFetch<{ capsules: TimeCapsuleItem[] }>('/api/vibe/capsules');
      setCapsules(r.capsules || []);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to seal capsule');
    } finally {
      setSavingCapsule(false);
    }
  }

  async function handleOpenCapsule(id: string) {
    try {
      const r = await apiFetch<{ title: string; message: string }>(`/api/vibe/capsules/${id}/open`, {
        method: 'POST',
      });
      setRevealedCapsule({ title: r.title, message: r.message });
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'This capsule is still sealed.');
    }
  }

  async function handleDeleteCapsule(id: string) {
    await apiFetch(`/api/vibe/capsules/${id}`, { method: 'DELETE' }).catch(() => {});
    setCapsules((prev) => prev.filter((c) => c.id !== id));
    onNotify('Capsule removed.');
  }

  async function handleSendSafeCheckin(status: SafeCheckinStatusId) {
    setSendingSafe(true);
    try {
      const r = await apiFetch<{ notifiedCount: number }>('/api/vibe/safe-circle', {
        method: 'POST',
        body: JSON.stringify({ status, note: safeNote, timerMinutes: safeTimerMin }),
      });
      setSafeNote('');
      onNotify(`Shared with ${r.notifiedCount} Close Friend${r.notifiedCount === 1 ? '' : 's'}`);
      const list = await apiFetch<{ checkins: SafeCheckinItem[] }>('/api/vibe/safe-circle');
      setCheckins(list.checkins || []);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to send check-in');
    } finally {
      setSendingSafe(false);
    }
  }

  async function handleResolveCheckin(id: string) {
    await apiFetch(`/api/vibe/safe-circle/${id}/resolve`, { method: 'POST' }).catch(() => {});
    const list = await apiFetch<{ checkins: SafeCheckinItem[] }>('/api/vibe/safe-circle').catch(() => ({ checkins: [] }));
    setCheckins(list.checkins || []);
    onNotify('Marked as Reached Safely');
  }

  async function handleSaveWellbeing() {
    setSavingWellbeing(true);
    try {
      await apiFetch('/api/vibe/wellbeing', {
        method: 'PUT',
        body: JSON.stringify({
          quietModeEnabled: quietEnabled,
          quietStartHour: quietStart,
          quietEndHour: quietEnd,
          dailyLimitMinutes: dailyLimit,
        }),
      });
      onNotify(quietEnabled ? 'Quiet Mode saved & active.' : 'Wellbeing preferences saved.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to save preferences');
    } finally {
      setSavingWellbeing(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-[120] bg-black/75 backdrop-blur-md flex items-center justify-center p-3 sm:p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-label="Vibe Hub"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg max-h-[90vh] flex flex-col rounded-3xl bg-[#110D24] border border-white/15 shadow-2xl overflow-hidden"
      >
        <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="w-8 h-8 rounded-xl bg-gradient-to-br from-[#8B5CF6] to-[#EC4899] flex items-center justify-center">
              <Sparkles className="w-4 h-4 text-white" />
            </span>
            <div>
              <h2 className="text-base font-bold text-white leading-tight">Vibe Hub</h2>
              <p className="text-[11px] text-slate-400">Aura · Time Capsules · Safe-Circle · Quiet Mode</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Vibe Hub"
            className="w-9 h-9 rounded-xl bg-white/5 hover:bg-white/10 flex items-center justify-center text-slate-300"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="grid grid-cols-4 border-b border-white/10 bg-[#0B0819]">
          {([
            { id: 'aura', label: 'Aura', icon: Sparkles },
            { id: 'capsules', label: 'Capsules', icon: Clock },
            { id: 'safe', label: 'Safe', icon: ShieldCheck },
            { id: 'quiet', label: 'Quiet', icon: Moon },
          ] as const).map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              data-testid={`vibehub-tab-${id}`}
              onClick={() => setTab(id)}
              className={`py-3 text-xs font-semibold flex items-center justify-center gap-1.5 border-b-2 transition-colors ${
                tab === id
                  ? 'border-pink-500 text-white bg-white/5'
                  : 'border-transparent text-slate-400 hover:text-slate-200'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {label}
            </button>
          ))}
        </div>

        <div className="p-4 overflow-y-auto space-y-4 flex-1">
          {tab === 'aura' && (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {MOOD_AURAS.map((aura) => (
                  <button
                    key={aura.id}
                    type="button"
                    onClick={() => setSelectedAura(aura.id)}
                    className={`p-2.5 rounded-2xl border text-left transition-all ${
                      selectedAura === aura.id
                        ? aura.glowClass + ' ring-1 ring-white/30'
                        : 'border-white/10 bg-white/[0.03] text-slate-300 hover:bg-white/[0.06]'
                    }`}
                  >
                    <div className="text-lg">{aura.emoji}</div>
                    <div className="text-[11px] font-semibold truncate mt-1">{aura.label}</div>
                  </button>
                ))}
              </div>
              <input
                type="text"
                maxLength={60}
                value={auraNote}
                onChange={(e) => setAuraNote(e.target.value)}
                placeholder="Custom vibe line (e.g. Studying till 11 PM)..."
                className="w-full h-10 px-3.5 rounded-xl bg-[#090714] border border-white/10 text-xs text-white placeholder:text-slate-500"
              />
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={savingAura}
                  onClick={handleSaveAura}
                  className="flex-1 h-10 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-xs font-semibold text-white disabled:opacity-50"
                >
                  {savingAura ? 'Saving...' : 'Activate Mood Aura'}
                </button>
                <button
                  type="button"
                  onClick={handleClearAura}
                  className="h-10 px-3.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs text-slate-300"
                >
                  Clear
                </button>
              </div>
              {tribeAuras.length > 0 && (
                <div className="space-y-2 pt-2 border-t border-white/10">
                  <p className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider">Live Tribe Vibes</p>
                  {tribeAuras.map((item) => (
                    <div
                      key={item.userId}
                      className="flex items-center justify-between gap-3 p-2.5 rounded-xl bg-white/[0.03] border border-white/10"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-white truncate">
                          {item.emoji} {item.user?.displayName || 'Friend'}{' '}
                          <span className="text-slate-400 font-normal">@{item.user?.username}</span>
                        </p>
                        <p className="text-[11px] text-slate-300 truncate">{item.tagline}</p>
                      </div>
                      <span className="text-[10px] font-medium text-violet-300 shrink-0">{item.label}</span>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}

          {tab === 'capsules' && (
            <>
              <form onSubmit={handleCreateCapsule} className="space-y-2.5 p-3.5 rounded-2xl bg-white/[0.03] border border-white/10">
                <p className="text-xs font-semibold text-white">Seal a Secret Time Capsule</p>
                <div className="grid grid-cols-5 gap-1.5">
                  {CAPSULE_THEMES.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setCapTheme(t.id)}
                      className={`py-1.5 rounded-xl border text-[10px] font-medium flex flex-col items-center gap-0.5 ${
                        capTheme === t.id
                          ? 'bg-violet-500/25 border-violet-400 text-white'
                          : 'bg-[#090714] border-white/10 text-slate-400'
                      }`}
                    >
                      <span className="text-sm">{t.emoji}</span>
                      <span>{t.label}</span>
                    </button>
                  ))}
                </div>
                <input
                  type="text"
                  maxLength={80}
                  required
                  value={capTitle}
                  onChange={(e) => setCapTitle(e.target.value)}
                  placeholder="Title (e.g. Open on Your Birthday!)"
                  className="w-full h-9 px-3 rounded-xl bg-[#090714] border border-white/10 text-xs text-white placeholder:text-slate-500"
                />
                <textarea
                  rows={2}
                  maxLength={1200}
                  required
                  value={capMessage}
                  onChange={(e) => setCapMessage(e.target.value)}
                  placeholder="Write the secret message (stays locked until unlock date)..."
                  className="w-full p-3 rounded-xl bg-[#090714] border border-white/10 text-xs text-white placeholder:text-slate-500 resize-none"
                />
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={capRecipient}
                    onChange={(e) => setCapRecipient(e.target.value)}
                    placeholder="@username (blank = for yourself)"
                    className="h-9 px-3 rounded-xl bg-[#090714] border border-white/10 text-xs text-white placeholder:text-slate-500"
                  />
                  <input
                    type="datetime-local"
                    required
                    value={capUnlockLocal}
                    onChange={(e) => setCapUnlockLocal(e.target.value)}
                    className="h-9 px-3 rounded-xl bg-[#090714] border border-white/10 text-xs text-white"
                  />
                </div>
                <button
                  type="submit"
                  disabled={savingCapsule}
                  className="w-full h-9 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-xs font-semibold text-white disabled:opacity-50 flex items-center justify-center gap-1.5"
                >
                  <Lock className="w-3.5 h-3.5" />
                  {savingCapsule ? 'Sealing...' : 'Seal Time Capsule'}
                </button>
              </form>

              <div className="space-y-2">
                {capsules.length === 0 ? (
                  <p className="text-xs text-slate-400 text-center py-4">No capsules yet. Seal one for your future self or a friend!</p>
                ) : (
                  capsules.map((c) => {
                    const themeObj = CAPSULE_THEMES.find((t) => t.id === c.theme) || CAPSULE_THEMES[0];
                    return (
                      <div
                        key={c.id}
                        className="p-3 rounded-2xl bg-white/[0.03] border border-white/10 flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-white truncate">
                            {themeObj.emoji} {c.title}
                          </p>
                          <p className="text-[11px] text-slate-400 truncate">
                            {c.isSender ? `To @${c.recipient.username}` : `From @${c.sender.username}`} ·{' '}
                            {c.unlocked ? 'Ready to open!' : formatCountdown(c.unlockAt - Date.now())}
                          </p>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {c.unlocked || c.isSender ? (
                            <button
                              type="button"
                              onClick={() => handleOpenCapsule(c.id)}
                              className="h-8 px-2.5 rounded-lg bg-violet-500/20 border border-violet-400/40 text-[11px] font-semibold text-violet-200 flex items-center gap-1"
                            >
                              <Unlock className="w-3 h-3" /> Open
                            </button>
                          ) : (
                            <span className="h-8 px-2.5 rounded-lg bg-white/5 border border-white/10 text-[11px] text-slate-400 flex items-center gap-1">
                              <Lock className="w-3 h-3" /> Sealed
                            </span>
                          )}
                          <button
                            type="button"
                            onClick={() => handleDeleteCapsule(c.id)}
                            aria-label="Delete capsule"
                            className="h-8 w-8 rounded-lg hover:bg-rose-500/15 text-slate-400 hover:text-rose-300 flex items-center justify-center"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </>
          )}

          {tab === 'safe' && (
            <>
              <div className="p-3.5 rounded-2xl bg-emerald-500/[0.06] border border-emerald-400/20 space-y-3">
                <p className="text-xs font-semibold text-emerald-100">
                  Private Safety Ping · Only your Close Friends (green ring) see this
                </p>
                <input
                  type="text"
                  maxLength={140}
                  value={safeNote}
                  onChange={(e) => setSafeNote(e.target.value)}
                  placeholder="Optional note (e.g. Leaving metro, home in 20m)..."
                  className="w-full h-9 px-3 rounded-xl bg-[#090714] border border-white/10 text-xs text-white placeholder:text-slate-500"
                />
                <div className="flex items-center gap-2 text-[11px] text-slate-300">
                  <span>Auto check-in timer:</span>
                  {[0, 30, 60, 120].map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setSafeTimerMin(m)}
                      className={`px-2 py-1 rounded-lg border ${
                        safeTimerMin === m
                          ? 'bg-emerald-500/25 border-emerald-400 text-emerald-100'
                          : 'bg-[#090714] border-white/10 text-slate-400'
                      }`}
                    >
                      {m === 0 ? 'Off' : `${m}m`}
                    </button>
                  ))}
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {SAFE_CHECKIN_STATUSES.map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      disabled={sendingSafe}
                      onClick={() => handleSendSafeCheckin(s.id)}
                      className={`h-10 rounded-xl border text-[11px] font-semibold flex items-center justify-center gap-1 disabled:opacity-50 ${s.badge}`}
                    >
                      <span>{s.emoji}</span>
                      <span className="truncate">{s.label}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                {checkins.length === 0 ? (
                  <p className="text-xs text-slate-400 text-center py-4">No Close Friends check-ins yet.</p>
                ) : (
                  checkins.map((item) => {
                    const st = SAFE_CHECKIN_STATUSES.find((s) => s.id === item.status) || SAFE_CHECKIN_STATUSES[0];
                    return (
                      <div key={item.id} className="p-3 rounded-2xl bg-white/[0.03] border border-white/10 flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-white">
                            {st.emoji} {item.user.displayName}{' '}
                            <span className="text-slate-400 font-normal">@{item.user.username}</span>
                          </p>
                          <p className="text-[11px] text-slate-300 truncate">{item.note || st.label}</p>
                        </div>
                        {item.isMine && item.status !== 'reached_safely' && !item.resolvedAt && (
                          <button
                            type="button"
                            onClick={() => handleResolveCheckin(item.id)}
                            className="h-8 px-2.5 rounded-lg bg-emerald-500/20 border border-emerald-400/40 text-[11px] font-semibold text-emerald-200 shrink-0"
                          >
                            I'm Safe
                          </button>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </>
          )}

          {tab === 'quiet' && (
            <div className="space-y-4">
              <div className="p-4 rounded-2xl bg-white/[0.03] border border-white/10 flex items-center justify-between">
                <div>
                  <p className="text-sm font-semibold text-white">Quiet Mode</p>
                  <p className="text-[11px] text-slate-400">Mute notification stress during focus or sleep hours</p>
                </div>
                <button
                  type="button"
                  onClick={() => setQuietEnabled((v) => !v)}
                  className={`w-12 h-7 rounded-full transition-colors p-1 ${quietEnabled ? 'bg-violet-500' : 'bg-white/15'}`}
                >
                  <span
                    className={`block w-5 h-5 rounded-full bg-white transition-transform ${quietEnabled ? 'translate-x-5' : ''}`}
                  />
                </button>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <label className="space-y-1 text-xs text-slate-300">
                  <span>Start hour (0–23)</span>
                  <input
                    type="number"
                    min={0}
                    max={23}
                    value={quietStart}
                    onChange={(e) => setQuietStart(Number(e.target.value))}
                    className="w-full h-10 px-3 rounded-xl bg-[#090714] border border-white/10 text-white"
                  />
                </label>
                <label className="space-y-1 text-xs text-slate-300">
                  <span>End hour (0–23)</span>
                  <input
                    type="number"
                    min={0}
                    max={23}
                    value={quietEnd}
                    onChange={(e) => setQuietEnd(Number(e.target.value))}
                    className="w-full h-10 px-3 rounded-xl bg-[#090714] border border-white/10 text-white"
                  />
                </label>
              </div>
              <div className="space-y-2">
                <p className="text-xs font-semibold text-slate-300">Daily Reminder Limit</p>
                <div className="grid grid-cols-5 gap-1.5">
                  {QUIET_MODE_LIMIT_OPTIONS.map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setDailyLimit(m)}
                      className={`h-9 rounded-xl border text-xs font-semibold ${
                        dailyLimit === m
                          ? 'bg-violet-500/25 border-violet-400 text-white'
                          : 'bg-[#090714] border-white/10 text-slate-400'
                      }`}
                    >
                      {m === 0 ? 'Off' : `${m}m`}
                    </button>
                  ))}
                </div>
              </div>
              <button
                type="button"
                disabled={savingWellbeing}
                onClick={handleSaveWellbeing}
                className="w-full h-10 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-xs font-semibold text-white disabled:opacity-50"
              >
                {savingWellbeing ? 'Saving...' : 'Save Focus Preferences'}
              </button>
            </div>
          )}
        </div>

        {revealedCapsule && (
          <div className="fixed inset-0 z-[130] bg-black/80 backdrop-blur-md flex items-center justify-center p-4" onClick={() => setRevealedCapsule(null)}>
            <div onClick={(e) => e.stopPropagation()} className="w-full max-w-sm rounded-3xl bg-gradient-to-br from-[#1C1438] to-[#0E0A1D] border border-violet-400/40 p-6 space-y-3 text-center shadow-2xl">
              <div className="text-3xl">✨</div>
              <h3 className="text-base font-bold text-white">{revealedCapsule.title}</h3>
              <p className="text-sm text-slate-200 leading-relaxed whitespace-pre-wrap">{revealedCapsule.message}</p>
              <button
                type="button"
                onClick={() => setRevealedCapsule(null)}
                className="w-full h-10 mt-2 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-xs font-semibold text-white"
              >
                Close Capsule
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
