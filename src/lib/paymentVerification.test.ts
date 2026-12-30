import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildUpiAppDeepLinks,
  buildUpiDeepLink,
  detectUpiProviderBrand,
  doesGatewayPaymentMatchOrder,
  doesVerifiedBankCreditMatchTransaction,
  extractTextAndHeadersFromRfc822,
  parseBankCreditAlert,
  parsePaymentCreditEmail,
} from './paymentVerification';

test('parseBankCreditAlert extracts INR amount, 12-digit UTR, and payer UPI from Paytm/FamPay/bank alerts', () => {
  const parsed = parseBankCreditAlert(
    'Rs.49.00 credited to Sarva Haryana Gramin Bank A/c XX3570 via UPI from friend@okicici. UPI Ref No: 432198765432.'
  );
  assert.equal(parsed.valid, true);
  assert.equal(parsed.amountInr, 49);
  assert.equal(parsed.utr, '432198765432');
  assert.equal(parsed.payerUpi, 'friend@okicici');

  const parsedRupee = parseBankCreditAlert('Received ₹129 from test@paytm UTR 987654321012');
  assert.equal(parsedRupee.valid, true);
  assert.equal(parsedRupee.amountInr, 129);
  assert.equal(parsedRupee.utr, '987654321012');

  const parsedFamPay = parseBankCreditAlert(
    'FamPay: Rahul sent you ₹49 via rahul@fam. Txn ID: 445566778899'
  );
  assert.equal(parsedFamPay.valid, true);
  assert.equal(parsedFamPay.amountInr, 49);
  assert.equal(parsedFamPay.utr, '445566778899');
  assert.equal(parsedFamPay.payerUpi, 'rahul@fam');
});

test('parsePaymentCreditEmail verifies authentic PhonePe/Bank credit emails and blocks spoofs/debits', () => {
  // 1) Authentic PhonePe HTML receipt with DKIM pass + both Txn ID and 12-digit UTR
  const phonePeEmail = parsePaymentCreditEmail({
    fromHeader: 'PhonePe <noreply@phonepe.com>',
    subject: 'Money Received ₹49.00 on PhonePe',
    htmlBody:
      '<div><p>Payment received from rahul@ybl</p><p>Amount: &#8377;49.00</p><p>Transaction ID: T2412160325001122</p><p>UTR: 412345678901</p></div>',
    authResultsHeader: 'mx.google.com; dkim=pass header.i=@phonepe.com; spf=pass',
    ownerGmail: 'gtsudip937@gmail.com',
  });
  assert.equal(phonePeEmail.accepted, true);
  assert.equal(phonePeEmail.amountInr, 49);
  assert.equal(phonePeEmail.utr, '412345678901');
  assert.ok(phonePeEmail.utrCandidates.includes('T2412160325001122'));
  assert.equal(phonePeEmail.payerUpi, 'rahul@ybl');

  // 2) Authentic Indian bank email alert with SPF pass
  const bankEmail = parsePaymentCreditEmail({
    fromHeader: 'HDFC Bank InstaAlerts <alerts@hdfcbank.net>',
    subject: 'Credit Alert: Rs.129.00 credited to your A/c',
    textBody:
      'Rs. 129.00 has been credited to account XX9012 via UPI Ref No 512345678901 from user@ibl.',
    authResultsHeader: 'mx.google.com; spf=pass smtp.mailfrom=alerts@hdfcbank.net',
  });
  assert.equal(bankEmail.accepted, true);
  assert.equal(bankEmail.amountInr, 129);
  assert.equal(bankEmail.utr, '512345678901');

  // 3) Blocks attacker Gmail pretending to be payment receipt
  const attackerEmail = parsePaymentCreditEmail({
    fromHeader: 'Fake Alert <attacker99@gmail.com>',
    subject: 'Money Received ₹49',
    textBody: '₹49 credited via UPI UTR 999988887777',
    authResultsHeader: 'mx.google.com; dkim=pass header.i=@gmail.com; spf=pass',
    ownerGmail: 'gtsudip937@gmail.com',
  });
  assert.equal(attackerEmail.accepted, false);

  // 4) Blocks spoofed bank domain with DKIM/SPF failure
  const spoofedBank = parsePaymentCreditEmail({
    fromHeader: 'alerts@hdfcbank.net',
    subject: 'Rs.49 credited',
    textBody: 'Rs.49 credited UTR 111122223333',
    authResultsHeader: 'mx.google.com; dkim=fail; spf=fail',
  });
  assert.equal(spoofedBank.accepted, false);

  // 5) Blocks outgoing DEBIT email from trusted bank
  const debitEmail = parsePaymentCreditEmail({
    fromHeader: 'alerts@hdfcbank.net',
    subject: 'Debit Alert: Rs.49.00 debited from A/c',
    textBody: 'Rs.49.00 debited from your A/c XX3570 via UPI Ref 777766665555.',
    authResultsHeader: 'mx.google.com; dkim=pass; spf=pass',
  });
  assert.equal(debitEmail.accepted, false);

  // 6) Multipart RFC822 MIME email extraction + base64 decode
  const htmlB64 = Buffer.from('<p>Money Received &#8377;49.00 via PhonePe UTR: 818181818181</p>', 'utf8').toString('base64');
  const rawMime = [
    'From: PhonePe <noreply@phonepe.com>',
    'Subject: Money Received',
    'Authentication-Results: mx.google.com; dkim=pass header.i=@phonepe.com',
    'Content-Type: multipart/alternative; boundary="b123"',
    '',
    '--b123',
    'Content-Type: text/html; charset="UTF-8"',
    'Content-Transfer-Encoding: base64',
    '',
    htmlB64,
    '--b123--',
  ].join('\r\n');
  const extracted = extractTextAndHeadersFromRfc822(rawMime);
  const parsedMime = parsePaymentCreditEmail(extracted);
  assert.equal(parsedMime.accepted, true);
  assert.equal(parsedMime.amountInr, 49);
  assert.equal(parsedMime.utr, '818181818181');
});

