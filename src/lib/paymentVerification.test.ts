import test from 'node:test';
import assert from 'node:assert/strict';
import {
  doesGatewayPaymentMatchOrder,
  doesVerifiedBankCreditMatchTransaction,
  parseBankCreditAlert,
} from './paymentVerification';

test('parseBankCreditAlert extracts INR amount, 12-digit UTR, and payer UPI from Paytm/bank alerts', () => {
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
