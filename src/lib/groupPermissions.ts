export const MAX_GROUP_ADMINS = 8;

export type GroupRole = 'owner' | 'admin' | 'member';

export interface GroupNotificationPrefs {
  muteCalls: boolean;
  muteMessages: boolean;
  muteMentions: boolean;
  dndEnabled: boolean;
}

export const DEFAULT_GROUP_NOTIF_PREFS: GroupNotificationPrefs = {
  muteCalls: false,
  muteMessages: false,
  muteMentions: false,
  dndEnabled: false,
};

export function resolveEffectiveGroupRole(
  memberRole: string | null | undefined,
  userId: string,
  groupCreatedBy: string | null | undefined
): GroupRole | null {
  if (!memberRole) return null;
  if (memberRole === 'owner' || (groupCreatedBy && userId === groupCreatedBy)) {
    return 'owner';
  }
  if (memberRole === 'admin') return 'admin';
  return 'member';
}

export function canAddGroupMembers(role: GroupRole | string | null | undefined): boolean {
  return role === 'owner' || role === 'admin';
}

export function canChangeGroupAppearance(role: GroupRole | string | null | undefined): boolean {
  return role === 'owner' || role === 'admin';
}

export function canDeleteGroup(role: GroupRole | string | null | undefined): boolean {
  return role === 'owner';
}

export function canManageGroupAdmins(role: GroupRole | string | null | undefined): boolean {
  return role === 'owner';
}

export function canResetGroupInviteLink(role: GroupRole | string | null | undefined): boolean {
  return role === 'owner';
}

export function canRemoveGroupMember(input: {
  actorRole: GroupRole | null;
  actorId: string;
  targetRole: GroupRole;
  targetId: string;
}): boolean {
  const { actorRole, actorId, targetRole, targetId } = input;
  if (!actorRole) return false;
  // Members and admins can always leave themselves; owner deletes the group instead of self-removing.
  if (actorId === targetId) {
    return actorRole !== 'owner';
  }
  if (actorRole === 'owner') {
    return targetRole !== 'owner';
  }
  if (actorRole === 'admin') {
    return targetRole === 'member';
  }
  return false;
}

export function canPromoteToAdmin(
  actorRole: GroupRole | null,
  currentAdminCount: number
): { allowed: boolean; reason?: string } {
  if (actorRole !== 'owner') {
    return { allowed: false, reason: 'Only the group owner can assign or remove admins.' };
  }
  if (currentAdminCount >= MAX_GROUP_ADMINS) {
    return {
      allowed: false,
      reason: `Maximum ${MAX_GROUP_ADMINS} admins allowed per group.`,
    };
  }
  return { allowed: true };
}

export function generateGroupInviteCode(randomHex: string): string {
  const cleaned = randomHex.replace(/[^a-zA-Z0-9]/g, '').toLowerCase();
  return `vt${cleaned.slice(0, 12)}`;
}

export function buildGroupInviteUrl(origin: string, inviteCode: string): string {
  const safeOrigin = (origin || '').replace(/\/+$/, '');
  const code = encodeURIComponent((inviteCode || '').trim());
  if (!code) return '';
  return `${safeOrigin}/?groupInvite=${code}`;
}

export function buildWhatsAppGroupShareUrl(groupName: string, inviteUrl: string): string {
  const text = `Join "${(groupName || 'VIBE TRIBE Group').trim()}" on VIBE TRIBE: ${inviteUrl}`;
  return `https://wa.me/?text=${encodeURIComponent(text)}`;
}

export function detectMentionedUserIds(
  text: string,
  members: Array<{ userId: string; username: string }>,
  excludeUserId?: string
): string[] {
  if (!text) return [];
  const matches = text.match(/@([a-zA-Z0-9._]{2,32})/g);
  if (!matches || matches.length === 0) return [];
  const mentionedHandles = new Set(matches.map((m) => m.slice(1).toLowerCase()));
  const out = new Set<string>();
  for (const m of members) {
    if (excludeUserId && m.userId === excludeUserId) continue;
    if (mentionedHandles.has((m.username || '').toLowerCase())) {
      out.add(m.userId);
    }
  }
  return Array.from(out);
}

export function shouldSendGroupNotification(
  prefs: Partial<GroupNotificationPrefs> | null | undefined,
  kind: 'message' | 'mention' | 'call'
): boolean {
  if (!prefs) return true;
  if (prefs.dndEnabled) return false;
  if (kind === 'call') return !prefs.muteCalls;
  if (kind === 'mention') return !prefs.muteMentions;
  return !prefs.muteMessages;
}

export function normalizeGroupNotifPrefs(row: {
  mute_calls?: number | boolean | null;
  mute_messages?: number | boolean | null;
  mute_mentions?: number | boolean | null;
  dnd_enabled?: number | boolean | null;
} | null | undefined): GroupNotificationPrefs {
  if (!row) return { ...DEFAULT_GROUP_NOTIF_PREFS };
  return {
    muteCalls: Boolean(row.mute_calls),
    muteMessages: Boolean(row.mute_messages),
    muteMentions: Boolean(row.mute_mentions),
    dndEnabled: Boolean(row.dnd_enabled),
  };
}
