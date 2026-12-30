import test from 'node:test';
import assert from 'node:assert/strict';
import {
  REPORT_MAX_DETAILS_LENGTH,
  REPORT_REASONS,
  buildAdminReportNotificationCopy,
  buildReportedUserNotificationCopy,
  getReportReasonLabel,
  getReportSeverity,
  normalizeReportReason,
  sanitizeReportDetails,
  summarizeReportsByTarget,
  validateReportSubmission,
} from './reporting.ts';

test('reporting helpers', async (t) => {
  await t.test('normalizes canonical keys and legacy labels', () => {
    assert.equal(normalizeReportReason('sexual_harassment')?.key, 'sexual_harassment');
    assert.equal(normalizeReportReason('Sexual Harassment')?.key, 'sexual_harassment');
    assert.equal(normalizeReportReason('Harassment or spam')?.key, 'harassment');
    assert.equal(normalizeReportReason('Inappropriate media')?.key, 'explicit_content');
    assert.equal(normalizeReportReason('unknown_nonsense'), null);
    assert.equal(normalizeReportReason(''), null);
  });

  await t.test('classifies severity and labels correctly', () => {
    assert.equal(getReportSeverity('sexual_harassment'), 'high');
    assert.equal(getReportSeverity('threats_violence'), 'high');
    assert.equal(getReportSeverity('harassment'), 'medium');
    assert.equal(getReportSeverity('spam'), 'low');
    assert.equal(getReportReasonLabel('sexual_harassment'), 'Sexual Harassment');
    assert.ok(REPORT_REASONS.length >= 8);
  });

  await t.test('sanitizes details and enforces length cap', () => {
    assert.equal(sanitizeReportDetails('  hello\u0000world  '), 'helloworld');
    const longText = 'a'.repeat(REPORT_MAX_DETAILS_LENGTH + 50);
    assert.equal(sanitizeReportDetails(longText).length, REPORT_MAX_DETAILS_LENGTH);
  });

  await t.test('validates self-report and invalid reason', () => {
    const selfRes = validateReportSubmission({
      reporterId: 'u1',
      targetUserId: 'u1',
      reason: 'harassment',
    });
    assert.equal(selfRes.ok, false);

    const badReason = validateReportSubmission({
      reporterId: 'u1',
      targetUserId: 'u2',
      reason: 'fake_reason_123',
    });
    assert.equal(badReason.ok, false);

    const okRes = validateReportSubmission({
      reporterId: 'u1',
      targetUserId: 'u2',
      reason: 'sexual_harassment',
    });
    assert.equal(okRes.ok, true);
  });

  await t.test('builds reported user notification including reporter @username', () => {
    const copy = buildReportedUserNotificationCopy({
      reporterUsername: '@priya_s',
      reasonLabel: 'Sexual Harassment',
    });
    assert.equal(copy.title, 'Account Reported');
    assert.match(copy.body, /@priya_s/);
    assert.match(copy.body, /Sexual Harassment/);
  });

  await t.test('builds admin report alert with repeat offender escalation', () => {
    const single = buildAdminReportNotificationCopy({
      reporterUsername: 'priya',
      targetUsername: 'rohit',
      reasonLabel: 'Harassment / Pareshaan karna',
      totalReports: 1,
    });
    assert.equal(single.title, 'New User Report');
    assert.match(single.body, /@priya/);
    assert.match(single.body, /@rohit/);

    const repeat = buildAdminReportNotificationCopy({
      reporterUsername: 'anita',
      targetUsername: 'rohit',
      reasonLabel: 'Sexual Harassment',
      totalReports: 3,
    });
    assert.match(repeat.title, /Repeat Report Alert/);
    assert.match(repeat.body, /3 total reports/);
  });

  await t.test('summarizes reports per target user', () => {
    const summary = summarizeReportsByTarget([
      { target_user_id: 'u2', status: 'open', reason: 'sexual_harassment' },
      { target_user_id: 'u2', status: 'resolved', reason: 'harassment' },
      { target_user_id: 'u2', status: 'open', reason: 'spam' },
      { target_user_id: 'u3', status: 'open', reason: 'spam' },
    ]);
    assert.equal(summary.u2.totalReports, 3);
    assert.equal(summary.u2.openReports, 2);
    assert.equal(summary.u2.highSeverityReports, 1);
    assert.equal(summary.u2.isRepeatOffender, true);
    assert.equal(summary.u3.isRepeatOffender, false);
  });
});
