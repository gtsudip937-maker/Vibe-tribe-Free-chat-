import { useState } from 'react';
import { Check, Copy, Link2, Share2, Users, X } from 'lucide-react';
import { buildGroupInviteUrl, buildWhatsAppGroupShareUrl } from '../lib/groupPermissions';

interface GroupShareLinkModalProps {
  open: boolean;
  groupName: string;
  inviteCode: string;
  onClose: () => void;
  onNotify: (msg: string) => void;
}

export function GroupShareLinkModal({
  open,
  groupName,
  inviteCode,
  onClose,
  onNotify,
}: GroupShareLinkModalProps) {
  const [copied, setCopied] = useState(false);
  if (!open || !inviteCode) return null;

  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://vibetribeofficial.in';
  const inviteUrl = buildGroupInviteUrl(origin, inviteCode);
  const waUrl = buildWhatsAppGroupShareUrl(groupName, inviteUrl);

  async function copy(target?: 'instagram') {
    try {
      await navigator.clipboard.writeText(inviteUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
      onNotify(
        target === 'instagram'
          ? 'Group link copied! Paste it in your Instagram Bio, Story, or DM.'
          : 'Group invite link copied!'
      );
    } catch {
      onNotify(inviteUrl);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Share group invite link"
      data-testid="group-share-modal"
      className="fixed inset-0 z-[75] flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-sm rounded-3xl bg-[#131026] border border-white/15 p-5 text-white space-y-4 shadow-2xl">
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-10 h-10 rounded-2xl bg-gradient-to-br from-[#8B5CF6] to-[#EC4899] flex items-center justify-center shrink-0">
              <Link2 className="w-5 h-5 text-white" />
            </span>
            <div className="min-w-0">
              <h3 className="font-display text-sm font-bold truncate">{groupName}</h3>
              <p className="text-[11px] text-slate-300">Share this link on WhatsApp or Instagram</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close invite share dialog"
            className="p-1.5 rounded-lg bg-white/5 hover:bg-white/15 text-slate-300"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="text-xs text-slate-200 bg-[#0B0918] border border-white/10 rounded-xl px-3 py-2.5 truncate select-all">
          {inviteUrl}
        </p>

        <div className="space-y-2">
          <button
            type="button"
            onClick={() => copy()}
            className="w-full min-h-[42px] rounded-xl bg-white/10 hover:bg-white/15 text-xs font-semibold text-white flex items-center justify-center gap-2"
          >
            {copied ? <Check className="w-4 h-4 text-emerald-300" /> : <Copy className="w-4 h-4" />}
            {copied ? 'Link Copied' : 'Copy Invite Link'}
          </button>
          <div className="grid grid-cols-2 gap-2">
            <a
              href={waUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="min-h-[42px] rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/35 text-xs font-semibold text-emerald-200 flex items-center justify-center gap-1.5"
            >
              <Share2 className="w-4 h-4" />
              WhatsApp
            </a>
            <button
              type="button"
              onClick={() => copy('instagram')}
              className="min-h-[42px] rounded-xl bg-pink-500/20 hover:bg-pink-500/30 border border-pink-400/35 text-xs font-semibold text-pink-200 flex items-center justify-center gap-1.5"
            >
              <Share2 className="w-4 h-4" />
              Instagram
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

interface GroupInviteJoinPreviewProps {
  group: {
    id: string;
    name: string;
    description: string;
    iconUrl: string;
    emoji: string;
    membersCount: number;
    alreadyMember: boolean;
  } | null;
  joining: boolean;
  onJoin: () => void;
  onClose: () => void;
}

export function GroupInviteJoinModal({
  group,
  joining,
  onJoin,
  onClose,
}: GroupInviteJoinPreviewProps) {
  if (!group) return null;
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Join group via invite link"
      data-testid="group-invite-join-modal"
      className="fixed inset-0 z-[80] flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-sm rounded-3xl bg-[#131026] border border-white/15 p-5 text-white text-center space-y-4 shadow-2xl">
        <div className="flex justify-center">
          {group.iconUrl ? (
            <img
              src={group.iconUrl}
              alt={group.name}
              className="w-16 h-16 rounded-full object-cover border-2 border-violet-400/50"
            />
          ) : (
            <span className="w-16 h-16 rounded-full bg-gradient-to-br from-[#8B5CF6] to-[#EC4899] flex items-center justify-center text-3xl">
              {group.emoji || '💬'}
            </span>
          )}
        </div>
        <div className="space-y-1">
          <h3 className="font-display text-base font-bold">{group.name}</h3>
          <p className="text-xs text-slate-300 flex items-center justify-center gap-1">
            <Users className="w-3.5 h-3.5 text-violet-300" />
            {group.membersCount} members · Unlimited group
          </p>
          {group.description && (
            <p className="text-xs text-slate-400 pt-1">{group.description}</p>
          )}
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 min-h-[42px] rounded-xl bg-white/10 hover:bg-white/15 text-xs font-semibold text-white"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={joining}
            onClick={onJoin}
            className="flex-1 min-h-[42px] rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-xs font-bold text-white disabled:opacity-50"
          >
            {group.alreadyMember ? 'Open Group' : joining ? 'Joining...' : 'Join Group'}
          </button>
        </div>
      </div>
    </div>
  );
}
