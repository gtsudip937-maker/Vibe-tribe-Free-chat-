import { db } from './db.ts';
import { decryptSecret } from './authUtils.ts';
import {
  extractTextAndHeadersFromRfc822,
  normalizeUtrCode,
  parsePaymentCreditEmail,
} from '../src/lib/paymentVerification.ts';

export interface GmailPaymentCreditCandidate {
  utr: string;
  utrCandidates: string[];
  amountInr: number;
  payerUpi: string;
  senderEmail: string;
  subject: string;
}

export interface GmailScannerStatus {
  configured: boolean;
  enabled: boolean;
  gmailUser: string;
  trustedSenders: string;
  lastScanAt: number;
  lastScanStatus: 'idle' | 'ok' | 'not_configured' | 'disabled' | 'error';
  lastScanMessage: string;
  lastScannedCount: number;
  lastMatchedCount: number;
  scanning: boolean;
}

export interface GmailScanResult {
  ok: boolean;
  skipped?: boolean;
  reason?: string;
  scannedCount: number;
  acceptedCreditsCount: number;
  matchedOrdersCount: number;
}

const scannerState: Omit<GmailScannerStatus, 'configured' | 'enabled' | 'gmailUser' | 'trustedSenders'> = {
  lastScanAt: 0,
  lastScanStatus: 'idle',
  lastScanMessage: 'Ready to scan Owner Gmail Inbox for verified Bank / PhonePe / Paytm credit alerts.',
  lastScannedCount: 0,
  lastMatchedCount: 0,
  scanning: false,
};

let activeScanPromise: Promise<GmailScanResult> | null = null;
const processedUidCache = new Set<string>();

export function getOwnerGmailImapConfig(): {
  configured: boolean;
  enabled: boolean;
  gmailUser: string;
  gmailAppPassword: string;
  trustedSendersRaw: string;
  trustedSendersList: string[];
} {
  const emailRow = db
    .prepare("SELECT gmail_user, gmail_app_password_enc FROM email_settings WHERE id = 'default'")
    .get() as { gmail_user?: string; gmail_app_password_enc?: string } | undefined;

  const payRow = db
    .prepare(
      "SELECT auto_verify_enabled, gmail_payment_verify_enabled, trusted_payment_senders FROM payment_settings WHERE id = 'default'"
    )
    .get() as
    | {
        auto_verify_enabled?: number;
        gmail_payment_verify_enabled?: number;
        trusted_payment_senders?: string;
      }
    | undefined;

  const gmailUser = (
    (emailRow?.gmail_user || '').trim() ||
    (process.env.GMAIL_USER || '').trim()
  ).toLowerCase();

  const dbPass = emailRow?.gmail_app_password_enc
    ? decryptSecret(emailRow.gmail_app_password_enc).replace(/\s+/g, '')
    : '';
  const envPass = (process.env.GMAIL_APP_PASSWORD || '').replace(/\s+/g, '');
  const gmailAppPassword = dbPass || envPass;

  const enabled =
    (payRow?.auto_verify_enabled ?? 1) !== 0 &&
    (payRow?.gmail_payment_verify_enabled ?? 1) !== 0;

  const trustedSendersRaw = (payRow?.trusted_payment_senders || '').trim();
  const trustedSendersList = trustedSendersRaw
    .split(/[\n,;]+/)
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);

  return {
    configured: Boolean(gmailUser && gmailAppPassword),
    enabled,
    gmailUser,
    gmailAppPassword,
    trustedSendersRaw,
    trustedSendersList,
  };
}

export function getGmailScannerStatus(): GmailScannerStatus {
  const cfg = getOwnerGmailImapConfig();
  return {
    configured: cfg.configured,
    enabled: cfg.enabled,
    gmailUser: cfg.gmailUser,
    trustedSenders: cfg.trustedSendersRaw,
    lastScanAt: scannerState.lastScanAt,
    lastScanStatus: !cfg.configured
      ? 'not_configured'
      : !cfg.enabled
        ? 'disabled'
        : scannerState.lastScanStatus,
    lastScanMessage: !cfg.configured
      ? 'Save your Gmail & 16-char Google App Password in Owner Email Settings to enable automatic inbox scanning.'
      : !cfg.enabled
        ? 'Gmail Inbox Auto-Verify is currently paused.'
        : scannerState.lastScanMessage,
    lastScannedCount: scannerState.lastScannedCount,
    lastMatchedCount: scannerState.lastMatchedCount,
    scanning: scannerState.scanning,
  };
}

export function pickCanonicalUtrForCredit(
  utrCandidates: string[],
  pendingPendingUtrs: Set<string>
): string {
  for (const cand of utrCandidates) {
    const clean = normalizeUtrCode(cand);
    if (clean && pendingPendingUtrs.has(clean)) {
      return clean;
    }
  }
  return normalizeUtrCode(utrCandidates[0] || '');
}

