import { useState } from 'react';
import {
  BellOff,
  Check,
  Copy,
  Crown,
  Link2,
  LogOut,
  PhoneOff,
  RefreshCw,
  Share2,
  Shield,
  ShieldOff,
  Trash2,
  UserMinus,
  UserPlus,
  AtSign,
  Moon,
} from 'lucide-react';
import type { GroupChat, GroupMember, GroupNotificationPrefs } from '../types/vibe';
import {
  DEFAULT_GROUP_NOTIF_PREFS,
  MAX_GROUP_ADMINS,
  buildGroupInviteUrl,
  buildWhatsAppGroupShareUrl,
  canAddGroupMembers,
  canDeleteGroup,
  canManageGroupAdmins,
  canPromoteToAdmin,
  canRemoveGroupMember,
  canResetGroupInviteLink,
} from '../lib/groupPermissions';
import { Avatar } from './Avatar';
import { VerifiedBlueBadge } from './VerifiedBlueBadge';

interface GroupManagementSectionsProps {
  group: GroupChat;
  members: GroupMember[];
  currentUserId: string;
  addMemberHandle: string;
  onChangeAddMemberHandle: (val: string) => void;
  onAddMember: (e: React.FormEvent) => void;
  onRemoveMember: (targetUserId: string, displayName: string) => Promise<void>;
  onChangeMemberRole: (targetUserId: string, role: 'admin' | 'member') => Promise<void>;
  onUpdateNotifications: (next: Partial<GroupNotificationPrefs>) => Promise<void>;
  onResetInviteLink: () => Promise<void>;
  onLeaveGroup: () => Promise<void>;
  onDeleteGroup: () => Promise<void>;
  onNotify: (msg: string) => void;
}

