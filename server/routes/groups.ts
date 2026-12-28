import { Router } from 'express';
import crypto from 'node:crypto';
import { db } from '../db.ts';
import {
  requireAuth,
  syncExpiredSubscriptions,
  unwrapMessageAtRest,
  wrapMessageAtRest,
  type AuthedRequest,
} from '../authUtils.ts';
import { createNotification, sendToGroupMembers } from '../ws.ts';
import { canUseGroupTheme } from '../../src/lib/groupThemes.ts';
import {
  DEFAULT_GROUP_NOTIF_PREFS,
  MAX_GROUP_ADMINS,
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
  type GroupRole,
} from '../../src/lib/groupPermissions.ts';
import { buildReplyPreview, parseReactionsMap, stripVoiceWaveToken, toggleReactionMap } from '../../src/lib/chatHelpers.ts';
import { isE2eeMessage, maskEncryptedPreview } from '../../src/lib/e2ee.ts';

export const groupsRouter = Router();

function isUserCurrentlyPremium(user: { is_premium?: number; premium_expires_at?: number | null; role?: string } | undefined): boolean {
  if (!user) return false;
  if (user.role === 'owner') return true;
  return Boolean(user.is_premium && (!user.premium_expires_at || user.premium_expires_at > Date.now()));
}

function makeUniqueInviteCode(): string {
  for (let i = 0; i < 6; i += 1) {
    const code = generateGroupInviteCode(crypto.randomBytes(8).toString('hex'));
    const exists = db.prepare('SELECT 1 FROM groups WHERE invite_code = ?').get(code);
    if (!exists) return code;
  }
  return `vt${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
}

function ensureGroupInviteCode(groupId: string, existingCode?: string | null): string {
  const clean = (existingCode || '').trim();
  if (clean) return clean;
  const fresh = makeUniqueInviteCode();
  db.prepare('UPDATE groups SET invite_code = ? WHERE id = ?').run(fresh, groupId);
  return fresh;
}

function getGroupAdminCount(groupId: string): number {
  const row = db
    .prepare(
      `SELECT COUNT(*) as c
       FROM group_members gm
       JOIN groups g ON g.id = gm.group_id
       WHERE gm.group_id = ? AND gm.role = 'admin' AND gm.user_id != g.created_by`
    )
    .get(groupId) as { c: number } | undefined;
  return Number(row?.c || 0);
}

function getMemberRecord(groupId: string, userId: string): {
  role: string;
  mute_calls: number;
  mute_messages: number;
  mute_mentions: number;
  dnd_enabled: number;
} | undefined {
  return db
    .prepare(
      'SELECT role, mute_calls, mute_messages, mute_mentions, dnd_enabled FROM group_members WHERE group_id = ? AND user_id = ?'
    )
    .get(groupId, userId) as
    | {
        role: string;
        mute_calls: number;
        mute_messages: number;
        mute_mentions: number;
        dnd_enabled: number;
      }
    | undefined;
}

// Public/auth preview of a shareable group invite link (must be declared BEFORE /:groupId)
groupsRouter.get('/invite/:code', requireAuth, (req: AuthedRequest, res) => {
  const code = String(req.params.code || '').trim();
  if (!code) {
    res.status(400).json({ error: 'Invite code is required.' });
    return;
  }
  const groupRow = db.prepare('SELECT * FROM groups WHERE invite_code = ?').get(code) as
    | {
        id: string;
        name: string;
        description: string;
        icon_url: string;
        theme_id: string;
        bg_color: string;
        emoji: string;
        created_by: string;
        invite_code: string;
      }
    | undefined;
  if (!groupRow) {
    res.status(404).json({ error: 'This group invite link is invalid or has been reset.' });
    return;
  }
  const countRow = db
    .prepare('SELECT COUNT(*) as c FROM group_members WHERE group_id = ?')
    .get(groupRow.id) as { c: number };
  const myMember = getMemberRecord(groupRow.id, req.user!.id);

  res.json({
    group: {
      id: groupRow.id,
      name: groupRow.name,
      description: groupRow.description,
      iconUrl: groupRow.icon_url,
      themeId: groupRow.theme_id,
      bgColor: groupRow.bg_color,
      emoji: groupRow.emoji,
      inviteCode: groupRow.invite_code,
      membersCount: Number(countRow?.c || 0),
      alreadyMember: Boolean(myMember),
    },
  });
});

// Join a group directly via invite link code (unlimited members)
groupsRouter.post('/join-by-code', requireAuth, (req: AuthedRequest, res) => {
  const { code } = req.body as { code?: string };
  const cleanCode = (code || '').trim();
  if (!cleanCode) {
    res.status(400).json({ error: 'Invite code is required.' });
    return;
  }
  const groupRow = db.prepare('SELECT id, name FROM groups WHERE invite_code = ?').get(cleanCode) as
    | { id: string; name: string }
    | undefined;
  if (!groupRow) {
    res.status(404).json({ error: 'This group invite link is invalid or expired.' });
    return;
  }
  const inserted = db
    .prepare('INSERT OR IGNORE INTO group_members (group_id, user_id, role, joined_at) VALUES (?, ?, ?, ?)')
    .run(groupRow.id, req.user!.id, 'member', Date.now());
  if (inserted.changes > 0) {
    sendToGroupMembers(groupRow.id, 'group:members_updated', { groupId: groupRow.id });
  }
  res.json({ ok: true, groupId: groupRow.id, name: groupRow.name });
});

groupsRouter.get('/', requireAuth, (req: AuthedRequest, res) => {
  const userId = req.user!.id;
  syncExpiredSubscriptions(userId);

  const rows = db
    .prepare(
      `SELECT g.*,
              (SELECT COUNT(*) FROM group_members gm WHERE gm.group_id = g.id) as members_count,
              (SELECT COUNT(*) FROM group_members gma WHERE gma.group_id = g.id AND gma.role = 'admin' AND gma.user_id != g.created_by) as admins_count,
              (SELECT gm2.role FROM group_members gm2 WHERE gm2.group_id = g.id AND gm2.user_id = ?) as my_role,
              (SELECT gm2.mute_calls FROM group_members gm2 WHERE gm2.group_id = g.id AND gm2.user_id = ?) as mute_calls,
              (SELECT gm2.mute_messages FROM group_members gm2 WHERE gm2.group_id = g.id AND gm2.user_id = ?) as mute_messages,
              (SELECT gm2.mute_mentions FROM group_members gm2 WHERE gm2.group_id = g.id AND gm2.user_id = ?) as mute_mentions,
              (SELECT gm2.dnd_enabled FROM group_members gm2 WHERE gm2.group_id = g.id AND gm2.user_id = ?) as dnd_enabled
       FROM groups g
       ORDER BY g.updated_at DESC`
    )
    .all(userId, userId, userId, userId, userId) as Array<{
    id: string;
    name: string;
    description: string;
    icon_url: string;
    cover_url: string;
    wallpaper_url: string;
    theme_id: string;
    bg_color: string;
    emoji: string;
    announcement: string;
    invite_code?: string;
    created_by: string;
    created_at: number;
    updated_at: number;
    members_count: number;
    admins_count: number;
    my_role: string | null;
    mute_calls: number | null;
    mute_messages: number | null;
    mute_mentions: number | null;
    dnd_enabled: number | null;
  }>;

  const groups = rows.map((g) => {
    const inviteCode = ensureGroupInviteCode(g.id, g.invite_code);
    const lastMsg = db
      .prepare(
        `SELECT m.id, m.text, m.media_type, m.created_at, u.display_name
         FROM group_messages m
         JOIN users u ON u.id = m.sender_id
         WHERE m.group_id = ?
         ORDER BY m.created_at DESC
         LIMIT 1`
      )
      .get(g.id) as { id: string; text: string; media_type?: string; created_at: number; display_name: string } | undefined;

    return {
      id: g.id,
      name: g.name,
      description: g.description,
      iconUrl: g.icon_url,
      coverUrl: g.cover_url,
      wallpaperUrl: g.wallpaper_url,
      themeId: g.theme_id,
      bgColor: g.bg_color,
      emoji: g.emoji,
      announcement: g.announcement,
      inviteCode,
      createdBy: g.created_by,
      createdAt: g.created_at,
      updatedAt: g.updated_at,
      membersCount: g.members_count,
      adminsCount: g.admins_count,
      maxAdmins: MAX_GROUP_ADMINS,
      myRole: resolveEffectiveGroupRole(g.my_role, userId, g.created_by),
      notifications: g.my_role
        ? normalizeGroupNotifPrefs({
            mute_calls: g.mute_calls,
            mute_messages: g.mute_messages,
            mute_mentions: g.mute_mentions,
            dnd_enabled: g.dnd_enabled,
          })
        : { ...DEFAULT_GROUP_NOTIF_PREFS },
      lastMessage: lastMsg
        ? (() => {
            const dec = unwrapMessageAtRest(lastMsg.text);
            const preview = isE2eeMessage(dec)
              ? '🔒 Encrypted message'
              : lastMsg.media_type === 'audio'
                ? buildReplyPreview({ text: dec, mediaType: 'audio' })
                : stripVoiceWaveToken(dec) || (lastMsg.media_type ? `[${lastMsg.media_type}]` : '');
            return {
              id: lastMsg.id,
              text: preview,
              senderName: lastMsg.display_name,
              createdAt: lastMsg.created_at,
            };
          })()
        : null,
    };
  });

  res.json({ groups });
});

groupsRouter.post('/', requireAuth, (req: AuthedRequest, res) => {
  const userId = req.user!.id;
  syncExpiredSubscriptions(userId);
  const freshUser = db.prepare('SELECT is_premium, premium_expires_at, role FROM users WHERE id = ?').get(userId) as
    | { is_premium: number; premium_expires_at: number | null; role: string }
    | undefined;
  const isPrem = isUserCurrentlyPremium(freshUser);

  const { name, description, iconUrl, coverUrl, wallpaperUrl, themeId, bgColor, emoji, announcement, memberIds } = req.body as {
    name?: string;
    description?: string;
    iconUrl?: string;
    coverUrl?: string;
    wallpaperUrl?: string;
    themeId?: string;
    bgColor?: string;
    emoji?: string;
    announcement?: string;
    memberIds?: string[];
  };

  const cleanName = (name || '').trim().slice(0, 60);
  if (cleanName.length < 2) {
    res.status(400).json({ error: 'Group name must be at least 2 characters.' });
    return;
  }

  const chosenTheme = (themeId || 'dark-premium').trim();
  if (!canUseGroupTheme(chosenTheme, isPrem)) {
    res.status(403).json({ error: 'This Group Theme requires VIBE TRIBE Premium Membership.' });
    return;
  }

  const id = `grp_${crypto.randomUUID()}`;
  const inviteCode = makeUniqueInviteCode();
  const now = Date.now();
  db.prepare(
    `INSERT INTO groups (id, name, description, icon_url, cover_url, wallpaper_url, theme_id, bg_color, emoji, announcement, invite_code, created_by, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    cleanName,
    (description || '').trim().slice(0, 240),
    (iconUrl || '').trim().slice(0, 500),
    (coverUrl || '').trim().slice(0, 500),
    (wallpaperUrl || '').trim().slice(0, 500),
    chosenTheme,
    (bgColor || '#0B0F1E').trim().slice(0, 30),
    (emoji || '💬').trim().slice(0, 8),
    (announcement || '').trim().slice(0, 200),
    inviteCode,
    userId,
    now,
    now
  );

  // Creator is stored as 'owner' (separate from up to 8 promoted 'admin' slots)
  db.prepare('INSERT INTO group_members (group_id, user_id, role, joined_at) VALUES (?, ?, ?, ?)').run(
    id,
    userId,
    'owner',
    now
  );

  // Unlimited members support on creation (no arbitrary cap)
  if (Array.isArray(memberIds)) {
    const checkUser = db.prepare("SELECT id FROM users WHERE id = ? AND status = 'active'");
    const addMember = db.prepare(
      'INSERT OR IGNORE INTO group_members (group_id, user_id, role, joined_at) VALUES (?, ?, ?, ?)'
    );
    const seen = new Set<string>();
    for (const mid of memberIds) {
      if (typeof mid === 'string' && mid !== userId && !seen.has(mid)) {
        seen.add(mid);
        if (checkUser.get(mid)) {
          addMember.run(id, mid, 'member', now);
          createNotification(mid, userId, 'group', 'Added to Group', `You were added to ${cleanName}`, {
            groupId: id,
            chatTab: 'groups',
          });
        }
      }
    }
  }

  res.status(201).json({ id, inviteCode });
});

