import path from 'node:path';

export function normalizeE164(countryCode: string, localNumber: string): string | null {
  const cc = countryCode.replace(/[^\d+]/g, '');
  const cleanCc = cc.startsWith('+') ? cc : `+${cc}`;
  const digits = localNumber.replace(/\D/g, '').replace(/^0+/, '');
  if (cleanCc.length < 2 || cleanCc.length > 5) return null;
  if (digits.length < 6 || digits.length > 14) return null;
  return `${cleanCc}${digits}`;
}

export function normalizeEmail(email: string): string | null {
  const clean = email.trim().toLowerCase();
  if (clean.length < 5 || clean.length > 120) return null;
  const re = /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/i;
  return re.test(clean) ? clean : null;
}

export function maskPhoneNumber(phone: string | null | undefined): string {
  if (!phone) return 'Protected';
  if (phone.length <= 6) return '••••••';
  return `${phone.slice(0, 3)}••••${phone.slice(-3)}`;
}

export function validatePasswordStrength(password: string): { valid: boolean; reason?: string } {
  if (typeof password !== 'string' || password.length < 8) {
    return { valid: false, reason: 'Password must be at least 8 characters long.' };
  }
  if (!/[a-zA-Z]/.test(password) || !/\d/.test(password)) {
    return { valid: false, reason: 'Password must include both letters and numbers.' };
  }
  return { valid: true };
}

export function validateResetPassword(password: string): { valid: boolean; reason?: string } {
  if (typeof password !== 'string' || password.length < 6) {
    return { valid: false, reason: 'New password must be at least 6 characters long.' };
  }
  if (password.trim().length === 0) {
    return { valid: false, reason: 'Password cannot be only spaces.' };
  }
  return { valid: true };
}

export function sanitizeUtrReference(raw: string): string | null {
  const cleaned = raw.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
  if (cleaned.length < 6 || cleaned.length > 36) return null;
  return cleaned;
}

export function isValidUpiId(upiId: string): boolean {
  const clean = upiId.trim().toLowerCase();
  return /^[a-z0-9._-]{2,64}@[a-z0-9.-]{2,32}$/.test(clean);
}

export function validateManualPaytmSubmission(input: {
  amountInr: number;
  expectedPriceInr: number;
  utr: string;
  payerUpiId?: string;
  screenshotUrl?: string;
}): {
  valid: boolean;
  amountInr?: number;
  cleanUtr?: string;
  cleanPayerUpi?: string;
  cleanScreenshotUrl?: string;
  error?: string;
} {
  const amt = Number(input.amountInr);
  if (!Number.isFinite(amt) || amt <= 0) {
    return { valid: false, error: 'Enter a valid payment amount in ₹.' };
  }
  const roundedAmt = Math.round(amt);
  if (Math.abs(amt - roundedAmt) > 0.01 || roundedAmt !== Math.round(input.expectedPriceInr)) {
    return {
      valid: false,
      error: `Entered amount (₹${amt}) must match the selected plan price (₹${Math.round(input.expectedPriceInr)}).`,
    };
  }

  const cleanUtr = sanitizeUtrReference(input.utr || '');
  if (!cleanUtr || cleanUtr.length < 8) {
    return {
      valid: false,
      error: 'Enter a valid UTR / UPI Transaction Reference ID (at least 8 characters, usually 12 digits).',
    };
  }

  const rawPayerUpi = (input.payerUpiId || '').trim().toLowerCase();
  if (rawPayerUpi && !isValidUpiId(rawPayerUpi)) {
    return {
      valid: false,
      error: 'Enter a valid UPI ID (e.g. yourname@paytm) or leave it blank.',
    };
  }

  const cleanShot = (input.screenshotUrl || '').trim();
  if (cleanShot) {
    const lower = cleanShot.toLowerCase();
    if (
      lower.startsWith('javascript:') ||
      lower.startsWith('data:') ||
      (!cleanShot.startsWith('/api/media/file/') && !cleanShot.startsWith('/uploads/'))
    ) {
      return { valid: false, error: 'Upload payment screenshot through the app uploader.' };
    }
  }

  return {
    valid: true,
    amountInr: roundedAmt,
    cleanUtr,
    cleanPayerUpi: rawPayerUpi,
    cleanScreenshotUrl: cleanShot,
  };
}

