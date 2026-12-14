import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildNotificationDeepLinkUrl,
  buildSystemNotificationTag,
  parseNotificationDeepLinkUrl,
  resolveNotificationChannel,
  resolveNotificationVibrationPattern,
} from './pushNotifications.ts';

test('resolveNotificationChannel classifies calls, messages/groups, and social notifications', () => {
  assert.equal(resolveNotificationChannel('call'), 'call');
  assert.equal(resolveNotificationChannel('CALL'), 'call');
  assert.equal(resolveNotificationChannel('message'), 'message');
  assert.equal(resolveNotificationChannel('group'), 'message');
  assert.equal(resolveNotificationChannel('like'), 'social');
  assert.equal(resolveNotificationChannel('follow'), 'social');
  assert.equal(resolveNotificationChannel('comment'), 'social');
  assert.equal(resolveNotificationChannel('comment_mention'), 'social');
  assert.equal(resolveNotificationChannel('post_tag'), 'social');
});

test('buildSystemNotificationTag unifies callId across WebSocket call:offer and WebPush', () => {
  assert.equal(
    buildSystemNotificationTag({ callId: 'call_abc', id: 'notif_1', type: 'call' }),
    'vt-call-call_abc'
  );
  assert.equal(
    buildSystemNotificationTag({ tag: 'call-call_abc' }),
    'vt-call-call_abc'
  );
  assert.equal(
    buildSystemNotificationTag({ tag: 'vt-call-call_abc' }),
    'vt-call-call_abc'
  );
  assert.equal(
    buildSystemNotificationTag({ messageId: 'msg_42', id: 'notif_2', type: 'message' }),
    'vt-msg-msg_42'
  );
  assert.equal(buildSystemNotificationTag({ id: 'notif_99', type: 'like' }), 'vt-notif_99');
});

test('buildNotificationDeepLinkUrl and parseNotificationDeepLinkUrl round-trip call, chat, reel, post, story, and profile targets', () => {
  const callUrl = buildNotificationDeepLinkUrl('call', { peerId: 'user_7' });
  assert.equal(callUrl, '/?view=chats&peer=user_7');
  assert.deepEqual(parseNotificationDeepLinkUrl(callUrl), {
    view: 'chats',
    peerId: 'user_7',
    groupId: undefined,
    postId: undefined,
    storyId: undefined,
    userId: undefined,
  });

  const groupUrl = buildNotificationDeepLinkUrl('message', { groupId: 'grp_5' });
  assert.equal(groupUrl, '/?view=chats&group=grp_5');
  assert.equal(parseNotificationDeepLinkUrl(groupUrl).groupId, 'grp_5');

  const reelUrl = buildNotificationDeepLinkUrl('comment', { postId: 'p_12', isReel: true });
  assert.equal(reelUrl, '/?view=reels&post=p_12');
  assert.deepEqual(parseNotificationDeepLinkUrl(reelUrl).view, 'reels');
  assert.deepEqual(parseNotificationDeepLinkUrl(reelUrl).postId, 'p_12');

  const followUrl = buildNotificationDeepLinkUrl('follow', { userId: 'u_99' });
  assert.equal(followUrl, '/?view=explore&user=u_99');
  assert.equal(parseNotificationDeepLinkUrl(followUrl).userId, 'u_99');
});

test('resolveNotificationVibrationPattern prioritizes calls over messages and social', () => {
  assert.ok(resolveNotificationVibrationPattern('call').length >= 5);
  assert.ok(resolveNotificationVibrationPattern('message').length >= 3);
  assert.ok(resolveNotificationVibrationPattern('social').length >= 3);
});