groupsRouter.get('/:groupId', requireAuth, (req: AuthedRequest, res) => {
  const groupId = String(req.params.groupId);
  const userId = req.user!.id;
  syncExpiredSubscriptions();

  const groupRow = db.prepare('SELECT * FROM groups WHERE id = ?').get(groupId) as
    | {
        id: string;
        name: string;
        description: string;
        icon_url: string;
        cover_url: string;
        wallpaper_url: string;
        theme_id: string;
        bg_color: string;
        emoji: string;
        announcement: string;
        invite_code?: string;
        created_by: string;
        created_at: number;
        updated_at: number;
      }
    | undefined;

  if (!groupRow) {
    res.status(404).json({ error: 'Group not found.' });
    return;
  }

  const inviteCode = ensureGroupInviteCode(groupRow.id, groupRow.invite_code);
  let myMember = getMemberRecord(groupId, userId);

  if (!myMember && (groupId === 'grp_vibe_lounge' || groupId === 'grp_creators_club')) {
    db.prepare('INSERT OR IGNORE INTO group_members (group_id, user_id, role, joined_at) VALUES (?, ?, ?, ?)').run(
      groupId,
      userId,
      'member',
      Date.now()
    );
    myMember = { role: 'member', mute_calls: 0, mute_messages: 0, mute_mentions: 0, dnd_enabled: 0 };
  }

  const membersRows = db
    .prepare(
      `SELECT gm.role, gm.joined_at, u.id, u.username, u.display_name, u.custom_nickname, u.avatar_url, u.profile_frame, u.is_premium, u.premium_expires_at
       FROM group_members gm
       JOIN users u ON u.id = gm.user_id
       WHERE gm.group_id = ? AND u.status = 'active'
       ORDER BY CASE
         WHEN gm.user_id = ? OR gm.role = 'owner' THEN 0
         WHEN gm.role = 'admin' THEN 1
         ELSE 2
       END, gm.joined_at ASC`
    )
    .all(groupId, groupRow.created_by) as Array<{
    role: string;
    joined_at: number;
    id: string;
    username: string;
    display_name: string;
    custom_nickname?: string;
    avatar_url: string;
    profile_frame: string;
    is_premium: number;
    premium_expires_at: number | null;
  }>;

  const formattedMembers = membersRows.map((m) => ({
    userId: m.id,
    username: m.username,
    displayName: m.display_name,
    customNickname: m.custom_nickname || '',
    avatarUrl: m.avatar_url,
    profileFrame: m.profile_frame,
    isPremium: isUserCurrentlyPremium({ is_premium: m.is_premium, premium_expires_at: m.premium_expires_at }),
    role: resolveEffectiveGroupRole(m.role, m.id, groupRow.created_by) || 'member',
    joinedAt: m.joined_at,
  }));

  const adminsCount = formattedMembers.filter((m) => m.role === 'admin').length;

  const messageRows = myMember
    ? (db
        .prepare(
          `SELECT * FROM (
             SELECT m.*, u.username, u.display_name, u.custom_nickname, u.avatar_url, u.is_premium, u.premium_expires_at
             FROM group_messages m
             JOIN users u ON u.id = m.sender_id
             WHERE m.group_id = ?
             ORDER BY m.created_at DESC
             LIMIT 500
           )
           ORDER BY created_at ASC`
        )
        .all(groupId) as Array<{
        id: string;
        group_id: string;
        sender_id: string;
        text: string;
        media_url: string;
        media_type: string;
        file_name: string;
        reply_to_id?: string;
        reply_preview?: string;
        reply_sender_name?: string;
        reactions_json?: string;
        created_at: number;
        username: string;
        display_name: string;
        custom_nickname?: string;
        avatar_url: string;
        is_premium: number;
        premium_expires_at: number | null;
      }>)
    : [];

  res.json({
    group: {
      id: groupRow.id,
      name: groupRow.name,
      description: groupRow.description,
      iconUrl: groupRow.icon_url,
      coverUrl: groupRow.cover_url,
      wallpaperUrl: groupRow.wallpaper_url,
      themeId: groupRow.theme_id,
      bgColor: groupRow.bg_color,
      emoji: groupRow.emoji,
      announcement: groupRow.announcement,
      inviteCode,
      createdBy: groupRow.created_by,
      createdAt: groupRow.created_at,
      updatedAt: groupRow.updated_at,
      membersCount: formattedMembers.length,
      adminsCount,
      maxAdmins: MAX_GROUP_ADMINS,
      myRole: resolveEffectiveGroupRole(myMember?.role, userId, groupRow.created_by),
      notifications: myMember ? normalizeGroupNotifPrefs(myMember) : { ...DEFAULT_GROUP_NOTIF_PREFS },
    },
    members: formattedMembers,
    messages: messageRows.map((msg) => {
      const text = unwrapMessageAtRest(msg.text);
      return {
        id: msg.id,
        groupId: msg.group_id,
        senderId: msg.sender_id,
        text,
        encrypted: isE2eeMessage(text),
        mediaUrl: msg.media_url,
        mediaType: msg.media_type,
        fileName: msg.file_name,
      replyTo: msg.reply_to_id
        ? {
            id: msg.reply_to_id,
            text: msg.reply_preview || 'Message',
            senderName: msg.reply_sender_name || 'Member',
          }
        : null,
      reactions: parseReactionsMap(msg.reactions_json),
      createdAt: msg.created_at,
      sender: {
        id: msg.sender_id,
        username: msg.username,
        displayName: msg.display_name,
        customNickname: msg.custom_nickname || '',
        avatarUrl: msg.avatar_url,
        isPremium: isUserCurrentlyPremium({ is_premium: msg.is_premium, premium_expires_at: msg.premium_expires_at }),
      },
      };
    }),
  });
});

