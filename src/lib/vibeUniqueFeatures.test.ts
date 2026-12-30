import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computePollPercentages,
  computeVibeMatchPercent,
  formatCountdown,
  getNextStreakState,
  isCapsuleUnlocked,
  isValidMoodAura,
  makeStreakPairKey,
  validateCapsuleInput,
  validateSafeCheckinInput,
  validateStoryPollInput,
} from './vibeUniqueFeatures.ts';

test('vibeUniqueFeatures validates mood auras and capsule unlock countdowns', () => {
  assert.equal(isValidMoodAura('grinding'), true);
  assert.equal(isValidMoodAura('invalid_aura'), false);

  const now = 1_700_000_000_000;
  assert.equal(isCapsuleUnlocked(now - 1, now), true);
  assert.equal(isCapsuleUnlocked(now + 60_000, now), false);
  assert.equal(formatCountdown(90 * 60 * 1000), '1h 30m left');
  assert.equal(formatCountdown(0), 'Unlocked!');

  const bad = validateCapsuleInput({ title: 'Hi', message: 'Secret', unlockAt: now + 1000, now });
  assert.equal(bad.valid, false);
  const good = validateCapsuleInput({
    title: 'Birthday 2027',
    message: 'Happy birthday!',
    unlockAt: now + 3_600_000,
    theme: 'birthday',
    now,
  });
  assert.equal(good.valid, true);
  assert.equal(good.theme, 'birthday');
});

test('vibeUniqueFeatures validates story polls, percentages, safe check-ins, streaks, and match %', () => {
  assert.equal(validateStoryPollInput({ question: 'Coffee?', optionA: 'Yes', optionB: '' }).valid, false);
  assert.equal(validateStoryPollInput({ question: 'Coffee?', optionA: 'Yes', optionB: 'Chai' }).valid, true);
  assert.deepEqual(computePollPercentages(3, 1), { total: 4, pctA: 75, pctB: 25 });
  assert.deepEqual(computePollPercentages(0, 0), { total: 0, pctA: 0, pctB: 0 });

  assert.equal(validateSafeCheckinInput({ status: 'unknown' }).valid, false);
  assert.deepEqual(validateSafeCheckinInput({ status: 'reached_safely', note: 'Home now', timerMinutes: 300 }), {
    valid: true,
    status: 'reached_safely',
    note: 'Home now',
    timerMinutes: 240,
  });

  assert.equal(makeStreakPairKey('u2', 'u1'), makeStreakPairKey('u1', 'u2'));
  assert.deepEqual(
    getNextStreakState({ currentCount: 4, lastSparkDate: '2026-12-27', todayKey: '2026-12-28', yesterdayKey: '2026-12-27' }),
    { count: 5, alreadySparkedToday: false }
  );
  assert.deepEqual(
    getNextStreakState({ currentCount: 5, lastSparkDate: '2026-12-28', todayKey: '2026-12-28', yesterdayKey: '2026-12-27' }),
    { count: 5, alreadySparkedToday: true }
  );

  const match = computeVibeMatchPercent({
    sharedInterests: 3,
    mutualFollow: true,
    streakDays: 6,
    sameAura: true,
    interactionsCount: 20,
  });
  assert.equal(match.percent, 100);
  assert.equal(match.label, 'Soul Tribe');
});
