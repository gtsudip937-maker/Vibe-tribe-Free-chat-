import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildFast2SmsPayload,
  buildSmsOtpMessage,
  extractIndianLocalDigits,
  formatFast2SmsError,
  maskPhoneNumber,
  normalizeFast2SmsRoute,
  normalizePhoneE164,
  resolveActiveSmsProvider,
  validateSmsWebhookUrl,
} from './smsOtp.ts';

test('smsOtp helpers', async (t) => {
  await t.test('normalizes Indian and international phone numbers to E.164', () => {
    assert.equal(normalizePhoneE164('+91', '9876543210'), '+919876543210');
    assert.equal(normalizePhoneE164('+91', '09876543210'), '+919876543210');
    assert.equal(normalizePhoneE164('+91', '919876543210'), '+919876543210');
    assert.equal(normalizePhoneE164('+91', '+91 98765 43210'), '+919876543210');
    assert.equal(normalizePhoneE164('+1', '4155551234'), '+14155551234');
    assert.equal(normalizePhoneE164('+91', '12345'), null);
    assert.equal(normalizePhoneE164('+91', ''), null);
  });

  await t.test('masks phone numbers safely', () => {
    assert.equal(maskPhoneNumber('+919876543210'), '+91 ••••••3210');
    assert.equal(maskPhoneNumber('+14155551234'), '+1 ••••••1234');
  });

  await t.test('builds clear OTP messages per purpose', () => {
    assert.match(buildSmsOtpMessage('123456', 'login'), /login OTP is 123456/i);
    assert.match(buildSmsOtpMessage('654321', 'recovery'), /password reset OTP is 654321/i);
    assert.match(buildSmsOtpMessage('111222', 'test'), /test code is 111222/i);
  });

  await t.test('validates HTTPS webhook URLs and blocks SSRF targets', () => {
    assert.equal(validateSmsWebhookUrl('https://sms.example.com/send').ok, true);
    assert.equal(validateSmsWebhookUrl('').ok, true);
    assert.equal(validateSmsWebhookUrl('http://sms.example.com/send').ok, false);
    assert.equal(validateSmsWebhookUrl('https://localhost/hook').ok, false);
    assert.equal(validateSmsWebhookUrl('https://127.0.0.1/hook').ok, false);
    assert.equal(validateSmsWebhookUrl('https://169.254.169.254/latest/meta-data').ok, false);
    assert.equal(validateSmsWebhookUrl('https://192.168.1.5/hook').ok, false);
  });

  await t.test('resolves configured SMS provider in priority order', () => {
    assert.equal(resolveActiveSmsProvider({}), null);
    assert.equal(resolveActiveSmsProvider({ fast2smsApiKey: 'abc' }), 'fast2sms');
    assert.equal(
      resolveActiveSmsProvider({
        twilioAccountSid: 'AC123',
        twilioAuthToken: 'tok',
        twilioFromNumber: '+15005550006',
      }),
      'twilio'
    );
    assert.equal(
      resolveActiveSmsProvider({ msg91AuthKey: 'key', msg91TemplateId: 'tpl' }),
      'msg91'
    );
    assert.equal(resolveActiveSmsProvider({ twofactorApiKey: 'tf' }), 'twofactor');
    assert.equal(
      resolveActiveSmsProvider({ webhookUrl: 'https://sms.example.com/otp' }),
      'webhook'
    );
  });

  await t.test('extracts 10-digit Indian local number', () => {
    assert.equal(extractIndianLocalDigits('+919876543210'), '9876543210');
  });

  await t.test('normalizes Fast2SMS route safely and builds payloads', () => {
    assert.equal(normalizeFast2SmsRoute('otp'), 'otp');
    assert.equal(normalizeFast2SmsRoute('q'), 'q');
    assert.equal(normalizeFast2SmsRoute('dlt'), 'dlt');
    assert.equal(normalizeFast2SmsRoute('unknown'), 'otp');

    assert.deepEqual(
      buildFast2SmsPayload({
        route: 'otp',
        localNumber: '9876543210',
        code: '123456',
        message: 'OTP 123456',
      }),
      { route: 'otp', variables_values: '123456', numbers: '9876543210' }
    );
    assert.deepEqual(
      buildFast2SmsPayload({
        route: 'q',
        localNumber: '9876543210',
        code: '123456',
        message: 'Your OTP is 123456',
      }),
      { route: 'q', message: 'Your OTP is 123456', language: 'english', flash: 0, numbers: '9876543210' }
    );
    assert.deepEqual(
      buildFast2SmsPayload({
        route: 'dlt',
        localNumber: '9876543210',
        code: '123456',
        message: 'unused',
        senderId: 'VTRB',
        dltMessageId: '170712345',
      }),
      {
        route: 'dlt',
        sender_id: 'VTRB',
        message: '170712345',
        variables_values: '123456',
        flash: 0,
        numbers: '9876543210',
      }
    );
  });

  await t.test('formats Fast2SMS 996 and common errors into readable messages', () => {
    const err996 = formatFast2SmsError(
      400,
      JSON.stringify({
        status_code: 996,
        message: 'Before using OTP Message API, complete website verification. Visit OTP Message menu or use DLT SMS API.',
      })
    );
    assert.match(err996, /website verification/i);
    assert.match(err996, /Quick SMS/i);
    assert.doesNotMatch(err996, /status_code/);

    const err995 = formatFast2SmsError(
      400,
      JSON.stringify({ status_code: 995, message: 'Minimum recharge of 100 INR required.' })
    );
    assert.match(err995, /recharge/i);

    const err412 = formatFast2SmsError(
      401,
      JSON.stringify({ status_code: 412, message: 'Invalid Authentication' })
    );
    assert.match(err412, /API key/i);
  });
});