// Delete entire group (Owner only)
groupsRouter.delete('/:groupId', requireAuth, (req: AuthedRequest, res) => {
  const groupId = String(req.params.groupId);
  const userId = req.user!.id;
  const groupRow = db.prepare('SELECT id, name, created_by FROM groups WHERE id = ?').get(groupId) as
    | { id: string; name: string; created_by: string }
    | undefined;
  if (!groupRow) {
    res.status(404).json({ error: 'Group not found.' });
    return;
  }
  const member = getMemberRecord(groupId, userId);
  const actorRole = resolveEffectiveGroupRole(member?.role, userId, groupRow.created_by);
  if (!canDeleteGroup(actorRole)) {
    res.status(403).json({ error: 'Only the group owner can delete this group.' });
    return;
  }

  // Notify all members before deleting rows
  sendToGroupMembers(groupId, 'group:deleted', { groupId, name: groupRow.name });
  db.prepare('DELETE FROM group_messages WHERE group_id = ?').run(groupId);
  db.prepare('DELETE FROM group_members WHERE group_id = ?').run(groupId);
  db.prepare('DELETE FROM groups WHERE id = ?').run(groupId);
  res.json({ ok: true, deletedGroupId: groupId });
});

// Reset shareable group invite link (Owner only)
groupsRouter.post('/:groupId/invite/reset', requireAuth, (req: AuthedRequest, res) => {
  const groupId = String(req.params.groupId);
  const userId = req.user!.id;
  const groupRow = db.prepare('SELECT id, created_by FROM groups WHERE id = ?').get(groupId) as
    | { id: string; created_by: string }
    | undefined;
  if (!groupRow) {
    res.status(404).json({ error: 'Group not found.' });
    return;
  }
  const member = getMemberRecord(groupId, userId);
  const actorRole = resolveEffectiveGroupRole(member?.role, userId, groupRow.created_by);
  if (!canResetGroupInviteLink(actorRole)) {
    res.status(403).json({ error: 'Only the group owner can reset the invite link.' });
    return;
  }
  const inviteCode = makeUniqueInviteCode();
  db.prepare('UPDATE groups SET invite_code = ?, updated_at = ? WHERE id = ?').run(inviteCode, Date.now(), groupId);
  sendToGroupMembers(groupId, 'group:updated', { id: groupId, inviteCode });
  res.json({ ok: true, inviteCode });
});

