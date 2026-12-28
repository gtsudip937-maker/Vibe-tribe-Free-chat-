import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_GROUP_ADMINS,
  buildGroupInviteUrl,
  buildWhatsAppGroupShareUrl,
  canAddGroupMembers,
  canChangeGroupAppearance,
  canDeleteGroup,
  canPromoteToAdmin,
  canRemoveGroupMember,
  canResetGroupInviteLink,
  detectMentionedUserIds,
  generateGroupInviteCode,
  normalizeGroupNotifPrefs,
  resolveEffectiveGroupRole,
  shouldSendGroupNotification,
} from './groupPermissions';

test('resolveEffectiveGroupRole elevates creator to owner and respects roles', () => {
  assert.equal(resolveEffectiveGroupRole('admin', 'u1', 'u1'), 'owner');
  assert.equal(resolveEffectiveGroupRole('owner', 'u1', 'u9'), 'owner');
  assert.equal(resolveEffectiveGroupRole('admin', 'u2', 'u1'), 'admin');
  assert.equal(resolveEffectiveGroupRole('member', 'u3', 'u1'), 'member');
  assert.equal(resolveEffectiveGroupRole(null, 'u1', 'u1'), null);
});

test('owner and admin share add/appearance permissions while only owner deletes and resets links', () => {
  assert.equal(canAddGroupMembers('owner'), true);
  assert.equal(canAddGroupMembers('admin'), true);
  assert.equal(canAddGroupMembers('member'), false);

  assert.equal(canChangeGroupAppearance('owner'), true);
  assert.equal(canChangeGroupAppearance('admin'), true);
  assert.equal(canChangeGroupAppearance('member'), false);

  assert.equal(canDeleteGroup('owner'), true);
  assert.equal(canDeleteGroup('admin'), false);
  assert.equal(canDeleteGroup('member'), false);

  assert.equal(canResetGroupInviteLink('owner'), true);
  assert.equal(canResetGroupInviteLink('admin'), false);
});

test('canRemoveGroupMember enforces owner/admin/member hierarchy', () => {
  assert.equal(
    canRemoveGroupMember({ actorRole: 'owner', actorId: 'o1', targetRole: 'admin', targetId: 'a1' }),
    true
  );
  assert.equal(
    canRemoveGroupMember({ actorRole: 'owner', actorId: 'o1', targetRole: 'member', targetId: 'm1' }),
    true
  );
  assert.equal(
    canRemoveGroupMember({ actorRole: 'owner', actorId: 'o1', targetRole: 'owner', targetId: 'o1' }),
    false
  );
  assert.equal(
    canRemoveGroupMember({ actorRole: 'admin', actorId: 'a1', targetRole: 'member', targetId: 'm1' }),
    true
  );
  assert.equal(
    canRemoveGroupMember({ actorRole: 'admin', actorId: 'a1', targetRole: 'admin', targetId: 'a2' }),
    false
  );
  assert.equal(
    canRemoveGroupMember({ actorRole: 'admin', actorId: 'a1', targetRole: 'owner', targetId: 'o1' }),
    false
  );
  assert.equal(
    canRemoveGroupMember({ actorRole: 'member', actorId: 'm1', targetRole: 'member', targetId: 'm2' }),
    false
  );
  assert.equal(
    canRemoveGroupMember({ actorRole: 'member', actorId: 'm1', targetRole: 'member', targetId: 'm1' }),
    true
  );
});

test('canPromoteToAdmin enforces owner-only and max 8 admins cap', () => {
  assert.equal(MAX_GROUP_ADMINS, 8);
  assert.equal(canPromoteToAdmin('admin', 0).allowed, false);
  assert.equal(canPromoteToAdmin('owner', 7).allowed, true);
  assert.equal(canPromoteToAdmin('owner', 8).allowed, false);
});

test('invite code and WhatsApp share URLs are formatted safely', () => {
  assert.equal(generateGroupInviteCode('a1b2-c3d4-e5f6-7890'), 'vta1b2c3d4e5f6');
  const url = buildGroupInviteUrl('https://vibetribeofficial.in/', 'vtabc123456789');
  assert.equal(url, 'https://vibetribeofficial.in/?groupInvite=vtabc123456789');
  const wa = buildWhatsAppGroupShareUrl('Night Squad', url);
  assert.ok(wa.startsWith('https://wa.me/?text='));
  assert.ok(wa.includes(encodeURIComponent(url)));
});

test('detectMentionedUserIds matches case-insensitively and excludes sender', () => {
  const members = [
    { userId: 'u1', username: 'Sudip' },
    { userId: 'u2', username: 'riya.vibes' },
    { userId: 'u3', username: 'arjun' },
  ];
  assert.deepEqual(detectMentionedUserIds('Hey @sudip and @RIYA.VIBES check this!', members, 'u1'), ['u2']);
  assert.deepEqual(detectMentionedUserIds('No mentions here', members), []);
});

test('shouldSendGroupNotification respects DND and individual mute flags', () => {
  const dnd = normalizeGroupNotifPrefs({ dnd_enabled: 1, mute_calls: 0, mute_messages: 0, mute_mentions: 0 });
  assert.equal(shouldSendGroupNotification(dnd, 'call'), false);
  assert.equal(shouldSendGroupNotification(dnd, 'message'), false);
  assert.equal(shouldSendGroupNotification(dnd, 'mention'), false);

  const partial = normalizeGroupNotifPrefs({ dnd_enabled: 0, mute_calls: 1, mute_messages: 1, mute_mentions: 0 });
  assert.equal(shouldSendGroupNotification(partial, 'call'), false);
  assert.equal(shouldSendGroupNotification(partial, 'message'), false);
  assert.equal(shouldSendGroupNotification(partial, 'mention'), true);

  assert.equal(shouldSendGroupNotification(null, 'message'), true);
});
