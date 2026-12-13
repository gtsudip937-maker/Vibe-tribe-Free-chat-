import test from 'node:test';
import assert from 'node:assert/strict';
import { filterOwnerUsers, getOwnerUserStatusMeta, type OwnerModerationTargetUser } from './ownerUsers';

const USERS: OwnerModerationTargetUser[] = [
  {
    id: 'user_101_alpha',
    username: 'kabir_frames',
    displayName: 'Kabir Kapoor',
    email: 'kabir@example.com',
    phoneE164: '+919876543210',
    phoneMasked: '+91••••210',
    customNickname: 'LensKing',
    status: 'active',
  },
  {
    id: 'user_202_beta',
    username: 'riya_vibes',
    displayName: 'Riya Verma',
    email: 'riya.verma@gmail.com',
    phoneE164: '+918123456789',
    phoneMasked: '+91••••789',
    customNickname: '',
    status: 'suspended',
  },
  {
    id: 'user_303_gamma',
    username: 'aman_beats',
    displayName: 'Aman Singh',
    email: 'aman@music.in',
    phoneE164: null,
    phoneMasked: null,
    customNickname: '',
    status: 'banned',
  },
];

test('searches users by user ID, phone number, email ID, and @username', () => {
  assert.deepEqual(
    filterOwnerUsers(USERS, 'user_202_beta').map((u) => u.id),
    ['user_202_beta']
  );
  assert.deepEqual(
    filterOwnerUsers(USERS, '98765 43210').map((u) => u.id),
    ['user_101_alpha']
  );
  assert.deepEqual(
    filterOwnerUsers(USERS, '+918123456789').map((u) => u.id),
    ['user_202_beta']
  );
  assert.deepEqual(
    filterOwnerUsers(USERS, 'aman@music.in').map((u) => u.id),
    ['user_303_gamma']
  );
  assert.deepEqual(
    filterOwnerUsers(USERS, '@kabir_frames').map((u) => u.id),
    ['user_101_alpha']
  );
});

test('filters users by moderation status alongside search query', () => {
  assert.deepEqual(
    filterOwnerUsers(USERS, '', 'suspended').map((u) => u.id),
    ['user_202_beta']
  );
  assert.deepEqual(
    filterOwnerUsers(USERS, '', 'banned').map((u) => u.id),
    ['user_303_gamma']
  );
  assert.equal(filterOwnerUsers(USERS, 'kabir', 'banned').length, 0);
});

test('returns accurate status labels and unlock CTAs for suspend, 24h block, and ban', () => {
  assert.equal(getOwnerUserStatusMeta('suspended').unlockLabel, 'Unsuspend');
  assert.equal(getOwnerUserStatusMeta('banned').unlockLabel, 'Unban');
  const blocked = getOwnerUserStatusMeta('temp_blocked', 1_000_000 + 12 * 3600 * 1000, 1_000_000);
  assert.equal(blocked.unlockLabel, 'Unblock');
  assert.ok(blocked.label.includes('12h left'));
});