// Per-user, per-group notification / mute / DND controls
groupsRouter.patch('/:groupId/notifications', requireAuth, (req: AuthedRequest, res) => {
  const groupId = String(req.params.groupId);
  const userId = req.user!.id;
  const member = getMemberRecord(groupId, userId);
  if (!member) {
    res.status(403).json({ error: 'Join this group first to manage notifications.' });
    return;
  }
  const { muteCalls, muteMessages, muteMentions, dndEnabled } = req.body as {
    muteCalls?: boolean;
    muteMessages?: boolean;
    muteMentions?: boolean;
    dndEnabled?: boolean;
  };
  const nextCalls = typeof muteCalls === 'boolean' ? (muteCalls ? 1 : 0) : member.mute_calls;
  const nextMessages = typeof muteMessages === 'boolean' ? (muteMessages ? 1 : 0) : member.mute_messages;
  const nextMentions = typeof muteMentions === 'boolean' ? (muteMentions ? 1 : 0) : member.mute_mentions;
  const nextDnd = typeof dndEnabled === 'boolean' ? (dndEnabled ? 1 : 0) : member.dnd_enabled;

  db.prepare(
    `UPDATE group_members
     SET mute_calls = ?, mute_messages = ?, mute_mentions = ?, dnd_enabled = ?
     WHERE group_id = ? AND user_id = ?`
  ).run(nextCalls, nextMessages, nextMentions, nextDnd, groupId, userId);

  res.json({
    ok: true,
    notifications: {
      muteCalls: Boolean(nextCalls),
      muteMessages: Boolean(nextMessages),
      muteMentions: Boolean(nextMentions),
      dndEnabled: Boolean(nextDnd),
    },
  });
});

