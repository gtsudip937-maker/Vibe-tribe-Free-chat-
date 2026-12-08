import { apiFetch } from './api';

declare global {
  interface Window {
    VibeTribeAndroid?: {
      showNotification?: (
        id: string,
        title: string,
        body: string,
        category: string,
        url: string
      ) => void;
    };
  }
}

export function playMessageAlertSound() {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    const osc1 = ctx.createOscillator();
    const gain1 = ctx.createGain();
    osc1.type = 'sine';
    osc1.frequency.setValueAtTime(587.33, now);
    osc1.frequency.setValueAtTime(880, now + 0.08);
    gain1.gain.setValueAtTime(0.001, now);
    gain1.gain.exponentialRampToValueAtTime(0.08, now + 0.02);
    gain1.gain.exponentialRampToValueAtTime(0.0001, now + 0.24);
    osc1.connect(gain1);
    gain1.connect(ctx.destination);
    osc1.start(now);
    osc1.stop(now + 0.25);
    window.setTimeout(() => ctx.close().catch(() => {}), 350);
  } catch {
    // Ignore audio context autoplay blocks
  }
}

export function playCallRingtoneBurst() {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    const playTone = (start: number, freq: number) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.001, start);
      gain.gain.exponentialRampToValueAtTime(0.11, start + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.26);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.28);
    };

    playTone(now, 659.25);
    playTone(now + 0.3, 783.99);
    window.setTimeout(() => ctx.close().catch(() => {}), 750);
  } catch {
    // Ignore audio context autoplay blocks
  }
}

export interface SystemNotificationOptions {
  tag?: string;
  category?: 'call' | 'message' | 'social';
  url?: string;
  requireInteraction?: boolean;
}

export function triggerBrowserNotification(
  title: string,
  body: string,
  onClick?: () => void,
  options?: SystemNotificationOptions
) {
  const category = options?.category || 'social';
  const tag = options?.tag ? `vt-${options.tag}` : `vt-${category}-${Date.now()}`;
  const targetUrl = options?.url || '/';
  const isCall = category === 'call' || Boolean(options?.requireInteraction);

  // 1. Native Android APK NotificationManager bridge (shows outside the app even on Android WebView)
  try {
    if (typeof window !== 'undefined' && window.VibeTribeAndroid?.showNotification) {
      window.VibeTribeAndroid.showNotification(tag, title, body, category, targetUrl);
      return;
    }
  } catch {
    // Fall back to ServiceWorker / Web Notification API
  }

  // 2. ServiceWorker showNotification (required on Android Chrome & installed PWAs) or Notification constructor
  try {
    if (typeof window === 'undefined' || !('Notification' in window)) return;
    if (Notification.permission !== 'granted') return;

    if ('serviceWorker' in navigator) {
      navigator.serviceWorker
        .getRegistration()
        .then((reg) => {
          if (reg && 'showNotification' in reg) {
            return reg.showNotification(title, {
              body,
              icon: '/app-icon.png',
              badge: '/pwa-192x192.png',
              tag,
              requireInteraction: isCall,
              data: { url: targetUrl, category },
            });
          }
          throw new Error('No SW registration');
        })
        .catch(() => {
          showDirectWindowNotification(title, body, tag, isCall, onClick);
        });
      return;
    }

    showDirectWindowNotification(title, body, tag, isCall, onClick);
  } catch {
    // Ignore Notification API restrictions
  }
}

function showDirectWindowNotification(
  title: string,
  body: string,
  tag: string,
  requireInteraction: boolean,
  onClick?: () => void
) {
  try {
    const notif = new Notification(title, {
      body,
      icon: '/app-icon.png',
      tag,
      requireInteraction,
    });
    if (onClick) {
      notif.onclick = () => {
        try {
          window.focus();
        } catch {
          // Ignore focus restriction
        }
        onClick();
        notif.close();
      };
    }
  } catch {
    // Mobile Chrome blocks `new Notification()` when SW isn't active yet
  }
}

export async function requestBrowserNotificationPermission(): Promise<
  'granted' | 'denied' | 'default' | 'unsupported'
> {
  if (typeof window === 'undefined') return 'unsupported';
  if (window.VibeTribeAndroid?.showNotification) return 'granted';
  if (!('Notification' in window)) return 'unsupported';
  try {
    const perm = await Notification.requestPermission();
    if (perm === 'granted') {
      void syncWebPushSubscription();
    }
    return perm;
  } catch {
    return Notification.permission || 'default';
  }
}

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const buffer = new ArrayBuffer(rawData.length);
  const outputArray = new Uint8Array(buffer);
  for (let i = 0; i < rawData.length; i += 1) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export async function syncWebPushSubscription(): Promise<boolean> {
  try {
    if (
      typeof window === 'undefined' ||
      !('Notification' in window) ||
      Notification.permission !== 'granted' ||
      !('serviceWorker' in navigator) ||
      !('PushManager' in window)
    ) {
      return false;
    }

    const reg =
      (await navigator.serviceWorker.getRegistration()) ||
      (await Promise.race([
        navigator.serviceWorker.ready,
        new Promise<undefined>((resolve) => window.setTimeout(() => resolve(undefined), 3000)),
      ]));
    if (!reg || !reg.pushManager) return false;

    const { publicKey } = await apiFetch<{ publicKey: string }>('/api/push/vapid-key');
    if (!publicKey) return false;

    let subscription = await reg.pushManager.getSubscription();
    if (!subscription) {
      subscription = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(publicKey),
      });
    }

    const serialized = subscription.toJSON();
    if (!serialized.endpoint || !serialized.keys?.p256dh || !serialized.keys?.auth) {
      return false;
    }

    await apiFetch('/api/push/subscribe', {
      method: 'POST',
      body: JSON.stringify({
        endpoint: serialized.endpoint,
        keys: serialized.keys,
      }),
    });
    return true;
  } catch {
    return false;
  }
}