export function GroupManagementSections({
  group,
  members,
  currentUserId,
  addMemberHandle,
  onChangeAddMemberHandle,
  onAddMember,
  onRemoveMember,
  onChangeMemberRole,
  onUpdateNotifications,
  onResetInviteLink,
  onLeaveGroup,
  onDeleteGroup,
  onNotify,
}: GroupManagementSectionsProps) {
  const [copiedInvite, setCopiedInvite] = useState(false);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [confirmLeaveOpen, setConfirmLeaveOpen] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);

  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://vibetribeofficial.in';
  const inviteUrl = group.inviteCode ? buildGroupInviteUrl(origin, group.inviteCode) : '';
  const waShareUrl = inviteUrl ? buildWhatsAppGroupShareUrl(group.name, inviteUrl) : '';
  const prefs: GroupNotificationPrefs = group.notifications || DEFAULT_GROUP_NOTIF_PREFS;
  const adminsCount = members.filter((m) => m.role === 'admin').length;
  const maxAdmins = group.maxAdmins || MAX_GROUP_ADMINS;
  const actorRole = group.myRole;

  async function handleCopyLink(channel?: 'instagram') {
    if (!inviteUrl) return;
    try {
      await navigator.clipboard.writeText(inviteUrl);
      setCopiedInvite(true);
      window.setTimeout(() => setCopiedInvite(false), 1800);
      if (channel === 'instagram') {
        onNotify('Group link copied! Paste it in your Instagram Bio, Story link sticker, or DM.');
      } else {
        onNotify('Group invite link copied!');
      }
    } catch {
      onNotify(inviteUrl);
    }
  }

  async function runBusy(key: string, fn: () => Promise<void>) {
    setBusyAction(key);
    try {
      await fn();
    } finally {
      setBusyAction(null);
    }
  }

  return (
    <div className="space-y-4">
      {/* Group Invite Link Card (WhatsApp & Instagram ready) */}
      {inviteUrl && (
        <div
          data-testid="group-invite-card"
          className="p-3 rounded-2xl bg-[#0B0918] border border-white/10 space-y-2.5"
        >
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-semibold text-white flex items-center gap-1.5">
              <Link2 className="w-3.5 h-3.5 text-pink-300" />
              Group Invite Link
            </p>
            {canResetGroupInviteLink(actorRole) && (
              <button
                type="button"
                disabled={busyAction === 'reset-invite'}
                onClick={() => runBusy('reset-invite', onResetInviteLink)}
                className="text-[11px] font-medium text-slate-300 hover:text-white flex items-center gap-1 disabled:opacity-50"
              >
                <RefreshCw className={`w-3 h-3 ${busyAction === 'reset-invite' ? 'animate-spin' : ''}`} />
                Reset
              </button>
            )}
          </div>
          <p className="text-[11px] text-slate-300 bg-white/5 border border-white/10 rounded-xl px-2.5 py-2 truncate select-all">
            {inviteUrl}
          </p>
          <div className="grid grid-cols-3 gap-2">
            <button
              type="button"
              onClick={() => handleCopyLink()}
              className="min-h-[36px] px-2 rounded-xl bg-white/10 hover:bg-white/15 text-[11px] font-semibold text-white flex items-center justify-center gap-1"
            >
              {copiedInvite ? <Check className="w-3.5 h-3.5 text-emerald-300" /> : <Copy className="w-3.5 h-3.5" />}
              {copiedInvite ? 'Copied' : 'Copy'}
            </button>
            <a
              href={waShareUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="min-h-[36px] px-2 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/35 text-[11px] font-semibold text-emerald-200 flex items-center justify-center gap-1"
            >
              <Share2 className="w-3.5 h-3.5" />
              WhatsApp
            </a>
            <button
              type="button"
              onClick={() => handleCopyLink('instagram')}
              className="min-h-[36px] px-2 rounded-xl bg-pink-500/20 hover:bg-pink-500/30 border border-pink-400/35 text-[11px] font-semibold text-pink-200 flex items-center justify-center gap-1"
            >
              <Share2 className="w-3.5 h-3.5" />
              Instagram
            </button>
          </div>
        </div>
      )}

      {/* Per-Group Mute & DND Notification Controls */}
      <div
        data-testid="group-notif-controls"
        className="p-3 rounded-2xl bg-[#0B0918] border border-white/10 space-y-2.5"
      >
        <div className="flex items-center justify-between gap-2">
          <p className="text-xs font-semibold text-white flex items-center gap-1.5">
            <BellOff className="w-3.5 h-3.5 text-violet-300" />
            Notifications &amp; DND
          </p>
          {prefs.dndEnabled && (
            <span className="text-[10px] font-semibold text-amber-300">
              DND active (all silenced)
            </span>
          )}
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          {(
            [
              { key: 'muteMessages', label: 'Mute Messages', icon: BellOff, value: prefs.muteMessages },
              { key: 'muteCalls', label: 'Mute Calls', icon: PhoneOff, value: prefs.muteCalls },
              { key: 'muteMentions', label: 'Mute Mentions', icon: AtSign, value: prefs.muteMentions },
              { key: 'dndEnabled', label: 'DND Mode', icon: Moon, value: prefs.dndEnabled },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.key}
                type="button"
                aria-pressed={item.value}
                data-testid={`group-toggle-${item.key}`}
                onClick={() => runBusy(item.key, () => onUpdateNotifications({ [item.key]: !item.value }))}
                className={`min-h-[40px] px-2.5 py-2 rounded-xl border text-[11px] font-semibold flex items-center justify-center gap-1.5 transition-colors ${
                  item.value
                    ? item.key === 'dndEnabled'
                      ? 'bg-amber-500/25 border-amber-400/50 text-amber-100'
                      : 'bg-violet-500/25 border-violet-400/50 text-violet-100'
                    : 'bg-white/5 border-white/10 text-slate-300 hover:bg-white/10'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Members & Role Management (Unlimited Members, Up to 8 Admins) */}
      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs font-semibold text-white">
            Members ({members.length}) · <span className="text-slate-400 font-normal">Unlimited</span>
          </p>
          <span
            data-testid="group-admins-counter"
            className="text-[11px] font-semibold text-amber-200 tabular-nums"
          >
            Admins {adminsCount}/{maxAdmins}
          </span>
        </div>

        {canAddGroupMembers(actorRole) && (
          <form onSubmit={onAddMember} className="flex gap-2">
            <input
              type="text"
              value={addMemberHandle}
              onChange={(e) => onChangeAddMemberHandle(e.target.value)}
              placeholder="Add unlimited members by @username..."
              className="flex-1 h-9 px-3 rounded-xl bg-[#0B0918] border border-white/10 text-xs text-white"
            />
            <button
              type="submit"
              className="h-9 px-3 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-semibold text-white flex items-center gap-1 shrink-0"
            >
              <UserPlus className="w-3.5 h-3.5" /> Add
            </button>
          </form>
        )}

        <div className="space-y-1.5 max-h-56 overflow-y-auto pr-0.5">
          {members.map((gm) => {
            const isSelf = gm.userId === currentUserId;
            const canRemove = canRemoveGroupMember({
              actorRole,
              actorId: currentUserId,
              targetRole: gm.role,
              targetId: gm.userId,
            });
            const canEditRole = canManageGroupAdmins(actorRole) && gm.role !== 'owner' && !isSelf;
            const promoteCheck = canPromoteToAdmin(actorRole, adminsCount);
            return (
              <div
                key={gm.userId}
                className="px-2.5 py-2 rounded-xl bg-[#0B0918] border border-white/10 flex items-center justify-between gap-2 text-xs"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <Avatar src={gm.avatarUrl} name={gm.displayName} size="xs" />
                  <div className="min-w-0">
                    <p className="font-medium text-white truncate flex items-center gap-1">
                      <span className="truncate">{gm.customNickname || gm.displayName}</span>
                      {gm.isPremium && <VerifiedBlueBadge size="xs" />}
                      {isSelf && <span className="text-[10px] text-slate-400">(You)</span>}
                    </p>
                    <p className="text-[10px] text-slate-400 truncate flex items-center gap-1">
                      @{gm.username}
                      {gm.role === 'owner' && (
                        <span className="inline-flex items-center gap-0.5 text-amber-300 font-semibold">
                          · <Crown className="w-2.5 h-2.5" /> Owner
                        </span>
                      )}
                      {gm.role === 'admin' && (
                        <span className="inline-flex items-center gap-0.5 text-violet-300 font-semibold">
                          · <Shield className="w-2.5 h-2.5" /> Admin
                        </span>
                      )}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  {canEditRole && (
                    <button
                      type="button"
                      disabled={busyAction === `role-${gm.userId}` || (gm.role === 'member' && !promoteCheck.allowed)}
                      title={
                        gm.role === 'admin'
                          ? 'Demote admin to member'
                          : promoteCheck.allowed
                            ? 'Promote to Admin'
                            : promoteCheck.reason
                      }
                      aria-label={gm.role === 'admin' ? `Remove admin ${gm.displayName}` : `Make ${gm.displayName} admin`}
                      onClick={() =>
                        runBusy(`role-${gm.userId}`, () =>
                          onChangeMemberRole(gm.userId, gm.role === 'admin' ? 'member' : 'admin')
                        )
                      }
                      className={`h-7 px-2 rounded-lg text-[10px] font-semibold flex items-center gap-1 border disabled:opacity-40 ${
                        gm.role === 'admin'
                          ? 'bg-amber-500/15 border-amber-400/35 text-amber-200 hover:bg-amber-500/25'
                          : 'bg-violet-500/15 border-violet-400/35 text-violet-200 hover:bg-violet-500/25'
                      }`}
                    >
                      {gm.role === 'admin' ? <ShieldOff className="w-3 h-3" /> : <Shield className="w-3 h-3" />}
                      <span className="hidden sm:inline">{gm.role === 'admin' ? 'Demote' : 'Admin'}</span>
                    </button>
                  )}
                  {canRemove && !isSelf && (
                    <button
                      type="button"
                      disabled={busyAction === `rm-${gm.userId}`}
                      aria-label={`Remove ${gm.displayName} from group`}
                      onClick={() =>
                        runBusy(`rm-${gm.userId}`, () => onRemoveMember(gm.userId, gm.displayName))
                      }
                      className="h-7 px-2 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 border border-rose-400/35 text-rose-200 text-[10px] font-semibold flex items-center gap-1 disabled:opacity-40"
                    >
                      <UserMinus className="w-3 h-3" />
                      <span className="hidden sm:inline">Remove</span>
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Danger Zone: Leave Group (Members/Admins) or Delete Group (Owner Only) */}
      <div className="pt-2 border-t border-white/10 flex flex-wrap items-center gap-2">
        {actorRole && actorRole !== 'owner' && !confirmLeaveOpen && (
          <button
            type="button"
            onClick={() => setConfirmLeaveOpen(true)}
            className="min-h-[38px] px-3.5 rounded-xl bg-white/5 hover:bg-rose-500/20 border border-white/15 hover:border-rose-400/40 text-xs font-semibold text-rose-200 flex items-center gap-1.5"
          >
            <LogOut className="w-3.5 h-3.5" />
            Leave Group
          </button>
        )}
        {confirmLeaveOpen && (
          <div className="w-full p-2.5 rounded-xl bg-rose-500/15 border border-rose-400/35 flex items-center justify-between gap-2 text-xs">
            <span className="text-rose-100 font-medium">Leave this group?</span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setConfirmLeaveOpen(false)}
                className="px-2.5 py-1 rounded-lg bg-white/10 text-white"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busyAction === 'leave'}
                onClick={() => runBusy('leave', onLeaveGroup)}
                className="px-2.5 py-1 rounded-lg bg-rose-600 text-white font-semibold"
              >
                Confirm Leave
              </button>
            </div>
          </div>
        )}

        {canDeleteGroup(actorRole) && !confirmDeleteOpen && (
          <button
            type="button"
            data-testid="delete-group-btn"
            onClick={() => setConfirmDeleteOpen(true)}
            className="min-h-[38px] px-3.5 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-400/35 text-xs font-semibold text-rose-200 flex items-center gap-1.5"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Delete Group
          </button>
        )}
        {confirmDeleteOpen && (
          <div className="w-full p-3 rounded-xl bg-rose-500/15 border border-rose-400/40 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="text-rose-100 font-semibold">
              Permanently delete &ldquo;{group.name}&rdquo; for all members?
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setConfirmDeleteOpen(false)}
                className="px-3 py-1.5 rounded-lg bg-white/10 text-white font-medium"
              >
                Cancel
              </button>
              <button
                type="button"
                data-testid="confirm-delete-group-btn"
                disabled={busyAction === 'delete-group'}
                onClick={() => runBusy('delete-group', onDeleteGroup)}
                className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-bold"
              >
                {busyAction === 'delete-group' ? 'Deleting...' : 'Delete Permanently'}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