groupsRouter.post('/:groupId/join', requireAuth, (req: AuthedRequest, res) => {
  const groupId = String(req.params.groupId);
  const exists = db.prepare('SELECT id FROM groups WHERE id = ?').get(groupId);
  if (!exists) {
    res.status(404).json({ error: 'Group not found.' });
    return;
  }
  db.prepare('INSERT OR IGNORE INTO group_members (group_id, user_id, role, joined_at) VALUES (?, ?, ?, ?)').run(
    groupId,
    req.user!.id,
    'member',
    Date.now()
  );
  sendToGroupMembers(groupId, 'group:members_updated', { groupId });
  res.json({ ok: true });
});

groupsRouter.post('/:groupId/members', requireAuth, (req: AuthedRequest, res) => {
  const groupId = String(req.params.groupId);
  const userId = req.user!.id;
  const groupRow = db.prepare('SELECT id, name, created_by FROM groups WHERE id = ?').get(groupId) as
    | { id: string; name: string; created_by: string }
    | undefined;
  if (!groupRow) {
    res.status(404).json({ error: 'Group not found.' });
    return;
  }
  const member = getMemberRecord(groupId, userId);
  const actorRole = resolveEffectiveGroupRole(member?.role, userId, groupRow.created_by);

  if (!canAddGroupMembers(actorRole)) {
    res.status(403).json({ error: 'Only the group owner or admins can add members.' });
    return;
  }

  const { usernameOrId } = req.body as { usernameOrId?: string };
  const clean = (usernameOrId || '').trim().replace(/^@+/, '').toLowerCase();
  const target = db
    .prepare("SELECT id, display_name FROM users WHERE (id = ? OR lower(username) = ?) AND status = 'active'")
    .get(usernameOrId || '', clean) as { id: string; display_name: string } | undefined;

  if (!target) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }

  const inserted = db
    .prepare('INSERT OR IGNORE INTO group_members (group_id, user_id, role, joined_at) VALUES (?, ?, ?, ?)')
    .run(groupId, target.id, 'member', Date.now());
  if (inserted.changes > 0) {
    createNotification(target.id, userId, 'group', 'Added to Group', `You were added to ${groupRow.name}`, {
      groupId,
      chatTab: 'groups',
    });
    sendToGroupMembers(groupId, 'group:members_updated', { groupId });
  }
  res.json({ ok: true, addedUserId: target.id });
});

// Remove member (owner removes admins/members; admin removes regular members only; non-owner can leave self)
groupsRouter.delete('/:groupId/members/:targetUserId', requireAuth, (req: AuthedRequest, res) => {
  const groupId = String(req.params.groupId);
  const targetUserId = String(req.params.targetUserId);
  const actorId = req.user!.id;

  const groupRow = db.prepare('SELECT id, name, created_by FROM groups WHERE id = ?').get(groupId) as
    | { id: string; name: string; created_by: string }
    | undefined;
  if (!groupRow) {
    res.status(404).json({ error: 'Group not found.' });
    return;
  }
  const actorMember = getMemberRecord(groupId, actorId);
  const targetMember = getMemberRecord(groupId, targetUserId);
  if (!targetMember) {
    res.status(404).json({ error: 'Member not found in this group.' });
    return;
  }
  const actorRole = resolveEffectiveGroupRole(actorMember?.role, actorId, groupRow.created_by);
  const targetRole = resolveEffectiveGroupRole(targetMember.role, targetUserId, groupRow.created_by) || 'member';

  if (
    !canRemoveGroupMember({
      actorRole,
      actorId,
      targetRole,
      targetId: targetUserId,
    })
  ) {
    res.status(403).json({
      error:
        actorId === targetUserId && actorRole === 'owner'
          ? 'Group owner cannot leave. Delete the group instead.'
          : actorRole === 'admin'
            ? 'Admins can only remove regular members (not the owner or other admins).'
            : 'You do not have permission to remove this member.',
    });
    return;
  }

  sendToGroupMembers(groupId, 'group:member_removed', { groupId, userId: targetUserId });
  db.prepare('DELETE FROM group_members WHERE group_id = ? AND user_id = ?').run(groupId, targetUserId);
  sendToGroupMembers(groupId, 'group:members_updated', { groupId });

  if (targetUserId !== actorId) {
    createNotification(
      targetUserId,
      actorId,
      'group',
      'Removed from Group',
      `You were removed from ${groupRow.name}`,
      { groupId, chatTab: 'groups' }
    );
  }
  res.json({ ok: true, removedUserId: targetUserId });
});