export function isOtpExpired(expiresAtMs: number, nowMs: number): boolean {
  return nowMs >= expiresAtMs;
}

export function getResendRemainingSec(sentAtMs: number, nowMs: number, cooldownSec = 60): number {
  const elapsedSec = Math.floor((nowMs - sentAtMs) / 1000);
  return Math.max(0, cooldownSec - elapsedSec);
}

export function isPathInsideDir(targetPath: string, baseDir: string): boolean {
  const resolvedBase = path.resolve(baseDir);
  const resolvedTarget = path.resolve(targetPath);
  return resolvedTarget.startsWith(resolvedBase + path.sep);
}

export interface PrivacyProfileInput {
  id: string;
  profilePrivacy: 'public' | 'friends' | 'private';
  status: 'active' | 'suspended' | 'temp_blocked' | 'banned';
}

export function canViewUserProfile(
  viewerId: string | null,
  target: PrivacyProfileInput,
  isFriend: boolean,
  isBlocked: boolean,
  viewerIsOwner = false
): boolean {
  if (viewerIsOwner) return true;
  if (viewerId && viewerId === target.id) return true;
  if (isBlocked) return false;
  if (target.status === 'banned' || target.status === 'suspended') return false;
  if (target.profilePrivacy === 'public') return true;
  if (target.profilePrivacy === 'friends') return isFriend;
  return false;
}

export function canDownloadUserMedia(
  viewerId: string | null,
  ownerId: string,
  privacy: 'public' | 'friends' | 'private',
  allowSave: boolean,
  isFriend: boolean,
  isBlocked: boolean
): boolean {
  if (viewerId && viewerId === ownerId) return true;
  if (isBlocked) return false;
  if (!allowSave) return false;
  if (privacy === 'private') return false;
  if (privacy === 'friends') return isFriend;
  return true;
}

export function canInitiatePurchase(alreadyUnlocked: boolean): { allowed: boolean; reason?: string } {
  if (alreadyUnlocked) {
    return { allowed: false, reason: 'Already permanently unlocked on your account.' };
  }
  return { allowed: true };
}

export function normalizeSupportLink(
  raw: string,
  platform: 'whatsapp' | 'instagram' | 'telegram'
): { valid: boolean; url: string; error?: string } {
  const input = (raw || '').trim();
  if (!input) return { valid: true, url: '' };
  const lower = input.toLowerCase();
  if (lower.startsWith('javascript:') || lower.startsWith('data:') || lower.startsWith('vbscript:')) {
    return { valid: false, url: '', error: 'Unsafe link protocol rejected.' };
  }

  if (platform === 'whatsapp') {
    if (/^https?:\/\//i.test(input)) {
      return { valid: true, url: input.slice(0, 300) };
    }
    const digits = input.replace(/[^\d]/g, '');
    if (digits.length >= 8 && digits.length <= 15) {
      return { valid: true, url: `https://wa.me/${digits}` };
    }
    return {
      valid: false,
      url: '',
      error: 'Enter a valid WhatsApp link (https://wa.me/...) or phone number with country code.',
    };
  }

  if (platform === 'instagram') {
    if (/^https?:\/\//i.test(input)) {
      return { valid: true, url: input.slice(0, 300) };
    }
    const handle = input.replace(/^@+/, '').replace(/[^a-zA-Z0-9._]/g, '');
    if (handle.length >= 2) {
      return { valid: true, url: `https://instagram.com/${handle}` };
    }
    return { valid: false, url: '', error: 'Enter a valid Instagram URL or @username.' };
  }

  if (/^https?:\/\//i.test(input)) {
    return { valid: true, url: input.slice(0, 300) };
  }
  const tgHandle = input.replace(/^@+/, '').replace(/[^a-zA-Z0-9_]/g, '');
  if (tgHandle.length >= 3) {
    return { valid: true, url: `https://t.me/${tgHandle}` };
  }
  return { valid: false, url: '', error: 'Enter a valid Telegram link (https://t.me/...) or @username.' };
}
