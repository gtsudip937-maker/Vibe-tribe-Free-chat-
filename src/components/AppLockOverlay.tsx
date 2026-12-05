import { useState } from 'react';
import { Lock, ShieldCheck, AlertCircle } from 'lucide-react';

const PIN_STORAGE_KEY = 'vibetribe_pin_hash_v1';

export async function hashPinValue(pin: string, salt = 'vt_pin_salt_2026'): Promise<string> {
  const data = new TextEncoder().encode(`${salt}:${pin}`);
  const digest = await window.crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function hasAppPinConfigured(): boolean {
  try {
    return Boolean(localStorage.getItem(PIN_STORAGE_KEY));
  } catch {
    return false;
  }
}

export async function setAppPin(pin: string): Promise<void> {
  const hash = await hashPinValue(pin);
  localStorage.setItem(PIN_STORAGE_KEY, hash);
}

export function clearAppPin(): void {
  localStorage.removeItem(PIN_STORAGE_KEY);
}

export async function verifyAppPin(pin: string): Promise<boolean> {
  try {
    const stored = localStorage.getItem(PIN_STORAGE_KEY);
    if (!stored) return true;
    const actual = await hashPinValue(pin);
    return actual === stored;
  } catch {
    return false;
  }
}

interface AppLockOverlayProps {
  locked: boolean;
  onUnlock: () => void;
}

export function AppLockOverlay({ locked, onUnlock }: AppLockOverlayProps) {
  const [pin, setPin] = useState('');
  const [error, setError] = useState<string | null>(null);

  if (!locked) return null;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const ok = await verifyAppPin(pin);
    if (!ok) {
      setError('Incorrect 4-digit security PIN.');
      setPin('');
      return;
    }
    setPin('');
    onUnlock();
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="VIBE TRIBE App Security Lock"
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#090616]/95 backdrop-blur-xl p-4"
    >
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-sm rounded-3xl bg-[#141028] border border-violet-400/30 p-6 text-white space-y-4 shadow-2xl"
      >
        <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-[#8B5CF6] to-[#EC4899] flex items-center justify-center mx-auto">
          <Lock className="w-6 h-6 text-white" />
        </div>
        <div className="text-center">
          <h2 className="font-display text-xl font-bold">VIBE TRIBE Locked</h2>
          <p className="text-xs text-slate-300 mt-1">
            Enter your 4-digit App Security PIN to unlock your chats, snaps, and account.
          </p>
        </div>

        {error && (
          <div className="p-2.5 rounded-xl bg-rose-500/15 border border-rose-400/30 text-xs text-rose-200 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <input
          type="password"
          inputMode="numeric"
          maxLength={4}
          required
          autoFocus
          value={pin}
          onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))}
          placeholder="••••"
          className="w-full h-12 rounded-xl bg-[#0B0918] border border-white/15 text-center font-mono text-2xl tracking-[0.5em] text-white"
        />

        <button
          type="submit"
          className="w-full h-11 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-sm font-semibold text-white flex items-center justify-center gap-2"
        >
          <ShieldCheck className="w-4 h-4" />
          Unlock VIBE TRIBE
        </button>
      </form>
    </div>
  );
}