// Promote or demote member between 'admin' and 'member' (Owner only, max 8 admins)
groupsRouter.patch('/:groupId/members/:targetUserId/role', requireAuth, (req: AuthedRequest, res) => {
  const groupId = String(req.params.groupId);
  const targetUserId = String(req.params.targetUserId);
  const actorId = req.user!.id;

  const { role } = req.body as { role?: string };
  if (role !== 'admin' && role !== 'member') {
    res.status(400).json({ error: 'Role must be either "admin" or "member".' });
    return;
  }

  const groupRow = db.prepare('SELECT id, name, created_by FROM groups WHERE id = ?').get(groupId) as
    | { id: string; name: string; created_by: string }
    | undefined;
  if (!groupRow) {
    res.status(404).json({ error: 'Group not found.' });
    return;
  }
  const actorMember = getMemberRecord(groupId, actorId);
  const actorRole = resolveEffectiveGroupRole(actorMember?.role, actorId, groupRow.created_by);
  if (actorRole !== 'owner') {
    res.status(403).json({ error: 'Only the group owner can promote or demote admins.' });
    return;
  }
  if (targetUserId === groupRow.created_by) {
    res.status(400).json({ error: 'Group owner role cannot be changed.' });
    return;
  }

  const targetMember = getMemberRecord(groupId, targetUserId);
  if (!targetMember) {
    res.status(404).json({ error: 'Member not found in this group.' });
    return;
  }
  const currentTargetRole = resolveEffectiveGroupRole(targetMember.role, targetUserId, groupRow.created_by) as GroupRole;
  if (role === 'admin' && currentTargetRole !== 'admin') {
    const adminCount = getGroupAdminCount(groupId);
    const check = canPromoteToAdmin(actorRole, adminCount);
    if (!check.allowed) {
      res.status(409).json({ error: check.reason || `Maximum ${MAX_GROUP_ADMINS} admins allowed.` });
      return;
    }
  }

  db.prepare('UPDATE group_members SET role = ? WHERE group_id = ? AND user_id = ?').run(role, groupId, targetUserId);
  const nextAdminCount = getGroupAdminCount(groupId);
  sendToGroupMembers(groupId, 'group:member_role', {
    groupId,
    userId: targetUserId,
    role,
    adminsCount: nextAdminCount,
  });
  sendToGroupMembers(groupId, 'group:members_updated', { groupId });

  if (role === 'admin') {
    createNotification(
      targetUserId,
      actorId,
      'group',
      'Made Group Admin',
      `You are now an admin of ${groupRow.name}`,
      { groupId, chatTab: 'groups' }
    );
  }
  res.json({ ok: true, userId: targetUserId, role, adminsCount: nextAdminCount, maxAdmins: MAX_GROUP_ADMINS });
});

groupsRouter.patch('/:groupId', requireAuth, (req: AuthedRequest, res) => {
  const groupId = String(req.params.groupId);
  const userId = req.user!.id;
  syncExpiredSubscriptions(userId);

  const groupRow = db.prepare('SELECT * FROM groups WHERE id = ?').get(groupId) as
    | {
        id: string;
        name: string;
        description: string;
        icon_url: string;
        cover_url: string;
        wallpaper_url: string;
        theme_id: string;
        bg_color: string;
        emoji: string;
        announcement: string;
        created_by: string;
      }
    | undefined;
  if (!groupRow) {
    res.status(404).json({ error: 'Group not found.' });
    return;
  }

  const member = getMemberRecord(groupId, userId);
  const actorRole = resolveEffectiveGroupRole(member?.role, userId, groupRow.created_by);

  if (!canChangeGroupAppearance(actorRole)) {
    res.status(403).json({ error: 'Only the group owner or admins can edit DP, theme, and group settings.' });
    return;
  }

  const freshUser = db.prepare('SELECT is_premium, premium_expires_at, role FROM users WHERE id = ?').get(userId) as
    | { is_premium: number; premium_expires_at: number | null; role: string }
    | undefined;
  const isPrem = isUserCurrentlyPremium(freshUser);

  const {
    name,
    description,
    iconUrl,
    coverUrl,
    wallpaperUrl,
    themeId,
    bgColor,
    emoji,
    announcement,
  } = req.body as Record<string, string | undefined>;

  if (typeof themeId === 'string' && themeId !== groupRow.theme_id) {
    if (!canUseGroupTheme(themeId, isPrem)) {
      res.status(403).json({ error: 'Selected Group Theme requires VIBE TRIBE Premium Membership.' });
      return;
    }
  }

  const now = Date.now();
  const nextName = typeof name === 'string' && name.trim().length >= 2 ? name.trim().slice(0, 60) : groupRow.name;
  const nextDesc = typeof description === 'string' ? description.trim().slice(0, 240) : groupRow.description;
  const nextIcon = typeof iconUrl === 'string' ? iconUrl.trim().slice(0, 500) : groupRow.icon_url;
  const nextCover = typeof coverUrl === 'string' ? coverUrl.trim().slice(0, 500) : groupRow.cover_url;
  const nextWall = typeof wallpaperUrl === 'string' ? wallpaperUrl.trim().slice(0, 500) : groupRow.wallpaper_url;
  const nextTheme = typeof themeId === 'string' ? themeId.trim() : groupRow.theme_id;
  const nextBg = typeof bgColor === 'string' ? bgColor.trim().slice(0, 30) : groupRow.bg_color;
  const nextEmoji = typeof emoji === 'string' && emoji.trim() ? emoji.trim().slice(0, 8) : groupRow.emoji;
  const nextAnn = typeof announcement === 'string' ? announcement.trim().slice(0, 220) : groupRow.announcement;

  db.prepare(
    `UPDATE groups
     SET name = ?, description = ?, icon_url = ?, cover_url = ?, wallpaper_url = ?,
         theme_id = ?, bg_color = ?, emoji = ?, announcement = ?, updated_at = ?
     WHERE id = ?`
  ).run(nextName, nextDesc, nextIcon, nextCover, nextWall, nextTheme, nextBg, nextEmoji, nextAnn, now, groupId);

  const payload = {
    id: groupId,
    name: nextName,
    description: nextDesc,
    iconUrl: nextIcon,
    coverUrl: nextCover,
    wallpaperUrl: nextWall,
    themeId: nextTheme,
    bgColor: nextBg,
    emoji: nextEmoji,
    announcement: nextAnn,
    updatedAt: now,
  };

  sendToGroupMembers(groupId, 'group:updated', payload);
  res.json({ group: payload });
});

