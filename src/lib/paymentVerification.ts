export interface ParsedBankCreditAlert {
  valid: boolean;
  amountInr: number | null;
  utr: string;
  payerUpi: string;
}

export function normalizeUtrCode(raw: string): string {
  return (raw || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export function parseBankCreditAlert(rawText: string): ParsedBankCreditAlert {
  const text = (rawText || '').trim();
  if (!text) {
    return { valid: false, amountInr: null, utr: '', payerUpi: '' };
  }

  // Extract INR amount from formats like "Rs.49", "Rs 49.00", "INR 129", "₹399.00", "received Rs.49"
  const amountMatch =
    text.match(/(?:₹|rs\.?|inr)\s*([0-9]+(?:,[0-9]+)*(?:\.[0-9]{1,2})?)/i) ||
    text.match(/(?:credited|received)\s*(?:with|by|for)?\s*(?:₹|rs\.?|inr)?\s*([0-9]+(?:,[0-9]+)*(?:\.[0-9]{1,2})?)/i);

  let amountInr: number | null = null;
  if (amountMatch?.[1]) {
    const num = Number(amountMatch[1].replace(/,/g, ''));
    if (Number.isFinite(num) && num > 0) {
      amountInr = Math.round(num);
    }
  }

  // Extract 10-24 char UTR / RRN / UPI Ref
  const labeledUtrMatch = text.match(
    /(?:utr|rrn|ref(?:\s*no\.?|\s*id)?|upi\s*ref(?:\s*no\.?)?|txn\s*id)[:\s#-]*([A-Za-z0-9]{8,28})/i
  );
  const numeric12Match = text.match(/\b(\d{12})\b/);
  const utr = normalizeUtrCode(labeledUtrMatch?.[1] || numeric12Match?.[1] || '');

  const upiMatch = text.match(/\b([a-z0-9._-]{2,}@[a-z0-9]{2,})\b/i);
  const payerUpi = (upiMatch?.[1] || '').toLowerCase();

  return {
    valid: Boolean(amountInr && amountInr > 0 && utr.length >= 8),
    amountInr,
    utr,
    payerUpi,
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
