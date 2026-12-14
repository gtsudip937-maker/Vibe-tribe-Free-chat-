import { apiFetch } from './api';
import {
  buildSystemNotificationTag,
  resolveNotificationVibrationPattern,
  type PushNotificationChannel,
} from '../lib/pushNotifications';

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

let swRegistrationPromise: Promise<ServiceWorkerRegistration | null> | null = null;

export async function ensureNotificationServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) {
    return null;
  }

  try {
    const existing = await navigator.serviceWorker.getRegistration('/');
    if (existing) return existing;
  } catch {
    // Fall through to fresh registration
  }

  if (!swRegistrationPromise) {
    swRegistrationPromise = (async () => {
      const candidates = import.meta.env.PROD ? ['/sw.js', '/sw-push.js'] : ['/sw-push.js'];
      for (const swPath of candidates) {
        try {
          const reg = await navigator.serviceWorker.register(swPath, { scope: '/' });
          const ready = await Promise.race([
            navigator.serviceWorker.ready,
            new Promise<ServiceWorkerRegistration>((resolve) =>
              window.setTimeout(() => resolve(reg), 2500)
            ),
          ]);
          return ready || reg;
        } catch {
          // Try next candidate
        }
      }
      swRegistrationPromise = null;
      return null;
    })();
  }

  return swRegistrationPromise;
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
  callId?: string;
  messageId?: string;
  category?: PushNotificationChannel;
  url?: string;
  requireInteraction?: boolean;
}

export function triggerBrowserNotification(
  title: string,
  body: string,
  onClick?: () => void,
  options?: SystemNotificationOptions
) {
  const category: PushNotificationChannel = options?.category || 'social';
  const tag = buildSystemNotificationTag({
    tag: options?.tag,
    callId: options?.callId,
    messageId: options?.messageId,
    type: category,
  });
  const targetUrl = options?.url || '/';
  const isCall = category === 'call' || Boolean(options?.requireInteraction);
  const vibrate = resolveNotificationVibrationPattern(category);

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
      void ensureNotificationServiceWorker()
        .then(async (reg) => {
          if (reg && 'showNotification' in reg) {
            const baseOpts: NotificationOptions & {
              renotify?: boolean;
              vibrate?: number[];
              actions?: Array<{ action: string; title: string }>;
            } = {
              body,
              icon: '/app-icon.png',
              badge: '/pwa-192x192.png',
              tag,
              renotify: true,
              requireInteraction: isCall,
              vibrate,
              data: { url: targetUrl, category, callId: options?.callId || '' },
            };
            if (isCall) {
              baseOpts.actions = [
                { action: 'answer', title: 'Answer' },
                { action: 'open', title: 'Open Chat' },
              ];
            }
            try {
              await reg.showNotification(title, baseOpts);
              return;
            } catch {
              delete baseOpts.actions;
              await reg.showNotification(title, baseOpts);
              return;
            }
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
    void ensureNotificationServiceWorker();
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

    const reg = await ensureNotificationServiceWorker();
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

export async function sendTestSystemNotification(): Promise<{
  pushedDevices: number;
  localShown: boolean;
}> {
  let pushedDevices = 0;
  try {
    await syncWebPushSubscription();
    const res = await apiFetch<{ ok: boolean; sentToDevices: number }>('/api/push/test', {
      method: 'POST',
    });
    pushedDevices = Number(res.sentToDevices || 0);
  } catch {
    // Non-fatal if push service unavailable (e.g. unauthenticated or blocked push)
  }

  const canShowLocal =
    Boolean(window.VibeTribeAndroid?.showNotification) ||
    (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted');

  if (canShowLocal && pushedDevices === 0) {
    triggerBrowserNotification(
      'VIBE TRIBE Alerts Active',
      'Incoming calls, messages, likes, follows & comments will notify you outside the app.',
      undefined,
      {
        tag: `test-${Date.now()}`,
        category: 'social',
        url: '/',
      }
    );
  }

  return { pushedDevices, localShown: canShowLocal };
}