test('buildUpiDeepLink and detectUpiProviderBrand support FamPay and standard UPI IDs safely', () => {
  assert.equal(detectUpiProviderBrand('sudip@fam'), 'FamPay');
  assert.equal(detectUpiProviderBrand('sudip@fampay'), 'FamPay');
  assert.equal(detectUpiProviderBrand('sudip0007@ptyes'), 'Paytm');
  assert.equal(detectUpiProviderBrand('sudip@okicici'), 'UPI');

  const link = buildUpiDeepLink({
    upiId: 'sudip@fam',
    payeeName: 'Sudip Dutta',
    amountInr: 49,
    note: 'VIBE TRIBE Monthly',
  });
  assert.ok(link.startsWith('upi://pay?'));
  assert.ok(link.includes('pa=sudip%40fam'));
  assert.ok(link.includes('am=49.00'));
  assert.equal(buildUpiDeepLink({ upiId: 'javascript:alert(1)', amountInr: 49 }), '');

  const appLinks = buildUpiAppDeepLinks({
    upiId: 'sudip0007@ptyes',
    payeeName: 'Sudip Dutta',
    amountInr: 49,
    note: 'VIBE TRIBE Pro',
  });
  assert.ok(appLinks);
  assert.ok(appLinks.any.startsWith('upi://pay?'));
  assert.ok(appLinks.gpay.startsWith('tez://upi/pay?'));
  assert.ok(appLinks.phonepe.startsWith('phonepe://pay?'));
  assert.ok(appLinks.paytm.startsWith('paytmmp://pay?'));
  assert.ok(appLinks.bhim.startsWith('bhim://upi/pay?'));
  assert.ok(appLinks.phonepe.includes('am=49.00'));
  assert.equal(buildUpiAppDeepLinks({ upiId: 'not-a-upi', amountInr: 49 }), null);
});

test('doesVerifiedBankCreditMatchTransaction approves only exact UTR and exact plan amount', () => {
  assert.equal(
    doesVerifiedBankCreditMatchTransaction({
      creditAmountInr: 49,
      creditUtr: '432198765432',
      expectedPriceInr: 49,
      submittedUtr: '4321-9876-5432',
    }),
    true
  );

  assert.equal(
    doesVerifiedBankCreditMatchTransaction({
      creditAmountInr: 19,
      creditUtr: '432198765432',
      expectedPriceInr: 49,
      submittedUtr: '432198765432',
    }),
    false
  );

  assert.equal(
    doesVerifiedBankCreditMatchTransaction({
      creditAmountInr: 49,
      creditUtr: '432198765432',
      expectedPriceInr: 49,
      submittedUtr: '999999999999',
    }),
    false
  );
});

test('doesGatewayPaymentMatchOrder requires captured/authorized status, order_id, exact paise, and INR', () => {
  assert.equal(
    doesGatewayPaymentMatchOrder({
      gatewayStatus: 'captured',
      gatewayOrderId: 'order_123',
      gatewayAmountPaise: 4900,
      gatewayCurrency: 'INR',
      expectedOrderId: 'order_123',
      expectedAmountPaise: 4900,
    }),
    true
  );

  assert.equal(
    doesGatewayPaymentMatchOrder({
      gatewayStatus: 'failed',
      gatewayOrderId: 'order_123',
      gatewayAmountPaise: 4900,
      gatewayCurrency: 'INR',
      expectedOrderId: 'order_123',
      expectedAmountPaise: 4900,
    }),
    false
  );

  assert.equal(
    doesGatewayPaymentMatchOrder({
      gatewayStatus: 'captured',
      gatewayOrderId: 'order_123',
      gatewayAmountPaise: 1900,
      gatewayCurrency: 'INR',
      expectedOrderId: 'order_123',
      expectedAmountPaise: 4900,
    }),
    false
  );
});