groupsRouter.post('/:groupId/messages', requireAuth, (req: AuthedRequest, res) => {
  const groupId = String(req.params.groupId);
  const user = req.user!;
  syncExpiredSubscriptions(user.id);

  const member = getMemberRecord(groupId, user.id);
  if (!member) {
    res.status(403).json({ error: 'Join this group first to send messages.' });
    return;
  }

  const { text, mediaUrl, mediaType, fileName, replyToId } = req.body as {
    text?: string;
    mediaUrl?: string;
    mediaType?: string;
    fileName?: string;
    replyToId?: string;
  };

  const cleanText = (text || '').trim().slice(0, 6000);
  const cleanMedia = (mediaUrl || '').trim().slice(0, 500);
  if (!cleanText && !cleanMedia) {
    res.status(400).json({ error: 'Type a message or attach media/GIF/emoji.' });
    return;
  }

  const isClientE2ee = isE2eeMessage(cleanText);

  let resolvedReplyId = '';
  let resolvedReplyPreview = '';
  let resolvedReplySender = '';
  if (replyToId && typeof replyToId === 'string') {
    const target = db
      .prepare(
        `SELECT m.id, m.text, m.media_type, m.file_name, u.display_name
         FROM group_messages m
         JOIN users u ON u.id = m.sender_id
         WHERE m.id = ? AND m.group_id = ?`
      )
      .get(replyToId.trim(), groupId) as
      | { id: string; text: string; media_type: string; file_name: string; display_name: string }
      | undefined;
    if (target) {
      resolvedReplyId = target.id;
      const targetPlain = unwrapMessageAtRest(target.text);
      resolvedReplyPreview = isE2eeMessage(targetPlain)
        ? '🔒 Encrypted message'
        : buildReplyPreview({
            text: targetPlain,
            mediaType: target.media_type,
            fileName: target.file_name,
          });
      resolvedReplySender = target.display_name;
    }
  }

  const id = `gmsg_${crypto.randomUUID()}`;
  const now = Date.now();
  const wrapped = wrapMessageAtRest(cleanText);
  db.prepare(
    `INSERT INTO group_messages (
       id, group_id, sender_id, text, media_url, media_type, file_name,
       reply_to_id, reply_preview, reply_sender_name, reactions_json, encrypted, created_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '{}', ?, ?)`
  ).run(
    id,
    groupId,
    user.id,
    wrapped.stored,
    cleanMedia,
    (mediaType || '').slice(0, 30),
    (fileName || '').slice(0, 120),
    resolvedReplyId,
    resolvedReplyPreview,
    resolvedReplySender,
    wrapped.encrypted,
    now
  );

  db.prepare('UPDATE groups SET updated_at = ? WHERE id = ?').run(now, groupId);

  const freshUser = db
    .prepare('SELECT username, display_name, custom_nickname, avatar_url, is_premium, premium_expires_at, role FROM users WHERE id = ?')
    .get(user.id) as {
    username: string;
    display_name: string;
    custom_nickname?: string;
    avatar_url: string;
    is_premium: number;
    premium_expires_at: number | null;
    role: string;
  };

  const message = {
    id,
    groupId,
    senderId: user.id,
    text: cleanText,
    encrypted: isClientE2ee,
    mediaUrl: cleanMedia,
    mediaType: (mediaType || '').slice(0, 30),
    fileName: (fileName || '').slice(0, 120),
    replyTo: resolvedReplyId
      ? { id: resolvedReplyId, text: resolvedReplyPreview, senderName: resolvedReplySender }
      : null,
    reactions: {},
    createdAt: now,
    sender: {
      id: user.id,
      username: freshUser.username,
      displayName: freshUser.display_name,
      customNickname: freshUser.custom_nickname || '',
      avatarUrl: freshUser.avatar_url,
      isPremium: isUserCurrentlyPremium(freshUser),
    },
  };

  sendToGroupMembers(groupId, 'group:message', message);

  const groupMeta = db.prepare('SELECT name FROM groups WHERE id = ?').get(groupId) as { name: string } | undefined;
  const otherMembers = db
    .prepare(
      `SELECT gm.user_id, gm.mute_calls, gm.mute_messages, gm.mute_mentions, gm.dnd_enabled, u.username
       FROM group_members gm
       JOIN users u ON u.id = gm.user_id
       WHERE gm.group_id = ? AND gm.user_id != ?`
    )
    .all(groupId, user.id) as Array<{
    user_id: string;
    mute_calls: number;
    mute_messages: number;
    mute_mentions: number;
    dnd_enabled: number;
    username: string;
  }>;

  const mentionedIds = new Set(
    detectMentionedUserIds(
      cleanText,
      otherMembers.map((m) => ({ userId: m.user_id, username: m.username })),
      user.id
    )
  );

  const cleanPreview = isClientE2ee
    ? maskEncryptedPreview(cleanText)
    : mediaType === 'audio'
      ? buildReplyPreview({ text: cleanText, mediaType: 'audio' })
      : stripVoiceWaveToken(cleanText);
  const notifBody = cleanPreview
    ? cleanPreview.slice(0, 80)
    : `Shared a ${mediaType || 'file'}`;

  for (const m of otherMembers) {
    const prefs = normalizeGroupNotifPrefs(m);
    const isMention = mentionedIds.has(m.user_id);
    if (!shouldSendGroupNotification(prefs, isMention ? 'mention' : 'message')) {
      continue;
    }
    createNotification(
      m.user_id,
      user.id,
      'message',
      isMention
        ? `${groupMeta?.name || 'Group'} · ${freshUser.display_name} mentioned you`
        : `${groupMeta?.name || 'Group'} · ${freshUser.display_name}`,
      notifBody,
      { groupId, chatTab: 'groups', messageId: id }
    );
  }

  res.status(201).json({ message });
});

