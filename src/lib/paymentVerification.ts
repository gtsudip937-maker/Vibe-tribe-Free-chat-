export interface ParsedBankCreditAlert {
  valid: boolean;
  amountInr: number | null;
  utr: string;
  utrCandidates?: string[];
  payerUpi: string;
}

export const TRUSTED_PAYMENT_EMAIL_DOMAINS = [
  'phonepe.com',
  'paytm.com',
  'paytmbank.com',
  'famapp.in',
  'fampay.in',
  'razorpay.com',
  'cashfree.com',
  'bharatpe.com',
  'google.com',
  'hdfcbank.net',
  'hdfcbank.com',
  'icicibank.com',
  'sbi.co.in',
  'onlinesbi.sbi',
  'axisbank.com',
  'kotak.com',
  'yesbank.in',
  'indusind.com',
  'idfcfirstbank.com',
  'federalbank.co.in',
  'pnbindia.in',
  'bankofbaroda.co.in',
  'canarabank.com',
  'unionbankofindia.co.in',
  'airtelbank.com',
  'jiopaymentsbank.com',
  'ippbonline.in',
  'shgb.co.in',
] as const;

export function normalizeUtrCode(raw: string): string {
  return (raw || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export function detectUpiProviderBrand(upiId: string): 'FamPay' | 'Paytm' | 'UPI' {
  const clean = (upiId || '').trim().toLowerCase();
  const handle = clean.split('@')[1] || '';
  if (handle === 'fam' || handle === 'fampay') return 'FamPay';
  if (handle === 'paytm' || handle.startsWith('pt')) return 'Paytm';
  return 'UPI';
}

export function buildUpiDeepLink(input: {
  upiId: string;
  payeeName?: string;
  amountInr?: number;
  note?: string;
}): string {
  const cleanUpi = (input.upiId || '').trim().toLowerCase();
  if (!/^[a-z0-9._-]{2,64}@[a-z0-9.-]{2,32}$/.test(cleanUpi)) {
    return '';
  }
  const params = new URLSearchParams();
  params.set('pa', cleanUpi);
  params.set('pn', (input.payeeName || 'VIBE TRIBE').trim().slice(0, 60) || 'VIBE TRIBE');
  params.set('cu', 'INR');
  if (typeof input.amountInr === 'number' && Number.isFinite(input.amountInr) && input.amountInr > 0) {
    params.set('am', input.amountInr.toFixed(2));
  }
  if (input.note && input.note.trim()) {
    params.set('tn', input.note.trim().slice(0, 60));
  }
  return `upi://pay?${params.toString()}`;
}

export interface UpiAppDeepLinks {
  any: string;
  gpay: string;
  phonepe: string;
  paytm: string;
  bhim: string;
}

export function buildUpiAppDeepLinks(input: {
  upiId: string;
  payeeName?: string;
  amountInr?: number;
  note?: string;
}): UpiAppDeepLinks | null {
  const generic = buildUpiDeepLink(input);
  if (!generic) return null;
  const query = generic.slice('upi://pay?'.length);
  return {
    any: `upi://pay?${query}`,
    gpay: `tez://upi/pay?${query}`,
    phonepe: `phonepe://pay?${query}`,
    paytm: `paytmmp://pay?${query}`,
    bhim: `bhim://upi/pay?${query}`,
  };
}

export function stripHtmlToText(html: string): string {
  if (!html) return '';
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|tr|li|h[1-6])>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&#8377;|&#x20b9;|&inr;/gi, '₹')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/[ \t\r]+/g, ' ')
    .replace(/\n\s*\n+/g, '\n')
    .trim();
}

function decodeQuotedPrintable(input: string): string {
  const unfolded = input.replace(/=\r?\n/g, '');
  const bytes: number[] = [];
  for (let i = 0; i < unfolded.length; i++) {
    if (unfolded[i] === '=' && /^[0-9a-fA-F]{2}$/.test(unfolded.slice(i + 1, i + 3))) {
      bytes.push(parseInt(unfolded.slice(i + 1, i + 3), 16));
      i += 2;
    } else {
      bytes.push(unfolded.charCodeAt(i) & 0xff);
    }
  }
  try {
    return new TextDecoder('utf-8', { fatal: false }).decode(new Uint8Array(bytes));
  } catch {
    return unfolded;
  }
}

function decodeMimePartBody(body: string, transferEncoding: string): string {
  const enc = (transferEncoding || '').trim().toLowerCase();
  if (enc === 'base64') {
    try {
      const cleaned = body.replace(/\s+/g, '');
      const binary = Buffer.from(cleaned, 'base64').toString('utf8');
      return binary;
    } catch {
      return body;
    }
  }
  if (enc === 'quoted-printable') {
    return decodeQuotedPrintable(body);
  }
  return body;
}

export function extractTextAndHeadersFromRfc822(rawEmail: string): {
  fromHeader: string;
  subject: string;
  authResultsHeader: string;
  textBody: string;
  htmlBody: string;
} {
  const normalized = (rawEmail || '').replace(/\r\n/g, '\n');
  const splitIdx = normalized.indexOf('\n\n');
  const rawHeaders = splitIdx >= 0 ? normalized.slice(0, splitIdx) : normalized;
  const rawBody = splitIdx >= 0 ? normalized.slice(splitIdx + 2) : '';

  // Unfold folded MIME headers
  const unfoldedHeaders = rawHeaders.replace(/\n[ \t]+/g, ' ');
  const getHeader = (name: string): string => {
    const re = new RegExp(`^${name}:\\s*(.+)$`, 'im');
    return unfoldedHeaders.match(re)?.[1]?.trim() || '';
  };

  const fromHeader = getHeader('From');
  const subject = getHeader('Subject');
  const authResultsHeader = getHeader('Authentication-Results');
  const topContentType = getHeader('Content-Type');
  const topEncoding = getHeader('Content-Transfer-Encoding');

  const textParts: string[] = [];
  const htmlParts: string[] = [];

  const processEntity = (headersStr: string, bodyStr: string) => {
    const unfolded = headersStr.replace(/\n[ \t]+/g, ' ');
    const ct = unfolded.match(/^Content-Type:\s*(.+)$/im)?.[1] || 'text/plain';
    const cte = unfolded.match(/^Content-Transfer-Encoding:\s*(.+)$/im)?.[1] || '';
    const boundaryMatch = ct.match(/boundary=(?:"([^"]+)"|([^\s;]+))/i);

    if (boundaryMatch) {
      const boundary = boundaryMatch[1] || boundaryMatch[2];
      const segments = bodyStr.split(`--${boundary}`);
      for (const seg of segments) {
        const trimmedSeg = seg.trim();
        if (!trimmedSeg || trimmedSeg === '--') continue;
        const innerSplit = seg.indexOf('\n\n');
        if (innerSplit < 0) continue;
        processEntity(seg.slice(0, innerSplit), seg.slice(innerSplit + 2));
      }
      return;
    }

    const decoded = decodeMimePartBody(bodyStr, cte);
    if (/text\/html/i.test(ct)) {
      htmlParts.push(decoded);
    } else if (/text\/plain/i.test(ct) || !ct.includes('/')) {
      textParts.push(decoded);
    }
  };

  if (/boundary=/i.test(topContentType)) {
    processEntity(rawHeaders, rawBody);
  } else {
    const decoded = decodeMimePartBody(rawBody, topEncoding);
    if (/text\/html/i.test(topContentType)) {
      htmlParts.push(decoded);
    } else {
      textParts.push(decoded);
    }
  }

  return {
    fromHeader,
    subject,
    authResultsHeader,
    textBody: textParts.join('\n').trim(),
    htmlBody: htmlParts.join('\n').trim(),
  };
}

export function isIncomingCreditNotification(rawText: string): boolean {
  const text = (rawText || '').toLowerCase();
  if (!text) return false;

  if (
    /\b(payment failed|transaction failed|declined|unsuccessful|could not be completed|cancelled|collect request|has requested)\b/i.test(
      text
    )
  ) {
    return false;
  }

  const hasCreditPhrase =
    /\b(credited|received|sent you|money received|payment received|credited to|deposited|added to your)\b/i.test(
      text
    );
  if (!hasCreditPhrase) {
    return false;
  }

  const hasDebitPhrase =
    /\b(debited|withdrawn|you paid|paid to|sent to|spent on|money sent|purchase of)\b/i.test(text);
  if (hasDebitPhrase && !/\b(credited|sent you|money received|payment received)\b/i.test(text)) {
    return false;
  }
  if (/\b(debited from|you paid|paid to|sent to)\b/i.test(text)) {
    return false;
  }

  return true;
}

export function parseBankCreditAlert(rawText: string): ParsedBankCreditAlert {
  const text = (rawText || '').trim();
  if (!text) {
    return { valid: false, amountInr: null, utr: '', utrCandidates: [], payerUpi: '' };
  }

  // Extract INR amount from Bank, PhonePe, Paytm, and FamPay SMS/email/notification formats
  const amountMatch =
    text.match(/(?:₹|rs\.?|inr)\s*([0-9]+(?:,[0-9]+)*(?:\.[0-9]{1,2})?)/i) ||
    text.match(
      /(?:credited|received|sent\s+you)\s*(?:with|by|for|of)?\s*(?:₹|rs\.?|inr)?\s*([0-9]+(?:,[0-9]+)*(?:\.[0-9]{1,2})?)/i
    );

  let amountInr: number | null = null;
  if (amountMatch?.[1]) {
    const num = Number(amountMatch[1].replace(/,/g, ''));
    if (Number.isFinite(num) && num > 0) {
      amountInr = Math.round(num);
    }
  }

  // Prefer 12-digit UTR / UPI Ref / RRN first, also capture PhonePe Txn ID (e.g. T2412...) as candidate
  const candidates: string[] = [];
  const pushCandidate = (raw?: string) => {
    const clean = normalizeUtrCode(raw || '');
    if (clean.length >= 8 && clean.length <= 28 && !candidates.includes(clean)) {
      candidates.push(clean);
    }
  };

  const utrLabelMatches = text.matchAll(
    /(?:utr(?:\s*no\.?)?|rrn|upi\s*ref(?:\s*no\.?)?|ref(?:\s*no\.?|\s*id)?|fampay\s*ref)[:\s#-]*([A-Za-z0-9]{8,28})/gi
  );
  for (const m of utrLabelMatches) {
    pushCandidate(m[1]);
  }

  const numeric12Matches = text.matchAll(/\b(\d{12})\b/g);
  for (const m of numeric12Matches) {
    pushCandidate(m[1]);
  }

  const txnLabelMatches = text.matchAll(/(?:txn\s*id|transaction\s*id)[:\s#-]*([A-Za-z0-9]{8,28})/gi);
  for (const m of txnLabelMatches) {
    pushCandidate(m[1]);
  }

  const utr = candidates[0] || '';
  const upiMatch = text.match(/\b([a-z0-9._-]{2,}@[a-z0-9.-]{2,})\b/i);
  const payerUpi = (upiMatch?.[1] || '').toLowerCase();

  return {
    valid: Boolean(amountInr && amountInr > 0 && utr.length >= 8),
    amountInr,
    utr,
    utrCandidates: candidates.slice(0, 3),
    payerUpi,
  };
}

export function extractEmailAddressFromHeader(fromHeader: string): string {
  const bracket = fromHeader.match(/<([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})>/);
  const plain = fromHeader.match(/\b([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})\b/);
  return (bracket?.[1] || plain?.[1] || '').trim().toLowerCase();
}

export function isTrustedPaymentEmailSender(input: {
  fromHeader: string;
  authResultsHeader?: string;
  ownerGmail?: string;
  customTrustedSenders?: string[];
}): { trusted: boolean; senderEmail: string; senderDomain: string; reason?: string } {
  const senderEmail = extractEmailAddressFromHeader(input.fromHeader || '');
  const senderDomain = senderEmail.split('@')[1] || '';
  if (!senderEmail || !senderDomain) {
    return { trusted: false, senderEmail, senderDomain, reason: 'Missing valid sender address' };
  }

  const auth = (input.authResultsHeader || '').toLowerCase();
  const hasDkimPass = /\bdkim=pass\b/.test(auth);
  const hasSpfPass = /\bspf=pass\b/.test(auth);
  const hasExplicitFail = /\b(dkim|spf)=fail\b/.test(auth);

  if (hasExplicitFail && !hasDkimPass) {
    return {
      trusted: false,
      senderEmail,
      senderDomain,
      reason: 'Email failed DKIM/SPF sender authentication',
    };
  }

  const cleanOwnerGmail = (input.ownerGmail || '').trim().toLowerCase();
  const customList = (input.customTrustedSenders || [])
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);

  const matchesCustom = customList.some((entry) =>
    entry.includes('@') ? senderEmail === entry : senderDomain === entry || senderDomain.endsWith(`.${entry}`)
  );
  const matchesBuiltInBank = TRUSTED_PAYMENT_EMAIL_DOMAINS.some(
    (d) => senderDomain === d || senderDomain.endsWith(`.${d}`)
  );
  const isVerifiedSelfAlert = cleanOwnerGmail && senderEmail === cleanOwnerGmail;

  if (!matchesBuiltInBank && !matchesCustom && !isVerifiedSelfAlert) {
    return {
      trusted: false,
      senderEmail,
      senderDomain,
      reason: `Sender domain ${senderDomain} is not in trusted Bank/PhonePe/UPI allowlist`,
    };
  }

  // When Authentication-Results header is present (real Gmail IMAP always sets it),
  // require passing DKIM/SPF so outsiders cannot spoof bank or owner addresses.
  if (auth && !hasDkimPass && !hasSpfPass) {
    return {
      trusted: false,
      senderEmail,
      senderDomain,
      reason: 'Unauthenticated email (missing DKIM/SPF pass)',
    };
  }
  if (isVerifiedSelfAlert && !matchesCustom && !hasDkimPass) {
    return {
      trusted: false,
      senderEmail,
      senderDomain,
      reason: 'Self-forwarded payment alert requires DKIM verification',
    };
  }

  return { trusted: true, senderEmail, senderDomain };
}

export function parsePaymentCreditEmail(input: {
  fromHeader: string;
  subject?: string;
  textBody?: string;
  htmlBody?: string;
  authResultsHeader?: string;
  ownerGmail?: string;
  customTrustedSenders?: string[];
}): {
  accepted: boolean;
  reason?: string;
  senderEmail: string;
  amountInr: number | null;
  utr: string;
  utrCandidates: string[];
  payerUpi: string;
} {
  const trust = isTrustedPaymentEmailSender({
    fromHeader: input.fromHeader,
    authResultsHeader: input.authResultsHeader,
    ownerGmail: input.ownerGmail,
    customTrustedSenders: input.customTrustedSenders,
  });

  if (!trust.trusted) {
    return {
      accepted: false,
      reason: trust.reason || 'Untrusted sender',
      senderEmail: trust.senderEmail,
      amountInr: null,
      utr: '',
      utrCandidates: [],
      payerUpi: '',
    };
  }

  const combinedText = [
    (input.subject || '').trim(),
    (input.textBody || '').trim(),
    stripHtmlToText(input.htmlBody || ''),
  ]
    .filter(Boolean)
    .join('\n');

  if (!isIncomingCreditNotification(combinedText)) {
    return {
      accepted: false,
      reason: 'Not a verified incoming credit alert (ignored debit/failed/other email)',
      senderEmail: trust.senderEmail,
      amountInr: null,
      utr: '',
      utrCandidates: [],
      payerUpi: '',
    };
  }

  const parsed = parseBankCreditAlert(combinedText);
  if (!parsed.valid || !parsed.amountInr || !parsed.utr) {
    return {
      accepted: false,
      reason: 'No valid INR amount and UTR/Transaction ID found in email',
      senderEmail: trust.senderEmail,
      amountInr: parsed.amountInr,
      utr: parsed.utr,
      utrCandidates: parsed.utrCandidates || [],
      payerUpi: parsed.payerUpi,
    };
  }

  return {
    accepted: true,
    senderEmail: trust.senderEmail,
    amountInr: parsed.amountInr,
    utr: parsed.utr,
    utrCandidates: parsed.utrCandidates || [parsed.utr],
    payerUpi: parsed.payerUpi,
  };
}

export function doesVerifiedBankCreditMatchTransaction(input: {
  creditAmountInr: number;
  creditUtr: string;
  expectedPriceInr: number;
  submittedUtr: string;
}): boolean {
  const creditUtr = normalizeUtrCode(input.creditUtr);
  const submittedUtr = normalizeUtrCode(input.submittedUtr);
  if (creditUtr.length < 8 || submittedUtr.length < 8) return false;
  if (creditUtr !== submittedUtr) return false;

  const cAmt = Math.round(Number(input.creditAmountInr));
  const eAmt = Math.round(Number(input.expectedPriceInr));
  if (!Number.isFinite(cAmt) || !Number.isFinite(eAmt) || cAmt <= 0 || eAmt <= 0) {
    return false;
  }
  return cAmt === eAmt;
}

export function doesGatewayPaymentMatchOrder(input: {
  gatewayStatus?: string;
  gatewayOrderId?: string;
  gatewayAmountPaise?: number;
  gatewayCurrency?: string;
  expectedOrderId: string;
  expectedAmountPaise: number;
}): boolean {
  const status = (input.gatewayStatus || '').toLowerCase();
  if (status !== 'captured' && status !== 'authorized') {
    return false;
  }
  if ((input.gatewayOrderId || '').trim() !== input.expectedOrderId.trim()) {
    return false;
  }
  if (
    typeof input.gatewayAmountPaise !== 'number' ||
    !Number.isFinite(input.gatewayAmountPaise) ||
    input.gatewayAmountPaise !== input.expectedAmountPaise
  ) {
    return false;
  }
  if (input.gatewayCurrency && input.gatewayCurrency.toUpperCase() !== 'INR') {
    return false;
  }
  return true;
}

export function generateAutoVerifyWebhookToken(): string {
  const alphabet = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
  let out = 'vtpay_';
  for (let i = 0; i < 32; i++) {
    out += alphabet[Math.floor(Math.random() * alphabet.length)];
  }
  return out;
}