export async function runGmailPaymentInboxScan(input: {
  force?: boolean;
  reason?: string;
  onCreditFound: (credit: GmailPaymentCreditCandidate) => Promise<{ autoApproved: boolean }>;
}): Promise<GmailScanResult> {
  if (activeScanPromise) {
    return activeScanPromise;
  }

  const cfg = getOwnerGmailImapConfig();
  if (!cfg.configured) {
    scannerState.lastScanStatus = 'not_configured';
    return {
      ok: false,
      skipped: true,
      reason: 'Owner Gmail & App Password not configured yet.',
      scannedCount: 0,
      acceptedCreditsCount: 0,
      matchedOrdersCount: 0,
    };
  }

  if (!cfg.enabled && !input.force) {
    scannerState.lastScanStatus = 'disabled';
    return {
      ok: false,
      skipped: true,
      reason: 'Gmail payment scanner is disabled.',
      scannedCount: 0,
      acceptedCreditsCount: 0,
      matchedOrdersCount: 0,
    };
  }

  const minCooldownMs = 10_000;
  if (!input.force && Date.now() - scannerState.lastScanAt < minCooldownMs) {
    return {
      ok: true,
      skipped: true,
      reason: 'Recently scanned',
      scannedCount: scannerState.lastScannedCount,
      acceptedCreditsCount: 0,
      matchedOrdersCount: 0,
    };
  }

  activeScanPromise = (async (): Promise<GmailScanResult> => {
    scannerState.scanning = true;
    const { ImapFlow } = await import('imapflow');
    const client = new ImapFlow({
      host: 'imap.gmail.com',
      port: 993,
      secure: true,
      auth: {
        user: cfg.gmailUser,
        pass: cfg.gmailAppPassword,
      },
      logger: false,
      connectionTimeout: 10_000,
      greetingTimeout: 8_000,
      socketTimeout: 15_000,
    });

    let scannedCount = 0;
    let acceptedCreditsCount = 0;
    let matchedOrdersCount = 0;

    try {
      await client.connect();
      const lock = await client.getMailboxLock('INBOX');
      try {
        const sinceDate = new Date(Date.now() - 48 * 60 * 60 * 1000);
        const searchResult = await client.search({ since: sinceDate }, { uid: true });
        const allUids = Array.isArray(searchResult) ? searchResult : [];
        const recentUids = allUids.slice(-35);

        if (recentUids.length > 0) {
          const pendingRows = db
            .prepare(
              "SELECT utr_reference FROM transactions WHERE status IN ('pending', 'pending_approval') AND utr_reference != ''"
            )
            .all() as Array<{ utr_reference: string }>;
          const pendingUtrs = new Set(pendingRows.map((r) => normalizeUtrCode(r.utr_reference)).filter(Boolean));

          // Always re-scan unseen UIDs or re-check recent UIDs if there are still pending orders
          const targetUids =
            pendingUtrs.size > 0 || input.force
              ? recentUids
              : recentUids.filter((u) => !processedUidCache.has(`${cfg.gmailUser}:${u}`));

          if (targetUids.length > 0) {
            for await (const msg of client.fetch(targetUids, { uid: true, source: true }, { uid: true })) {
              scannedCount += 1;
              if (processedUidCache.size > 500) {
                processedUidCache.clear();
              }
              processedUidCache.add(`${cfg.gmailUser}:${msg.uid}`);

              const rawStr = msg.source ? msg.source.toString('utf8') : '';
              if (!rawStr) continue;

              const extracted = extractTextAndHeadersFromRfc822(rawStr);
              const parsed = parsePaymentCreditEmail({
                fromHeader: extracted.fromHeader,
                subject: extracted.subject,
                textBody: extracted.textBody,
                htmlBody: extracted.htmlBody,
                authResultsHeader: extracted.authResultsHeader,
                ownerGmail: cfg.gmailUser,
                customTrustedSenders: cfg.trustedSendersList,
              });

              if (!parsed.accepted || !parsed.amountInr || !parsed.utr) {
                continue;
              }

              const canonicalUtr = pickCanonicalUtrForCredit(parsed.utrCandidates, pendingUtrs);
              if (!canonicalUtr) continue;

              // Guard against recording the same multi-ID PhonePe email under two different UTRs
              const alreadyRecorded = parsed.utrCandidates.some((cand) =>
                Boolean(
                  db
                    .prepare('SELECT id FROM verified_bank_credits WHERE utr_reference = ? LIMIT 1')
                    .get(normalizeUtrCode(cand))
                )
              );

              if (!alreadyRecorded) {
                acceptedCreditsCount += 1;
              }

              const outcome = await input.onCreditFound({
                utr: canonicalUtr,
                utrCandidates: parsed.utrCandidates,
                amountInr: parsed.amountInr,
                payerUpi: parsed.payerUpi,
                senderEmail: parsed.senderEmail,
                subject: extracted.subject,
              });

              if (outcome.autoApproved) {
                matchedOrdersCount += 1;
              }
            }
          }
        }
      } finally {
        lock.release();
      }

      scannerState.lastScanAt = Date.now();
      scannerState.lastScanStatus = 'ok';
      scannerState.lastScannedCount = scannedCount;
      scannerState.lastMatchedCount = matchedOrdersCount;
      scannerState.lastScanMessage =
        matchedOrdersCount > 0
          ? `Verified & auto-activated ${matchedOrdersCount} payment(s) from ${cfg.gmailUser}.`
          : acceptedCreditsCount > 0
            ? `Logged ${acceptedCreditsCount} new credit alert(s) from ${cfg.gmailUser}.`
            : `Scanned ${scannedCount} recent inbox email(s) cleanly — awaiting new credit alerts.`;

      return {
        ok: true,
        scannedCount,
        acceptedCreditsCount,
        matchedOrdersCount,
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to connect to Gmail IMAP.';
      scannerState.lastScanAt = Date.now();
      scannerState.lastScanStatus = 'error';
      scannerState.lastScanMessage = `Gmail IMAP check failed: ${msg}`;
      return {
        ok: false,
        reason: msg,
        scannedCount,
        acceptedCreditsCount,
        matchedOrdersCount,
      };
    } finally {
      scannerState.scanning = false;
      activeScanPromise = null;
      await client.logout().catch(() => {});
    }
  })();

  return activeScanPromise;
}