groupsRouter.post('/:groupId/messages/:messageId/react', requireAuth, (req: AuthedRequest, res) => {
  const groupId = String(req.params.groupId);
  const messageId = String(req.params.messageId);
  const userId = req.user!.id;

  const member = getMemberRecord(groupId, userId);
  if (!member) {
    res.status(403).json({ error: 'Join this group first to react to messages.' });
    return;
  }

  const { emoji } = req.body as { emoji?: string };
  const cleanEmoji = (emoji || '').trim();
  if (!cleanEmoji || cleanEmoji.length > 16) {
    res.status(400).json({ error: 'Valid reaction emoji is required.' });
    return;
  }

  const row = db
    .prepare('SELECT id, sender_id, reactions_json FROM group_messages WHERE id = ? AND group_id = ?')
    .get(messageId, groupId) as { id: string; sender_id: string; reactions_json: string } | undefined;
  if (!row) {
    res.status(404).json({ error: 'Group message not found.' });
    return;
  }

  const updated = toggleReactionMap(parseReactionsMap(row.reactions_json), cleanEmoji, userId);
  db.prepare('UPDATE group_messages SET reactions_json = ? WHERE id = ?').run(JSON.stringify(updated), row.id);

  sendToGroupMembers(groupId, 'group:message_react', {
    groupId,
    messageId: row.id,
    reactions: updated,
  });

  if (
    row.sender_id !== userId &&
    Array.isArray(updated[cleanEmoji]) &&
    updated[cleanEmoji].includes(userId)
  ) {
    const senderMember = getMemberRecord(groupId, row.sender_id);
    if (shouldSendGroupNotification(normalizeGroupNotifPrefs(senderMember), 'message')) {
      const reactor = db.prepare('SELECT display_name FROM users WHERE id = ?').get(userId) as
        | { display_name: string }
        | undefined;
      const grp = db.prepare('SELECT name FROM groups WHERE id = ?').get(groupId) as
        | { name: string }
        | undefined;
      createNotification(
        row.sender_id,
        userId,
        'message',
        `${grp?.name || 'Group'} · ${reactor?.display_name || 'Someone'} reacted ${cleanEmoji}`,
        'Reacted to your group message',
        { groupId, chatTab: 'groups', messageId: row.id }
      );
    }
  }

  res.json({ messageId: row.id, reactions: updated });
});

groupsRouter.delete('/:groupId/messages/:messageId', requireAuth, (req: AuthedRequest, res) => {
  const groupId = String(req.params.groupId);
  const messageId = String(req.params.messageId);
  const userId = req.user!.id;

  const groupRow = db.prepare('SELECT created_by FROM groups WHERE id = ?').get(groupId) as
    | { created_by: string }
    | undefined;
  const row = db
    .prepare('SELECT id, sender_id FROM group_messages WHERE id = ? AND group_id = ?')
    .get(messageId, groupId) as { id: string; sender_id: string } | undefined;
  if (!row) {
    res.status(404).json({ error: 'Group message not found.' });
    return;
  }
  const actorMember = getMemberRecord(groupId, userId);
  const actorRole = resolveEffectiveGroupRole(actorMember?.role, userId, groupRow?.created_by);
  if (row.sender_id !== userId && actorRole !== 'owner' && actorRole !== 'admin') {
    res.status(403).json({ error: 'Only the sender, group admin, or owner can delete this message.' });
    return;
  }

  db.prepare('DELETE FROM group_messages WHERE id = ?').run(row.id);
  sendToGroupMembers(groupId, 'group:message_delete', {
    groupId,
    messageId: row.id,
  });

  res.json({ ok: true, deletedId: row.id });
});
