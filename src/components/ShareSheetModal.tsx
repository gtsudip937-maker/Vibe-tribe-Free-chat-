import { useEffect, useState } from 'react';
import {
  Search,
  Send,
  X,
  Check,
  Share2,
  PlusCircle,
  Users,
  Download,
  MessagesSquare,
} from 'lucide-react';
import type { FeedPost, GroupChat, ShareTargetUser, UserProfile } from '../types/vibe';
import { apiFetch, triggerDeviceDownload } from '../utils/api';
import { Avatar } from './Avatar';
import { VerifiedBlueBadge } from './VerifiedBlueBadge';

interface ShareSheetModalProps {
  post: FeedPost | null;
  currentUser: UserProfile | null;
  onClose: () => void;
  onNotify: (msg: string) => void;
  onRequireAuth: () => void;
  onSharedSuccess: (postId: string, newCount: number) => void;
  onRepostToStory: (post: FeedPost) => Promise<void>;
  onOpenChatWithUser?: (userId: string) => void;
}

const RELATION_LABELS: Record<ShareTargetUser['relation'], string> = {
  mutual: 'Mutual',
  friend: 'Connected',
  following: 'Following',
  follower: 'Follows you',
  suggested: 'Tribe',
};

export function ShareSheetModal({
  post,
  currentUser,
  onClose,
  onNotify,
  onRequireAuth,
  onSharedSuccess,
  onRepostToStory,
  onOpenChatWithUser,
}: ShareSheetModalProps) {
  const [query, setQuery] = useState('');
  const [recipientTab, setRecipientTab] = useState<'people' | 'groups'>('people');
  const [targets, setTargets] = useState<ShareTargetUser[]>([]);
  const [groups, setGroups] = useState<GroupChat[]>([]);
  const [loading, setLoading] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [selectedGroupIds, setSelectedGroupIds] = useState<string[]>([]);
  const [note, setNote] = useState('');
  const [sending, setSending] = useState(false);
  const [repostingStory, setRepostingStory] = useState(false);

  useEffect(() => {
    if (!post) return;
    setSelectedIds([]);
    setSelectedGroupIds([]);
    setNote('');
    setQuery('');
    setRecipientTab('people');
  }, [post?.id]);

  useEffect(() => {
    if (!post) return;
    let active = true;
    setLoading(true);
    const timer = window.setTimeout(() => {
      apiFetch<{ targets: ShareTargetUser[] }>(
        `/api/social/share-targets?q=${encodeURIComponent(query.trim())}&dmOnly=1`
      )
        .then((res) => {
          if (active) setTargets(res.targets);
        })
        .catch(() => {
          if (active) setTargets([]);
        })
        .finally(() => {
          if (active) setLoading(false);
        });
    }, 150);

    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [post?.id, query]);

  useEffect(() => {
    if (!post || !currentUser) {
      setGroups([]);
      return;
    }
    apiFetch<{ groups: GroupChat[] }>('/api/groups')
      .then((res) => setGroups((res.groups || []).filter((g) => Boolean(g.myRole))))
      .catch(() => setGroups([]));
  }, [post?.id, currentUser?.id]);

  if (!post) return null;

  const kindLabel = post.isReel || post.mediaType === 'video' ? 'Reel' : 'Post';
  const totalSelectedCount = selectedIds.length + selectedGroupIds.length;

  function toggleTarget(userId: string) {
    setSelectedIds((prev) =>
      prev.includes(userId) ? prev.filter((id) => id !== userId) : [...prev, userId]
    );
  }

  function toggleGroup(groupId: string) {
    setSelectedGroupIds((prev) =>
      prev.includes(groupId) ? prev.filter((id) => id !== groupId) : [...prev, groupId]
    );
  }

  async function bumpShareCount() {
    try {
      const res = await apiFetch<{ sharesCount: number }>(`/api/social/posts/${post!.id}/share`, {
        method: 'POST',
      });
      onSharedSuccess(post!.id, res.sharesCount);
    } catch {
      // Ignore counter update failure
    }
  }

  // App-to-app direct share: sends actual media + caption directly inside DM / Group chat with ZERO URL links
  async function handleSendToSelected() {
    if (!currentUser) {
      onRequireAuth();
      return;
    }
    if (totalSelectedCount === 0) return;
    setSending(true);
    try {
      const cleanCaption = (post!.caption || '').trim().slice(0, 180);
      const noteLine = note.trim();
      const messageText = [cleanCaption, noteLine].filter(Boolean).join('\n') || `Shared ${kindLabel} by @${post!.author.username}`;

      for (const peerId of selectedIds) {
        await apiFetch(`/api/chat/messages/${peerId}`, {
          method: 'POST',
          body: JSON.stringify({
            text: messageText,
            mediaUrl: post!.mediaUrl || '',
            mediaType: post!.mediaUrl ? post!.mediaType : '',
            fileName: `shared-post:${post!.id}:${post!.author.username}`,
          }),
        });
      }

      for (const groupId of selectedGroupIds) {
        await apiFetch(`/api/groups/${groupId}/messages`, {
          method: 'POST',
          body: JSON.stringify({
            text: messageText,
            mediaUrl: post!.mediaUrl || '',
            mediaType: post!.mediaUrl ? post!.mediaType : '',
            fileName: `shared-post:${post!.id}:${post!.author.username}`,
          }),
        });
      }

      await bumpShareCount();
      const firstId = selectedIds[0];
      onNotify(
        totalSelectedCount === 1
          ? `${kindLabel} sent directly in app!`
          : `${kindLabel} sent directly to ${totalSelectedCount} chats!`
      );
      onClose();
      if (selectedIds.length === 1 && selectedGroupIds.length === 0 && onOpenChatWithUser) {
        onOpenChatWithUser(firstId);
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to send to chat');
    } finally {
      setSending(false);
    }
  }

  async function handleDownloadMedia() {
    if (!post?.mediaUrl) {
      onNotify('This post has text only.');
      return;
    }
    await bumpShareCount();
    try {
      const ext = post.mediaType === 'video' ? 'mp4' : 'jpg';
      await triggerDeviceDownload(
        post.mediaUrl,
        `vibetribe-${post.author.username}-${post.id.slice(-6)}.${ext}`
      );
      onNotify('Media file saved directly to your device.');
      onClose();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to save media file.');
    }
  }

  async function handleDirectFileShare() {
    await bumpShareCount();
    const cleanText = (post!.caption || '').trim() || `${kindLabel} by @${post!.author.username}`;

    if (post?.mediaUrl) {
      try {
        const resp = await fetch(post.mediaUrl);
        const blob = await resp.blob();
        const ext = post.mediaType === 'video' ? 'mp4' : 'jpg';
        const file = new File(
          [blob],
          `vibetribe-${post.author.username}-${post.id.slice(-6)}.${ext}`,
          { type: blob.type || (post.mediaType === 'video' ? 'video/mp4' : 'image/jpeg') }
        );

        if (navigator.share && navigator.canShare?.({ files: [file] })) {
          await navigator.share({
            files: [file],
            title: `@${post.author.username} · VIBE TRIBE`,
            text: cleanText,
          });
          onClose();
          return;
        }
      } catch (err) {
        if ((err as Error)?.name === 'AbortError') return;
      }

      // Desktop / browsers without file Web Share: save actual media file directly (never send a link)
      try {
        const ext = post.mediaType === 'video' ? 'mp4' : 'jpg';
        await triggerDeviceDownload(
          post.mediaUrl,
          `vibetribe-${post.author.username}-${post.id.slice(-6)}.${ext}`
        );
        onNotify('Uploaded file downloaded directly — ready to share anywhere without a link!');
      } catch {
        onNotify('Unable to export media file.');
      }
      onClose();
      return;
    }

    // Text-only post: share text directly without URL
    try {
      if (navigator.share) {
        await navigator.share({
          title: `@${post!.author.username} · VIBE TRIBE`,
          text: cleanText,
        });
        onClose();
        return;
      }
      await navigator.clipboard.writeText(cleanText);
      onNotify('Post text copied directly (no link).');
    } catch {
      onNotify(cleanText);
    }
    onClose();
  }

  async function handleStoryRepost() {
    if (!currentUser) {
      onRequireAuth();
      return;
    }
    if (!post!.mediaUrl) {
      onNotify('Only photo or video posts can be added to your Story.');
      return;
    }
    setRepostingStory(true);
    try {
      await onRepostToStory(post!);
      await bumpShareCount();
      onClose();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not add to Story');
    } finally {
      setRepostingStory(false);
    }
  }

  const filteredGroups = groups.filter((g) => {
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return g.name.toLowerCase().includes(q) || (g.description || '').toLowerCase().includes(q);
  });

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Share post or reel"
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-sm sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl bg-[#15112B] border border-white/15 text-white shadow-2xl overflow-hidden flex flex-col max-h-[88vh]">
        {/* Grabber & Header */}
        <div className="pt-2.5 pb-2.5 px-4 border-b border-white/10 space-y-2.5">
          <div className="w-10 h-1 rounded-full bg-white/20 mx-auto sm:hidden" />
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="font-display text-base font-bold text-white">
                Share {kindLabel}
              </h3>
              <p className="text-[11px] text-slate-400">
                Direct media sharing — sends the uploaded {kindLabel.toLowerCase()} itself, never a link
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close share sheet"
              className="w-9 h-9 rounded-full hover:bg-white/10 text-slate-300 flex items-center justify-center"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-[#0B0918] border border-white/10 text-xs font-semibold">
            <button
              type="button"
              onClick={() => setRecipientTab('people')}
              className={`h-8 rounded-lg flex items-center justify-center gap-1.5 transition-colors ${
                recipientTab === 'people'
                  ? 'bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-white'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              <Users className="w-3.5 h-3.5" />
              Direct Chats ({selectedIds.length})
            </button>
            <button
              type="button"
              onClick={() => setRecipientTab('groups')}
              className={`h-8 rounded-lg flex items-center justify-center gap-1.5 transition-colors ${
                recipientTab === 'groups'
                  ? 'bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-white'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              <MessagesSquare className="w-3.5 h-3.5" />
              Group Chats ({selectedGroupIds.length})
            </button>
          </div>

          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={recipientTab === 'people' ? 'Search @username or name...' : 'Search joined groups...'}
              aria-label="Search recipient to share"
              className="w-full h-10 pl-10 pr-4 rounded-2xl bg-[#0B0918] border border-white/10 focus:border-violet-400 text-xs text-white placeholder:text-slate-400 outline-none"
            />
          </div>
        </div>

        {/* People OR Groups Grid */}
        <div className="flex-1 overflow-y-auto p-4 space-y-3">
          {recipientTab === 'people' ? (
            <>
              <div className="flex items-center justify-between text-[11px] text-slate-400">
                <span className="flex items-center gap-1 font-medium text-violet-300">
                  <Users className="w-3.5 h-3.5" />
                  {query.trim() ? 'Search Results' : 'Following & Followers'}
                </span>
                {totalSelectedCount > 0 && (
                  <span className="text-pink-300 font-semibold">{totalSelectedCount} selected</span>
                )}
              </div>

              {loading ? (
                <p className="text-xs text-slate-400 text-center py-6">Finding people...</p>
              ) : targets.length === 0 ? (
                <p className="text-xs text-slate-400 text-center py-6">
                  No matching @username found. Try another handle.
                </p>
              ) : (
                <div className="grid grid-cols-3 gap-x-3 gap-y-4">
                  {targets.map((person) => {
                    const isSelected = selectedIds.includes(person.id);
                    return (
                      <button
                        key={person.id}
                        type="button"
                        onClick={() => toggleTarget(person.id)}
                        className="flex flex-col items-center gap-1.5 group text-center"
                      >
                        <div
                          className={`relative rounded-full p-[2.5px] transition-all ${
                            isSelected
                              ? 'bg-gradient-to-tr from-[#8B5CF6] to-[#EC4899] scale-105'
                              : 'bg-transparent group-hover:bg-white/15'
                          }`}
                        >
                          <Avatar
                            src={person.avatarUrl}
                            name={person.displayName}
                            size="lg"
                            online={person.online}
                          />
                          {isSelected && (
                            <span className="absolute -bottom-0.5 -right-0.5 w-6 h-6 rounded-full bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] border-2 border-[#15112B] text-white flex items-center justify-center">
                              <Check className="w-3.5 h-3.5" />
                            </span>
                          )}
                        </div>
                        <div className="w-full min-w-0">
                          <p className="text-xs font-medium text-white truncate flex items-center justify-center gap-1">
                            <span className="truncate">{person.displayName}</span>
                            {person.isPremium && <VerifiedBlueBadge size="xs" />}
                          </p>
                          <p className="text-[10px] text-slate-400 truncate">
                            @{person.username} · {RELATION_LABELS[person.relation]}
                          </p>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </>
          ) : !currentUser ? (
            <p className="text-xs text-slate-400 text-center py-6">Sign in to share directly to Group Chats.</p>
          ) : filteredGroups.length === 0 ? (
            <p className="text-xs text-slate-400 text-center py-6">No joined groups match your search yet.</p>
          ) : (
            <div className="space-y-2">
              {filteredGroups.map((g) => {
                const isSelected = selectedGroupIds.includes(g.id);
                return (
                  <button
                    key={g.id}
                    type="button"
                    onClick={() => toggleGroup(g.id)}
                    className={`w-full p-3 rounded-2xl border flex items-center justify-between gap-3 text-left transition-colors ${
                      isSelected
                        ? 'bg-violet-500/20 border-violet-400'
                        : 'bg-[#0B0918] border-white/10 hover:border-white/25'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="w-10 h-10 rounded-full bg-white/10 flex items-center justify-center text-lg shrink-0">
                        {g.emoji || '💬'}
                      </span>
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-white truncate">{g.name}</p>
                        <p className="text-[10px] text-slate-400">{g.membersCount} members</p>
                      </div>
                    </div>
                    {isSelected && (
                      <span className="w-6 h-6 rounded-full bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-white flex items-center justify-center shrink-0">
                        <Check className="w-3.5 h-3.5" />
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Send Message Bar + External Download / Share Strip */}
        <div className="border-t border-white/10 bg-[#110D24] p-3.5 space-y-3">
          {totalSelectedCount > 0 && (
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Write a note (no link will be sent)..."
                aria-label="Optional message when sharing"
                className="flex-1 h-10 px-3.5 rounded-xl bg-[#0B0918] border border-white/10 text-xs text-white placeholder:text-slate-500"
              />
              <button
                type="button"
                disabled={sending}
                onClick={handleSendToSelected}
                className="h-10 px-4 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-xs font-semibold text-white flex items-center gap-1.5 shrink-0 disabled:opacity-50"
              >
                <Send className="w-3.5 h-3.5" />
                {sending ? 'Sending...' : `Send Direct (${totalSelectedCount})`}
              </button>
            </div>
          )}

          {/* Bottom Quick Actions: Direct Media Share Only (Zero Links) */}
          <div className="grid grid-cols-3 gap-2 text-center">
            <button
              type="button"
              disabled={repostingStory || !post.mediaUrl}
              onClick={handleStoryRepost}
              className="flex flex-col items-center gap-1 py-1.5 rounded-xl hover:bg-white/5 disabled:opacity-40"
            >
              <span className="w-10 h-10 rounded-full bg-white/10 flex items-center justify-center text-violet-300">
                <PlusCircle className="w-4 h-4" />
              </span>
              <span className="text-[10px] text-slate-200 leading-tight">Add to Story</span>
            </button>

            <button
              type="button"
              disabled={!post.mediaUrl}
              onClick={handleDownloadMedia}
              className="flex flex-col items-center gap-1 py-1.5 rounded-xl hover:bg-white/5 disabled:opacity-40"
            >
              <span className="w-10 h-10 rounded-full bg-sky-500/20 flex items-center justify-center text-sky-300">
                <Download className="w-4 h-4" />
              </span>
              <span className="text-[10px] text-slate-200 leading-tight">Save Media</span>
            </button>

            <button
              type="button"
              onClick={handleDirectFileShare}
              className="flex flex-col items-center gap-1 py-1.5 rounded-xl hover:bg-white/5"
            >
              <span className="w-10 h-10 rounded-full bg-gradient-to-r from-[#8B5CF6]/30 to-[#EC4899]/30 border border-pink-400/30 flex items-center justify-center text-pink-200">
                <Share2 className="w-4 h-4" />
              </span>
              <span className="text-[10px] text-slate-200 leading-tight">Share File</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
