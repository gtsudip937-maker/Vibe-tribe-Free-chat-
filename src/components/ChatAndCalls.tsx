import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Phone,
  Video,
  Send,
  Paperclip,
  Download,
  Check,
  CheckCheck,
  PhoneMissed,
  ArrowLeft,
  Search,
  MessageCircle,
  Heart,
  Users,
  Plus,
  Palette,
  Smile,
  Megaphone,
  UserPlus,
  Lock,
  Shield,
  X,
  Image as ImageIcon,
  Film,
  FileText,
  MapPin,
  Sparkles,
  ExternalLink,
  MoreHorizontal,
  Reply,
  Trash2,
  Mic,
  Play,
  Pause,
  ZoomIn,
  ArrowDown,
  BellOff,
  Crown,
  Link2,
  CircleOff,
  Flag,
  Infinity as InfinityIcon,
} from 'lucide-react';
import type { TranslationKeys } from '../lib/i18n';
import type {
  CallRecord,
  ChatConversation,
  ChatMessage,
  GroupChat,
  GroupMember,
  GroupMessage,
  GroupNotificationPrefs,
  UserProfile,
} from '../types/vibe';
import { apiFetch, formatRelativeTime, triggerDeviceDownload, uploadFilesToCloud } from '../utils/api';
import { Avatar } from './Avatar';
import { VerifiedBlueBadge } from './VerifiedBlueBadge';
import { MediaLibraryPicker, RichMediaTextRenderer } from './MediaLibraryPicker';
import { ChatMediaLightbox, type ActiveChatMediaLightbox } from './ChatMediaLightbox';
import { EmojiKeyboardPopover } from './EmojiKeyboardPopover';
import { GroupManagementSections } from './GroupSettingsPanel';
import { GroupInviteJoinModal, GroupShareLinkModal } from './GroupInviteModal';
import { InstagramNotesBar } from './InstagramNotesBar';
import { ViewOnceModal, type ActiveViewOncePayload } from './ViewOnceModal';
import { ReportUserModal, type ReportTargetUser } from './ReportUserModal';
import {
  computeViewOnceState,
  getViewOnceKindLabel,
  inferViewOnceKind,
  type ViewOnceKind,
  type ViewOnceLimit,
} from '../lib/viewOnce';
import {
  decryptDmText,
  decryptGroupText,
  encryptDmText,
  encryptGroupText,
  ensureUserE2eeReady,
  getDmSafetyFingerprint,
} from '../lib/e2eeClient';
import { isE2eeMessage } from '../lib/e2ee';
import type { StartCallPeer } from '../hooks/useGlobalCall';
import {
  GROUP_THEMES,
  canEditGroupSettings,
  canUseGroupTheme,
} from '../lib/groupThemes';
import {
  QUICK_CHAT_REACTIONS,
  buildReplyPreview,
  filterMessageableUsers,
  isScrollNearBottom,
  resolveChatAutoScrollBehavior,
} from '../lib/chatHelpers';
import {
  DEFAULT_VOICE_WAVEFORM_BARS,
  computeSeekTimeFromRatio,
  cycleVoicePlaybackRate,
  encodeVoiceNoteText,
  formatAudioDuration,
  parseVoiceNoteText,
  pushLiveWaveformSample,
  resolveChatMediaKind,
} from '../lib/chatMedia';
import { registerChildBackHandler } from '../lib/backNavigation';

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  0?: { transcript?: string };
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

function VoiceNotePlayer({
  src,
  label,
  rawText,
  onDownload,
}: {
  src: string;
  label: string;
  rawText?: string;
  onDownload: () => void;
}) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const waveBoxRef = useRef<HTMLDivElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [playbackRate, setPlaybackRate] = useState<1 | 1.5 | 2>(1);

  const parsedMeta = useMemo(() => parseVoiceNoteText(rawText), [rawText]);
  const progress01 = duration > 0 ? Math.min(1, Math.max(0, currentTime / duration)) : 0;

  function togglePlay() {
    const el = audioRef.current;
    if (!el) return;
    if (playing) {
      el.pause();
      setPlaying(false);
    } else {
      el.playbackRate = playbackRate;
      el.play().then(() => setPlaying(true)).catch(() => setPlaying(false));
    }
  }

  function handleCycleSpeed(e: React.MouseEvent) {
    e.stopPropagation();
    const next = cycleVoicePlaybackRate(playbackRate);
    setPlaybackRate(next);
    if (audioRef.current) {
      audioRef.current.playbackRate = next;
    }
  }

  function seekAtClientX(clientX: number) {
    const box = waveBoxRef.current;
    const el = audioRef.current;
    if (!box || !el || duration <= 0) return;
    const rect = box.getBoundingClientRect();
    const ratio = (clientX - rect.left) / Math.max(1, rect.width);
    const nextSec = computeSeekTimeFromRatio(ratio, duration);
    el.currentTime = nextSec;
    setCurrentTime(nextSec);
  }

  return (
    <div
      data-testid="chat-voice-note-player"
      onPointerDown={(e) => e.stopPropagation()}
      className="rounded-2xl bg-black/30 border border-white/15 px-3 py-2.5 space-y-2 w-full min-w-[256px] sm:min-w-[288px] max-w-[340px]"
    >
      <audio
        ref={audioRef}
        src={src}
        preload="metadata"
        onLoadedMetadata={(e) => {
          const d = e.currentTarget.duration;
          if (Number.isFinite(d) && d > 0) setDuration(d);
        }}
        onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime || 0)}
        onEnded={() => {
          setPlaying(false);
          setCurrentTime(0);
        }}
      />
      <div className="flex items-center gap-2.5">
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            togglePlay();
          }}
          aria-label={playing ? 'Pause voice note' : 'Play voice note'}
          className="w-9 h-9 rounded-full bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-white flex items-center justify-center shrink-0 shadow"
        >
          {playing ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 ml-0.5" />}
        </button>

        <div className="flex-1 min-w-0 space-y-1">
          <div
            ref={waveBoxRef}
            role="slider"
            tabIndex={0}
            aria-label="Seek voice note waveform"
            aria-valuemin={0}
            aria-valuemax={Math.max(1, Math.round(duration))}
            aria-valuenow={Math.round(currentTime)}
            onClick={(e) => {
              e.stopPropagation();
              seekAtClientX(e.clientX);
            }}
            onPointerDown={(e) => {
              e.stopPropagation();
              seekAtClientX(e.clientX);
            }}
            onPointerMove={(e) => {
              if (e.buttons === 1) {
                e.stopPropagation();
                seekAtClientX(e.clientX);
              }
            }}
            className="h-7 flex items-center gap-[2px] cursor-pointer select-none px-0.5"
          >
            {parsedMeta.peaks.map((peak, idx) => {
              const barPos = (idx + 0.5) / parsedMeta.peaks.length;
              const filled = progress01 > 0 && barPos <= progress01;
              return (
                <span
                  key={idx}
                  style={{ height: `${Math.round(peak * 24)}px` }}
                  className={`flex-1 min-w-[2px] rounded-full transition-colors ${
                    filled
                      ? 'bg-gradient-to-t from-[#8B5CF6] to-[#EC4899]'
                      : 'bg-white/30 hover:bg-white/50'
                  }`}
                />
              );
            })}
          </div>
          <div className="flex items-center justify-between gap-2 text-[10px] text-slate-200 font-mono">
            <span className="truncate font-sans font-medium text-slate-200">
              {label && !/^voice-note/i.test(label) ? label : 'Voice Note'}
            </span>
            <span className="whitespace-nowrap shrink-0 tabular-nums">
              {formatAudioDuration(currentTime)}
              {duration > 0 ? ` / ${formatAudioDuration(duration)}` : ''}
            </span>
          </div>
        </div>

        <button
          type="button"
          onClick={handleCycleSpeed}
          aria-label="Change playback speed"
          title="Playback speed"
          className="h-7 px-2 rounded-full bg-white/10 hover:bg-white/20 text-[10px] font-bold font-mono text-violet-100 shrink-0 tabular-nums"
        >
          {playbackRate}x
        </button>

        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onDownload();
          }}
          aria-label="Download voice note"
          className="w-7 h-7 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center shrink-0"
        >
          <Download className="w-3.5 h-3.5" />
        </button>
      </div>

      {parsedMeta.transcript && (
        <p className="text-[11px] text-slate-200/90 leading-snug px-2 py-1.5 rounded-xl bg-white/5 border border-white/10">
          {parsedMeta.transcript}
        </p>
      )}
    </div>
  );
}

interface ChatAndCallsProps {
  t: TranslationKeys;
  currentUser: UserProfile | null;
  ws: WebSocket | null;
  initialPeerId: string | null;
  initialGroupId?: string | null;
  initialGroupInviteCode?: string | null;
  onConsumeGroupInviteCode?: () => void;
  initialTab?: 'direct' | 'groups';
  openCreateGroupOnMount?: boolean;
  onConsumeGroupShortcut?: () => void;
  onStartCall: (peer: StartCallPeer, callType: 'voice' | 'video') => void;
  callHistoryRefreshKey?: number;
  onUnlockClick: () => void;
  onNotify: (msg: string) => void;
  onRequireAuth: () => void;
  onOpenUserProfile?: (userId: string) => void;
  onBack?: () => void;
}

export function ChatAndCalls({
  t,
  currentUser,
  ws,
  initialPeerId,
  initialGroupId,
  initialGroupInviteCode,
  onConsumeGroupInviteCode,
  initialTab,
  openCreateGroupOnMount,
  onConsumeGroupShortcut,
  onStartCall,
  callHistoryRefreshKey,
  onUnlockClick,
  onNotify,
  onRequireAuth,
  onOpenUserProfile,
  onBack,
}: ChatAndCallsProps) {
  const [chatTab, setChatTab] = useState<'direct' | 'groups'>(initialTab || 'direct');
  const [conversations, setConversations] = useState<ChatConversation[]>([]);
  const [activePeerId, setActivePeerId] = useState<string | null>(initialPeerId);
  const [mobileThreadOpen, setMobileThreadOpen] = useState<boolean>(Boolean(initialPeerId || initialGroupId));
  const [fallbackPeer, setFallbackPeer] = useState<ChatConversation['peer'] | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [calls, setCalls] = useState<CallRecord[]>([]);
  const [text, setText] = useState('');
  const [dmViewLimit, setDmViewLimit] = useState<ViewOnceLimit>(0);
  const [activeViewOnce, setActiveViewOnce] = useState<ActiveViewOncePayload | null>(null);
  const [openingViewOnceId, setOpeningViewOnceId] = useState<string | null>(null);
  const [reportTarget, setReportTarget] = useState<ReportTargetUser | null>(null);
  const [peerTyping, setPeerTyping] = useState(false);
  const [showCallHistory, setShowCallHistory] = useState(false);

  // Groups + 30 Themes state
  const [groups, setGroups] = useState<GroupChat[]>([]);
  const [activeGroupId, setActiveGroupId] = useState<string | null>(initialGroupId || null);
  const [activeGroup, setActiveGroup] = useState<GroupChat | null>(null);
  const [groupMembers, setGroupMembers] = useState<GroupMember[]>([]);
  const [groupMessages, setGroupMessages] = useState<GroupMessage[]>([]);
  const [groupText, setGroupText] = useState('');
  const [createGroupOpen, setCreateGroupOpen] = useState(Boolean(openCreateGroupOnMount));
  const [newGroupName, setNewGroupName] = useState('');
  const [newGroupDesc, setNewGroupDesc] = useState('');
  const [newGroupEmoji, setNewGroupEmoji] = useState('💬');
  const [newGroupIconUrl, setNewGroupIconUrl] = useState('');
  const [newGroupDpUploading, setNewGroupDpUploading] = useState(false);
  const [newGroupThemeId, setNewGroupThemeId] = useState('dark-premium');
  const [newGroupMemberIds, setNewGroupMemberIds] = useState<string[]>([]);
  const [groupFriendCandidates, setGroupFriendCandidates] = useState<UserProfile[]>([]);
  const [creatingGroup, setCreatingGroup] = useState(false);

  // Group Settings & 30-Theme Preview Drawer state
  const [groupSettingsOpen, setGroupSettingsOpen] = useState(false);
  const [editGroupName, setEditGroupName] = useState('');
  const [editGroupDesc, setEditGroupDesc] = useState('');
  const [editGroupEmoji, setEditGroupEmoji] = useState('💬');
  const [editGroupIconUrl, setEditGroupIconUrl] = useState('');
  const [editGroupDpUploading, setEditGroupDpUploading] = useState(false);
  const [editGroupWallUploading, setEditGroupWallUploading] = useState(false);
  const [editGroupAnnouncement, setEditGroupAnnouncement] = useState('');
  const [editGroupThemeId, setEditGroupThemeId] = useState('dark-premium');
  const [editGroupWallpaper, setEditGroupWallpaper] = useState('');
  const [editGroupBgColor, setEditGroupBgColor] = useState('#0B0F1E');
  const [addMemberHandle, setAddMemberHandle] = useState('');
  const [savingGroup, setSavingGroup] = useState(false);
  const [createdShareGroup, setCreatedShareGroup] = useState<{ name: string; inviteCode: string } | null>(null);
  const [invitePreview, setInvitePreview] = useState<{
    id: string;
    name: string;
    description: string;
    iconUrl: string;
    emoji: string;
    inviteCode: string;
    membersCount: number;
    alreadyMember: boolean;
  } | null>(null);
  const [joiningByCode, setJoiningByCode] = useState(false);

  const newGroupDpInputRef = useRef<HTMLInputElement | null>(null);
  const editGroupDpInputRef = useRef<HTMLInputElement | null>(null);
  const editGroupWallInputRef = useRef<HTMLInputElement | null>(null);

  // GIF, Meme & Emoji Picker + Location Share + Full-Screen Lightbox + Voice Note state
  const [mediaPickerTarget, setMediaPickerTarget] = useState<{
    scope: 'dm' | 'group';
    tab: 'gifs' | 'memes' | 'emojis';
  } | null>(null);
  const [attachMenuScope, setAttachMenuScope] = useState<'dm' | 'group' | null>(null);
  const [emojiPopoverScope, setEmojiPopoverScope] = useState<'dm' | 'group' | null>(null);
  const [lightboxMedia, setLightboxMedia] = useState<ActiveChatMediaLightbox | null>(null);
  const [voiceScope, setVoiceScope] = useState<'dm' | 'group' | null>(null);
  const [voiceSeconds, setVoiceSeconds] = useState(0);
  const [voicePaused, setVoicePaused] = useState(false);
  const [liveWaveBars, setLiveWaveBars] = useState<number[]>(() =>
    Array.from({ length: DEFAULT_VOICE_WAVEFORM_BARS }, () => 0.16)
  );
  const [liveTranscript, setLiveTranscript] = useState('');
  const [uploadingVoice, setUploadingVoice] = useState(false);
  const [showJumpToBottom, setShowJumpToBottom] = useState(false);
  const [unreadWhileUpCount, setUnreadWhileUpCount] = useState(0);
  const [locationTarget, setLocationTarget] = useState<'dm' | 'group' | null>(null);
  const [locationPlace, setLocationPlace] = useState('');
  const [locationCoords, setLocationCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [detectingLocation, setDetectingLocation] = useState(false);
  const [sendingLocation, setSendingLocation] = useState(false);

  // Instagram DM inbox & global user search
  const [inboxQuery, setInboxQuery] = useState('');
  const [directoryMatches, setDirectoryMatches] = useState<UserProfile[]>([]);

  const typingTimeoutRef = useRef<number | null>(null);
  const dmScrollRef = useRef<HTMLDivElement | null>(null);
  const groupScrollRef = useRef<HTMLDivElement | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const lastThreadKeyRef = useRef<string>('');
  const prevMsgCountRef = useRef<number>(0);
  const isNearBottomRef = useRef<boolean>(true);
  const lastMsgSentByMeRef = useRef<boolean>(false);
  const dmInputRef = useRef<HTMLInputElement | null>(null);
  const groupInputRef = useRef<HTMLInputElement | null>(null);
  const longPressTimerRef = useRef<number | null>(null);
  const pointerStartRef = useRef<{ x: number; y: number } | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const voiceStreamRef = useRef<MediaStream | null>(null);
  const voiceChunksRef = useRef<Blob[]>([]);
  const voiceTimerRef = useRef<number | null>(null);
  const cancelVoiceRef = useRef<boolean>(false);
  const voiceSecondsRef = useRef<number>(0);
  const voicePausedRef = useRef<boolean>(false);
  const voiceAudioCtxRef = useRef<AudioContext | null>(null);
  const voiceWaveTimerRef = useRef<number | null>(null);
  const recordedPeaksRef = useRef<number[]>([]);
  const speechRecRef = useRef<SpeechRecognitionLike | null>(null);
  const liveTranscriptRef = useRef<string>('');

  // Long-press Reply / React / Delete state
  const [replyingTo, setReplyingTo] = useState<{
    scope: 'dm' | 'group';
    id: string;
    senderName: string;
    text: string;
  } | null>(null);
  const [actionMenuMsg, setActionMenuMsg] = useState<{
    scope: 'dm' | 'group';
    id: string;
    isMine: boolean;
    senderName: string;
    previewText: string;
    reactions: Record<string, string[]>;
  } | null>(null);
  const [deletingMsgId, setDeletingMsgId] = useState<string | null>(null);

  const isUnlocked = Boolean(currentUser);
  const isPremium = Boolean(currentUser?.isPremium || currentUser?.role === 'owner');

  useEffect(() => {
    return registerChildBackHandler(() => {
      if (lightboxMedia) {
        setLightboxMedia(null);
        return true;
      }
      if (emojiPopoverScope) {
        setEmojiPopoverScope(null);
        return true;
      }
      if (attachMenuScope) {
        setAttachMenuScope(null);
        return true;
      }
      if (actionMenuMsg) {
        setActionMenuMsg(null);
        return true;
      }
      if (locationTarget) {
        setLocationTarget(null);
        return true;
      }
      if (mediaPickerTarget) {
        setMediaPickerTarget(null);
        return true;
      }
      if (groupSettingsOpen) {
        setGroupSettingsOpen(false);
        return true;
      }
      if (createGroupOpen) {
        setCreateGroupOpen(false);
        return true;
      }
      if (showCallHistory) {
        setShowCallHistory(false);
        return true;
      }
      if (mobileThreadOpen) {
        setMobileThreadOpen(false);
        return true;
      }
      return false;
    });
  }, [
    lightboxMedia,
    emojiPopoverScope,
    attachMenuScope,
    actionMenuMsg,
    locationTarget,
    mediaPickerTarget,
    groupSettingsOpen,
    createGroupOpen,
    showCallHistory,
    mobileThreadOpen,
  ]);

  async function loadConversations() {
    if (!currentUser) return;
    try {
      const data = await apiFetch<{ conversations: ChatConversation[] }>('/api/chat/conversations');
      setConversations(data.conversations);
      if (!activePeerId && !initialPeerId && data.conversations[0]) {
        setActivePeerId(data.conversations[0].peer.id);
      }
    } catch {
      // Ignore
    }
  }

  async function loadMessages(peerId: string) {
    if (!currentUser) return;
    try {
      const data = await apiFetch<{
        messages: ChatMessage[];
        canMessage?: boolean;
        isFollowing?: boolean;
        followsMe?: boolean;
      }>(`/api/chat/messages/${peerId}`);
      const decryptedMessages = await Promise.all(
        (data.messages || []).map(async (m) =>
          isE2eeMessage(m.text)
            ? { ...m, text: await decryptDmText(currentUser.id, peerId, m.text) }
            : m
        )
      );
      setMessages(decryptedMessages);
      if (typeof data.canMessage === 'boolean') {
        const flags = {
          canMessage: data.canMessage,
          isFollowing: data.isFollowing,
          followsMe: data.followsMe,
        };
        setConversations((prev) =>
          prev.map((c) => (c.peer.id === peerId ? { ...c, peer: { ...c.peer, ...flags } } : c))
        );
        setFallbackPeer((prev) => (prev && prev.id === peerId ? { ...prev, ...flags } : prev));
      }
    } catch {
      // Ignore
    }
  }

  async function loadCalls() {
    if (!currentUser) return;
    try {
      const data = await apiFetch<{ calls: CallRecord[] }>('/api/chat/calls');
      setCalls(data.calls);
    } catch {
      // Ignore
    }
  }

  async function loadGroups() {
    if (!currentUser) return;
    try {
      const res = await apiFetch<{ groups: GroupChat[] }>('/api/groups');
      setGroups(res.groups || []);
      if (!activeGroupId && res.groups?.[0]) {
        setActiveGroupId(res.groups[0].id);
      }
    } catch {
      // Ignore
    }
  }

  useEffect(() => {
    if (initialTab) setChatTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    if (openCreateGroupOnMount) {
      setChatTab('groups');
      setCreateGroupOpen(true);
      onConsumeGroupShortcut?.();
    }
  }, [openCreateGroupOnMount]);

  useEffect(() => {
    if (!currentUser?.id) return;
    ensureUserE2eeReady(currentUser.id).catch(() => undefined);
  }, [currentUser?.id]);

  useEffect(() => {
    if (!createGroupOpen || !currentUser) return;
    apiFetch<{ users: UserProfile[] }>('/api/social/users')
      .then((res) => setGroupFriendCandidates((res.users || []).filter((u) => u.id !== currentUser.id).slice(0, 20)))
      .catch(() => setGroupFriendCandidates([]));
  }, [createGroupOpen, currentUser?.id]);

  async function loadGroupDetail(groupId: string) {
    if (!currentUser) return;
    try {
      const res = await apiFetch<{
        group: GroupChat;
        members: GroupMember[];
        messages: GroupMessage[];
      }>(`/api/groups/${groupId}`);
      setActiveGroup(res.group);
      setGroupMembers(res.members || []);
      const decryptedGroupMessages = await Promise.all(
        (res.messages || []).map(async (gm) =>
          isE2eeMessage(gm.text)
            ? { ...gm, text: await decryptGroupText(currentUser.id, groupId, gm.text) }
            : gm
        )
      );
      setGroupMessages(decryptedGroupMessages);
      setEditGroupName(res.group.name);
      setEditGroupDesc(res.group.description || '');
      setEditGroupEmoji(res.group.emoji || '💬');
      setEditGroupIconUrl(res.group.iconUrl || '');
      setEditGroupAnnouncement(res.group.announcement || '');
      setEditGroupThemeId(res.group.themeId || 'dark-premium');
      setEditGroupWallpaper(res.group.wallpaperUrl || '');
      setEditGroupBgColor(res.group.bgColor || '#0B0F1E');
    } catch {
      // Ignore
    }
  }

  useEffect(() => {
    if (initialPeerId) {
      setChatTab('direct');
      setActivePeerId(initialPeerId);
      setMobileThreadOpen(true);
    }
  }, [initialPeerId]);

  useEffect(() => {
    if (initialGroupId) {
      setChatTab('groups');
      setActiveGroupId(initialGroupId);
      setMobileThreadOpen(true);
    }
  }, [initialGroupId]);

  useEffect(() => {
    if (!currentUser) return;
    loadConversations();
    loadCalls();
    loadGroups();
  }, [currentUser?.id]);

  useEffect(() => {
    if (!initialGroupInviteCode || !currentUser) return;
    setChatTab('groups');
    apiFetch<{
      group: {
        id: string;
        name: string;
        description: string;
        iconUrl: string;
        emoji: string;
        inviteCode: string;
        membersCount: number;
        alreadyMember: boolean;
      };
    }>(`/api/groups/invite/${encodeURIComponent(initialGroupInviteCode)}`)
      .then((res) => {
        if (res.group) setInvitePreview(res.group);
      })
      .catch((err) => {
        onNotify(err instanceof Error ? err.message : 'Invalid or expired group invite link.');
      })
      .finally(() => {
        onConsumeGroupInviteCode?.();
      });
  }, [initialGroupInviteCode, currentUser?.id]);

  useEffect(() => {
    setAttachMenuScope(null);
    setEmojiPopoverScope(null);
  }, [chatTab, activePeerId, activeGroupId]);

  useEffect(() => {
    return () => {
      if (voiceTimerRef.current) {
        window.clearInterval(voiceTimerRef.current);
      }
      if (voiceWaveTimerRef.current) {
        window.clearInterval(voiceWaveTimerRef.current);
      }
      try {
        speechRecRef.current?.stop();
      } catch {
        // Ignore
      }
      try {
        void voiceAudioCtxRef.current?.close();
      } catch {
        // Ignore
      }
      cancelVoiceRef.current = true;
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.stop();
      }
      voiceStreamRef.current?.getTracks().forEach((tr) => tr.stop());
    };
  }, []);

  useEffect(() => {
    if (chatTab === 'groups' && activeGroupId && currentUser) {
      loadGroupDetail(activeGroupId);
    }
  }, [chatTab, activeGroupId, currentUser?.id]);

  useEffect(() => {
    if (activePeerId && currentUser) {
      loadMessages(activePeerId);
      // Ensure peer info is available even if not in top 20 conversations yet
      const found = conversations.find((c) => c.peer.id === activePeerId);
      if (!found) {
        apiFetch<{ user: UserProfile }>(`/api/social/users/${activePeerId}`)
          .then((res) => {
            if (res.user) {
              setFallbackPeer({
                id: res.user.id,
                username: res.user.username,
                displayName: res.user.displayName,
                avatarUrl: res.user.avatarUrl,
                vipBadge: res.user.vipBadge,
                profileFrame: res.user.profileFrame,
                isPremium: res.user.isPremium,
                online: Boolean(res.user.online),
                isFollowing: res.user.isFollowing,
                followsMe: res.user.followsMe,
                canMessage: res.user.canMessage ?? Boolean(res.user.isFollowing || res.user.followsMe),
              });
            }
          })
          .catch(() => {});
      } else {
        setFallbackPeer(null);
      }
    }
  }, [activePeerId, currentUser?.id]);

  function scrollActiveThreadToBottom(behavior: 'instant' | 'smooth' = 'instant') {
    const container = chatTab === 'groups' ? groupScrollRef.current : dmScrollRef.current;
    if (!container) return;
    const applyScroll = () => {
      if (behavior === 'smooth') {
        container.scrollTo({ top: container.scrollHeight, behavior: 'smooth' });
      } else {
        container.scrollTop = container.scrollHeight;
      }
    };
    applyScroll();
    window.requestAnimationFrame(() => {
      applyScroll();
      if (behavior === 'instant') {
        // Second frame anchors cleanly after images/media cards measure heights
        window.requestAnimationFrame(applyScroll);
      }
    });
    isNearBottomRef.current = true;
    setShowJumpToBottom(false);
    setUnreadWhileUpCount(0);
  }

  function handleThreadScroll(el: HTMLDivElement) {
    const near = isScrollNearBottom(el.scrollTop, el.scrollHeight, el.clientHeight, 120);
    isNearBottomRef.current = near;
    setShowJumpToBottom(!near);
    if (near) {
      setUnreadWhileUpCount(0);
    }
  }

  // Professional Bottom-Anchored Chat Scroll: always start on the latest current message when entering a chat
  useEffect(() => {
    const currentKey = `${chatTab}:${chatTab === 'groups' ? activeGroupId || '' : activePeerId || ''}:${mobileThreadOpen ? 'open' : 'list'}`;
    const activeCount = chatTab === 'groups' ? groupMessages.length : messages.length;
    const threadChanged = lastThreadKeyRef.current !== currentKey;
    const arrivedNew = activeCount > prevMsgCountRef.current;

    if (threadChanged) {
      lastThreadKeyRef.current = currentKey;
      prevMsgCountRef.current = activeCount;
      isNearBottomRef.current = true;
      setShowJumpToBottom(false);
      setUnreadWhileUpCount(0);
      scrollActiveThreadToBottom('instant');
      return;
    }

    const behavior = resolveChatAutoScrollBehavior({
      threadChanged: false,
      isNearBottom: isNearBottomRef.current,
      lastMessageSentByMe: lastMsgSentByMeRef.current,
    });
    lastMsgSentByMeRef.current = false;

    if (activeCount !== prevMsgCountRef.current) {
      if (behavior === 'smooth') {
        scrollActiveThreadToBottom('smooth');
      } else if (arrivedNew && !isNearBottomRef.current) {
        setUnreadWhileUpCount((c) => c + Math.max(1, activeCount - prevMsgCountRef.current));
        setShowJumpToBottom(true);
      }
      prevMsgCountRef.current = activeCount;
    } else if (isNearBottomRef.current && activeCount > 0) {
      // Snap on initial fetch resolution inside the same opened thread
      scrollActiveThreadToBottom('instant');
    }
  }, [messages, groupMessages, activePeerId, activeGroupId, chatTab, mobileThreadOpen]);

  // Search people for DM inbox search
  useEffect(() => {
    const q = inboxQuery.trim();
    if (!q) {
      setDirectoryMatches([]);
      return;
    }
    const timer = window.setTimeout(() => {
      apiFetch<{ users: UserProfile[] }>(`/api/social/users?q=${encodeURIComponent(q)}`)
        .then((res) => setDirectoryMatches(res.users.filter((u) => u.id !== currentUser?.id).slice(0, 10)))
        .catch(() => setDirectoryMatches([]));
    }, 180);
    return () => window.clearTimeout(timer);
  }, [inboxQuery, currentUser?.id]);

  useEffect(() => {
    if (!currentUser || !callHistoryRefreshKey) return;
    loadCalls();
  }, [callHistoryRefreshKey, currentUser?.id]);

  // WebSocket live listeners for chat & WebRTC signaling
  useEffect(() => {
    if (!ws) return;
    function onMsg(ev: MessageEvent) {
      try {
        const { event, payload } = JSON.parse(ev.data) as {
          event: string;
          payload: Record<string, unknown>;
        };
        if (event === 'chat:message') {
          const m = payload as unknown as ChatMessage;
          if (m.senderId === activePeerId || m.receiverId === activePeerId) {
            const peerForKey = m.senderId === currentUser?.id ? m.receiverId : m.senderId;
            void (async () => {
              const displayMsg =
                currentUser?.id && isE2eeMessage(m.text)
                  ? { ...m, text: await decryptDmText(currentUser.id, peerForKey, m.text) }
                  : m;
              setMessages((prev) => (prev.some((x) => x.id === displayMsg.id) ? prev : [...prev, displayMsg]));
            })();
            if (m.senderId === activePeerId) {
              ws?.send(JSON.stringify({ event: 'chat:read', payload: { peerId: activePeerId } }));
            }
          }
          loadConversations();
        } else if (event === 'chat:typing' && payload.fromUserId === activePeerId) {
          setPeerTyping(Boolean(payload.isTyping));
        } else if (event === 'chat:read' && payload.byUserId === activePeerId) {
          setMessages((prev) => prev.map((m) => ({ ...m, status: 'read' })));
        } else if (event === 'chat:react') {
          const messageId = String(payload.messageId || '');
          const reactions = (payload.reactions || {}) as Record<string, string[]>;
          setMessages((prev) =>
            prev.map((m) => (m.id === messageId ? { ...m, reactions } : m))
          );
        } else if (event === 'chat:delete') {
          const messageId = String(payload.messageId || '');
          setMessages((prev) => prev.filter((m) => m.id !== messageId));
          loadConversations();
        } else if (event === 'chat:view-once-opened') {
          const messageId = String(payload.messageId || '');
          const viewsUsed = Number(payload.viewsUsed || 0);
          const viewOnceExpired = Boolean(payload.viewOnceExpired);
          setMessages((prev) =>
            prev.map((m) =>
              m.id === messageId ? { ...m, viewsUsed, viewOnceExpired } : m
            )
          );
          loadConversations();
        } else if (event === 'call:reject' || event === 'call:end') {
          loadCalls();
        } else if (event === 'group:message') {
          const gm = payload as unknown as GroupMessage;
          if (gm.groupId === activeGroupId) {
            void (async () => {
              const displayGm =
                currentUser?.id && isE2eeMessage(gm.text)
                  ? { ...gm, text: await decryptGroupText(currentUser.id, gm.groupId, gm.text) }
                  : gm;
              setGroupMessages((prev) => (prev.some((x) => x.id === displayGm.id) ? prev : [...prev, displayGm]));
            })();
          }
          loadGroups();
        } else if (event === 'group:message_react') {
          const messageId = String(payload.messageId || '');
          const reactions = (payload.reactions || {}) as Record<string, string[]>;
          if (String(payload.groupId || '') === activeGroupId) {
            setGroupMessages((prev) =>
              prev.map((m) => (m.id === messageId ? { ...m, reactions } : m))
            );
          }
        } else if (event === 'group:message_delete') {
          const messageId = String(payload.messageId || '');
          if (String(payload.groupId || '') === activeGroupId) {
            setGroupMessages((prev) => prev.filter((m) => m.id !== messageId));
          }
          loadGroups();
        } else if (event === 'group:updated') {
          const updated = payload as unknown as Partial<GroupChat> & { id: string };
          setGroups((prev) =>
            prev.map((g) => (g.id === updated.id ? { ...g, ...updated } : g))
          );
          if (updated.id === activeGroupId) {
            setActiveGroup((prev) => (prev ? { ...prev, ...updated } : prev));
            if (updated.themeId) setEditGroupThemeId(updated.themeId);
          }
        } else if (event === 'group:members_updated') {
          const gid = String(payload.groupId || '');
          loadGroups();
          if (gid && gid === activeGroupId) loadGroupDetail(gid);
        } else if (event === 'group:member_role') {
          const gid = String(payload.groupId || '');
          loadGroups();
          if (gid && gid === activeGroupId) loadGroupDetail(gid);
        } else if (event === 'group:member_removed') {
          const gid = String(payload.groupId || '');
          const removedId = String(payload.userId || '');
          if (removedId === currentUser?.id) {
            loadGroups();
            if (gid === activeGroupId) {
              setActiveGroup(null);
              setActiveGroupId(null);
              setGroupSettingsOpen(false);
              setMobileThreadOpen(false);
              onNotify('You were removed from the group.');
            }
          } else if (gid === activeGroupId) {
            loadGroupDetail(gid);
          }
        } else if (event === 'group:deleted') {
          const gid = String(payload.groupId || '');
          setGroups((prev) => prev.filter((g) => g.id !== gid));
          if (gid === activeGroupId) {
            setActiveGroup(null);
            setActiveGroupId(null);
            setGroupSettingsOpen(false);
            setMobileThreadOpen(false);
            onNotify('This group was deleted by the owner.');
          }
        }
      } catch {
        // Ignore
      }
    }
    ws.addEventListener('message', onMsg);
    return () => ws.removeEventListener('message', onMsg);
  }, [ws, activePeerId, activeGroupId]);

  function handleStartCallForActivePeer(callType: 'voice' | 'video') {
    if (!activePeerId) {
      onNotify('Select a chat to start a call.');
      return;
    }
    const peer =
      conversations.find((c) => c.peer.id === activePeerId)?.peer ||
      (fallbackPeer?.id === activePeerId ? fallbackPeer : undefined);
    onStartCall(
      {
        id: activePeerId,
        displayName: peer?.displayName || 'Peer',
        avatarUrl: peer?.avatarUrl,
      },
      callType
    );
  }

  function cancelLongPress() {
    if (longPressTimerRef.current) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    pointerStartRef.current = null;
  }

  function startLongPress(
    e: React.PointerEvent,
    menuPayload: NonNullable<typeof actionMenuMsg>
  ) {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    cancelLongPress();
    pointerStartRef.current = { x: e.clientX, y: e.clientY };
    longPressTimerRef.current = window.setTimeout(() => {
      longPressTimerRef.current = null;
      setActionMenuMsg(menuPayload);
    }, 420);
  }

  function handlePointerMoveLongPress(e: React.PointerEvent) {
    if (!longPressTimerRef.current || !pointerStartRef.current) return;
    const dx = Math.abs(e.clientX - pointerStartRef.current.x);
    const dy = Math.abs(e.clientY - pointerStartRef.current.y);
    if (dx > 8 || dy > 8) {
      cancelLongPress();
    }
  }

  async function handleReactMessage(scope: 'dm' | 'group', messageId: string, emoji: string) {
    if (!currentUser) return;
    try {
      if (scope === 'dm' && activePeerId) {
        const res = await apiFetch<{ messageId: string; reactions: Record<string, string[]> }>(
          `/api/chat/messages/${activePeerId}/${messageId}/react`,
          { method: 'POST', body: JSON.stringify({ emoji }) }
        );
        setMessages((prev) =>
          prev.map((m) => (m.id === messageId ? { ...m, reactions: res.reactions } : m))
        );
      } else if (scope === 'group' && activeGroupId) {
        const res = await apiFetch<{ messageId: string; reactions: Record<string, string[]> }>(
          `/api/groups/${activeGroupId}/messages/${messageId}/react`,
          { method: 'POST', body: JSON.stringify({ emoji }) }
        );
        setGroupMessages((prev) =>
          prev.map((m) => (m.id === messageId ? { ...m, reactions: res.reactions } : m))
        );
      }
      setActionMenuMsg(null);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to react to message');
    }
  }

  async function handleDeleteMessage(scope: 'dm' | 'group', messageId: string) {
    if (!currentUser) return;
    setDeletingMsgId(messageId);
    try {
      if (scope === 'dm' && activePeerId) {
        await apiFetch(`/api/chat/messages/${activePeerId}/${messageId}`, { method: 'DELETE' });
        setMessages((prev) => prev.filter((m) => m.id !== messageId));
        loadConversations();
      } else if (scope === 'group' && activeGroupId) {
        await apiFetch(`/api/groups/${activeGroupId}/messages/${messageId}`, { method: 'DELETE' });
        setGroupMessages((prev) => prev.filter((m) => m.id !== messageId));
        loadGroups();
      }
      setActionMenuMsg(null);
      onNotify('Message deleted.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to delete message');
    } finally {
      setDeletingMsgId(null);
    }
  }

  function handleStartReply(menuPayload: NonNullable<typeof actionMenuMsg>) {
    setReplyingTo({
      scope: menuPayload.scope,
      id: menuPayload.id,
      senderName: menuPayload.senderName,
      text: menuPayload.previewText,
    });
    setActionMenuMsg(null);
    window.setTimeout(() => {
      if (menuPayload.scope === 'group') groupInputRef.current?.focus();
      else dmInputRef.current?.focus();
    }, 40);
  }

  async function handleFollowActivePeer() {
    if (!currentUser || !activePeerId) return;
    try {
      const res = await apiFetch<{ following: boolean }>(`/api/social/users/${activePeerId}/follow`, {
        method: 'POST',
      });
      setConversations((prev) =>
        prev.map((c) =>
          c.peer.id === activePeerId
            ? {
                ...c,
                peer: {
                  ...c.peer,
                  isFollowing: res.following,
                  canMessage: res.following || Boolean(c.peer.followsMe),
                },
              }
            : c
        )
      );
      setFallbackPeer((prev) =>
        prev && prev.id === activePeerId
          ? {
              ...prev,
              isFollowing: res.following,
              canMessage: res.following || Boolean(prev.followsMe),
            }
          : prev
      );
      onNotify(res.following ? 'Following user! You can message now.' : 'Unfollowed user.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to update follow status');
    }
  }

  async function sendDirectText(outgoingText: string) {
    if (!currentUser) {
      onRequireAuth();
      return;
    }
    if (!isUnlocked) {
      onUnlockClick();
      return;
    }
    if (!activePeerId || !outgoingText.trim()) return;
    if (activePeer?.canMessage === false) {
      onNotify('Follow this user (or have them follow you) before sending a message.');
      return;
    }

    const replyToId = replyingTo?.scope === 'dm' ? replyingTo.id : undefined;
    const viewLimit = dmViewLimit;
    try {
      const enc = await encryptDmText(currentUser.id, activePeerId, outgoingText);
      const data = await apiFetch<{ message: ChatMessage }>(`/api/chat/messages/${activePeerId}`, {
        method: 'POST',
        body: JSON.stringify({ text: enc.text, replyToId, viewLimit }),
      });
      lastMsgSentByMeRef.current = true;
      setMessages((prev) => [...prev, { ...data.message, text: outgoingText }]);
      setText('');
      if (viewLimit > 0) setDmViewLimit(0);
      if (replyingTo?.scope === 'dm') setReplyingTo(null);
      loadConversations();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to send message');
    }
  }

  async function handleOpenViewOnce(m: ChatMessage) {
    if (!currentUser || !activePeerId) return;
    if (openingViewOnceId) return;
    setOpeningViewOnceId(m.id);
    try {
      const data = await apiFetch<{
        ok: boolean;
        messageId: string;
        text: string;
        encrypted: boolean;
        mediaUrl: string;
        mediaType: string;
        fileName: string;
        viewLimit: ViewOnceLimit;
        viewsUsed: number;
        remainingViews: number;
        viewOnceExpired: boolean;
        viewOnceKind: ViewOnceKind;
      }>(`/api/chat/messages/${activePeerId}/${m.id}/open-view-once`, { method: 'POST' });

      const decryptedText =
        data.encrypted && isE2eeMessage(data.text)
          ? await decryptDmText(currentUser.id, activePeerId, data.text)
          : data.text;

      setMessages((prev) =>
        prev.map((x) =>
          x.id === m.id
            ? { ...x, viewsUsed: data.viewsUsed, viewOnceExpired: data.viewOnceExpired }
            : x
        )
      );
      setActiveViewOnce({
        messageId: data.messageId,
        senderName: activePeer?.displayName || 'Sender',
        text: decryptedText,
        mediaUrl: data.mediaUrl,
        mediaType: data.mediaType,
        fileName: data.fileName,
        viewLimit: data.viewLimit,
        viewsUsed: data.viewsUsed,
        remainingViews: data.remainingViews,
        kind: data.viewOnceKind || inferViewOnceKind({ mediaType: data.mediaType, text: decryptedText }),
      });
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'This message can no longer be opened.');
    } finally {
      setOpeningViewOnceId(null);
    }
  }

  async function handleSendText(e: React.FormEvent) {
    e.preventDefault();
    await sendDirectText(text);
  }

  async function handleAttachFile(e: React.ChangeEvent<HTMLInputElement>) {
    setAttachMenuScope(null);
    if (!currentUser) {
      e.target.value = '';
      onRequireAuth();
      return;
    }
    if (!isUnlocked) {
      e.target.value = '';
      onUnlockClick();
      return;
    }
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (!files.length || !activePeerId) return;

    const replyToId = replyingTo?.scope === 'dm' ? replyingTo.id : undefined;
    const viewLimit = dmViewLimit;
    try {
      const up = await uploadFilesToCloud(files, 'chat', 'friends');
      for (const item of up.items) {
        const res = await apiFetch<{ message: ChatMessage }>(`/api/chat/messages/${activePeerId}`, {
          method: 'POST',
          body: JSON.stringify({
            text: '',
            mediaUrl: item.url,
            mediaType: item.mediaType,
            fileName: item.originalName,
            replyToId,
            viewLimit,
          }),
        });
        setMessages((prev) => [...prev, res.message]);
      }
      if (viewLimit > 0) setDmViewLimit(0);
      if (replyingTo?.scope === 'dm') setReplyingTo(null);
      loadConversations();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'File upload failed');
    }
  }

  function cleanupVoiceRecordingResources() {
    if (voiceTimerRef.current) {
      window.clearInterval(voiceTimerRef.current);
      voiceTimerRef.current = null;
    }
    if (voiceWaveTimerRef.current) {
      window.clearInterval(voiceWaveTimerRef.current);
      voiceWaveTimerRef.current = null;
    }
    try {
      speechRecRef.current?.stop();
    } catch {
      // Ignore
    }
    speechRecRef.current = null;
    try {
      void voiceAudioCtxRef.current?.close();
    } catch {
      // Ignore
    }
    voiceAudioCtxRef.current = null;
    voiceStreamRef.current?.getTracks().forEach((tr) => tr.stop());
    voiceStreamRef.current = null;
    mediaRecorderRef.current = null;
    voiceChunksRef.current = [];
    voicePausedRef.current = false;
  }

  function togglePauseVoiceRecording() {
    const rec = mediaRecorderRef.current;
    if (!rec) return;
    if (voicePausedRef.current) {
      if (rec.state === 'paused' && typeof rec.resume === 'function') {
        rec.resume();
      }
      voicePausedRef.current = false;
      setVoicePaused(false);
    } else {
      if (rec.state === 'recording' && typeof rec.pause === 'function') {
        rec.pause();
      }
      voicePausedRef.current = true;
      setVoicePaused(true);
    }
  }

  function cancelVoiceRecording() {
    cancelVoiceRef.current = true;
    const rec = mediaRecorderRef.current;
    if (rec && rec.state !== 'inactive') {
      rec.stop();
    } else {
      cleanupVoiceRecordingResources();
    }
    setVoiceScope(null);
    setVoiceSeconds(0);
    setVoicePaused(false);
    setLiveTranscript('');
    liveTranscriptRef.current = '';
    recordedPeaksRef.current = [];
    voiceSecondsRef.current = 0;
  }

  function finishVoiceRecording() {
    cancelVoiceRef.current = false;
    const rec = mediaRecorderRef.current;
    if (rec && rec.state !== 'inactive') {
      rec.stop();
    } else {
      setVoiceScope(null);
    }
  }

  async function startVoiceRecording(scope: 'dm' | 'group') {
    if (!currentUser) {
      onRequireAuth();
      return;
    }
    if (!isUnlocked) {
      onUnlockClick();
      return;
    }
    if (scope === 'dm' && activePeer?.canMessage === false) {
      onNotify('Follow this user before sending a voice note.');
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      onNotify('Voice note recording is not supported on this browser.');
      return;
    }

    setAttachMenuScope(null);
    setEmojiPopoverScope(null);

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      voiceStreamRef.current = stream;
      const mimeCandidates = [
        'audio/webm;codecs=opus',
        'audio/webm',
        'audio/mp4',
        'audio/ogg;codecs=opus',
      ];
      const chosenMime = mimeCandidates.find(
        (m) => typeof MediaRecorder.isTypeSupported === 'function' && MediaRecorder.isTypeSupported(m)
      );
      const recorder = chosenMime
        ? new MediaRecorder(stream, { mimeType: chosenMime })
        : new MediaRecorder(stream);

      mediaRecorderRef.current = recorder;
      voiceChunksRef.current = [];
      cancelVoiceRef.current = false;
      voicePausedRef.current = false;
      voiceSecondsRef.current = 0;
      recordedPeaksRef.current = [];
      liveTranscriptRef.current = '';
      setVoiceSeconds(0);
      setVoicePaused(false);
      setLiveTranscript('');
      setLiveWaveBars(Array.from({ length: DEFAULT_VOICE_WAVEFORM_BARS }, () => 0.16));
      setVoiceScope(scope);

      // Live real-time mic amplitude analyser for smooth scrolling waveform bars
      try {
        const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (AudioCtx) {
          const ctx = new AudioCtx();
          const source = ctx.createMediaStreamSource(stream);
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 128;
          source.connect(analyser);
          voiceAudioCtxRef.current = ctx;
          const timeBuf = new Uint8Array(analyser.fftSize);
          voiceWaveTimerRef.current = window.setInterval(() => {
            if (voicePausedRef.current) return;
            analyser.getByteTimeDomainData(timeBuf);
            let sumSq = 0;
            for (let i = 0; i < timeBuf.length; i++) {
              const norm = (timeBuf[i] - 128) / 128;
              sumSq += norm * norm;
            }
            const rms = Math.sqrt(sumSq / timeBuf.length);
            const amp01 = Math.min(1, Math.max(0.14, rms * 3.8));
            recordedPeaksRef.current.push(amp01);
            setLiveWaveBars((prev) => pushLiveWaveformSample(prev, amp01, DEFAULT_VOICE_WAVEFORM_BARS));
          }, 70);
        }
      } catch {
        // Fallback pulse handled by UI if AudioContext unavailable
      }

      // Live real-time speech-to-text line updating word by word as user speaks
      try {
        const winSpeech = window as unknown as {
          SpeechRecognition?: new () => SpeechRecognitionLike;
          webkitSpeechRecognition?: new () => SpeechRecognitionLike;
        };
        const SpeechCtor = winSpeech.SpeechRecognition || winSpeech.webkitSpeechRecognition;
        if (SpeechCtor) {
          const sr = new SpeechCtor();
          sr.continuous = true;
          sr.interimResults = true;
          sr.lang = navigator.language || 'en-IN';
          let finalized = '';
          sr.onresult = (ev) => {
            let interim = '';
            for (let i = ev.resultIndex; i < ev.results.length; i++) {
              const item = ev.results[i];
              const chunk = item?.[0]?.transcript || '';
              if (item.isFinal) {
                finalized = `${finalized} ${chunk}`.trim();
              } else {
                interim = `${interim} ${chunk}`.trim();
              }
            }
            const combined = `${finalized} ${interim}`.trim();
            liveTranscriptRef.current = combined;
            setLiveTranscript(combined);
          };
          sr.onerror = () => {
            // Silent fallback: waveform keeps running cleanly
          };
          sr.start();
          speechRecRef.current = sr;
        }
      } catch {
        // Ignore if SpeechRecognition unavailable in embedded WebView
      }

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          voiceChunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = async () => {
        const shouldCancel = cancelVoiceRef.current;
        const durationSec = Math.max(1, voiceSecondsRef.current);
        const chunks = [...voiceChunksRef.current];
        const mimeType = recorder.mimeType || chosenMime || 'audio/webm';
        const capturedPeaks = [...recordedPeaksRef.current];
        const capturedTranscript = liveTranscriptRef.current;
        cleanupVoiceRecordingResources();
        setVoiceScope(null);
        setVoiceSeconds(0);
        setVoicePaused(false);
        setLiveTranscript('');
        liveTranscriptRef.current = '';
        recordedPeaksRef.current = [];
        voiceSecondsRef.current = 0;

        if (shouldCancel || chunks.length === 0) return;

        const blob = new Blob(chunks, { type: mimeType });
        if (blob.size < 128) return;

        const ext = mimeType.includes('mp4')
          ? 'm4a'
          : mimeType.includes('ogg')
            ? 'ogg'
            : 'webm';
        const file = new File([blob], `voice-note-${Date.now()}.${ext}`, { type: mimeType });
        const replyToId = replyingTo?.scope === scope ? replyingTo.id : undefined;
        const encodedText = encodeVoiceNoteText({
          peaks: capturedPeaks,
          transcript: capturedTranscript,
        });

        setUploadingVoice(true);
        try {
          const up = await uploadFilesToCloud([file], 'chat', 'friends');
          const item = up.items[0];
          if (!item) return;
          const label = `Voice Note (${formatAudioDuration(durationSec)})`;
          if (scope === 'group' && activeGroupId) {
            const res = await apiFetch<{ message: GroupMessage }>(`/api/groups/${activeGroupId}/messages`, {
              method: 'POST',
              body: JSON.stringify({
                text: encodedText,
                mediaUrl: item.url,
                mediaType: 'audio',
                fileName: label,
                replyToId,
              }),
            });
            lastMsgSentByMeRef.current = true;
            setGroupMessages((prev) =>
              prev.some((x) => x.id === res.message.id) ? prev : [...prev, res.message]
            );
            if (replyingTo?.scope === 'group') setReplyingTo(null);
            loadGroups();
          } else if (scope === 'dm' && activePeerId) {
            const voiceViewLimit = dmViewLimit;
            const res = await apiFetch<{ message: ChatMessage }>(`/api/chat/messages/${activePeerId}`, {
              method: 'POST',
              body: JSON.stringify({
                text: encodedText,
                mediaUrl: item.url,
                mediaType: 'audio',
                fileName: label,
                replyToId,
                viewLimit: voiceViewLimit,
              }),
            });
            lastMsgSentByMeRef.current = true;
            setMessages((prev) => [...prev, res.message]);
            if (voiceViewLimit > 0) setDmViewLimit(0);
            if (replyingTo?.scope === 'dm') setReplyingTo(null);
            loadConversations();
          }
        } catch (err) {
          onNotify(err instanceof Error ? err.message : 'Unable to send voice note');
        } finally {
          setUploadingVoice(false);
        }
      };

      recorder.start(250);
      voiceTimerRef.current = window.setInterval(() => {
        if (voicePausedRef.current) return;
        voiceSecondsRef.current += 1;
        setVoiceSeconds(voiceSecondsRef.current);
      }, 1000);
    } catch {
      cleanupVoiceRecordingResources();
      setVoiceScope(null);
      onNotify('Allow microphone access to record voice notes.');
    }
  }

  function openLocationPicker(scope: 'dm' | 'group') {
    if (!currentUser) {
      onRequireAuth();
      return;
    }
    setLocationTarget(scope);
    setLocationPlace('');
    setLocationCoords(null);
    if ('geolocation' in navigator) {
      setDetectingLocation(true);
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          setLocationCoords({ lat: pos.coords.latitude, lng: pos.coords.longitude });
          setDetectingLocation(false);
        },
        () => {
          setDetectingLocation(false);
        },
        { enableHighAccuracy: true, timeout: 8000 }
      );
    }
  }

  async function handleSendLocation(e: React.FormEvent) {
    e.preventDefault();
    if (!currentUser || !locationTarget) return;
    const cleanPlace = locationPlace.trim();
    if (!locationCoords && !cleanPlace) {
      onNotify('Wait for GPS or type a location / place name.');
      return;
    }
    const coordStr = locationCoords
      ? `${locationCoords.lat.toFixed(5)}, ${locationCoords.lng.toFixed(5)}`
      : '';
    const mediaUrl = locationCoords
      ? `geo:${locationCoords.lat.toFixed(6)},${locationCoords.lng.toFixed(6)}`
      : `place:${encodeURIComponent(cleanPlace)}`;
    const fileName = cleanPlace || (coordStr ? `GPS (${coordStr})` : 'Current Location');
    const textBody = cleanPlace
      ? coordStr
        ? `Location: ${cleanPlace} (${coordStr})`
        : `Location: ${cleanPlace}`
      : `Live Location (${coordStr})`;

    setSendingLocation(true);
    const replyToId = replyingTo?.scope === locationTarget ? replyingTo.id : undefined;
    try {
      if (locationTarget === 'group' && activeGroupId) {
        const res = await apiFetch<{ message: GroupMessage }>(`/api/groups/${activeGroupId}/messages`, {
          method: 'POST',
          body: JSON.stringify({
            text: textBody,
            mediaUrl,
            mediaType: 'location',
            fileName,
            replyToId,
          }),
        });
        setGroupMessages((prev) =>
          prev.some((x) => x.id === res.message.id) ? prev : [...prev, res.message]
        );
        if (replyingTo?.scope === 'group') setReplyingTo(null);
        loadGroups();
      } else if (locationTarget === 'dm' && activePeerId) {
        const res = await apiFetch<{ message: ChatMessage }>(`/api/chat/messages/${activePeerId}`, {
          method: 'POST',
          body: JSON.stringify({
            text: textBody,
            mediaUrl,
            mediaType: 'location',
            fileName,
            replyToId,
          }),
        });
        setMessages((prev) => [...prev, res.message]);
        if (replyingTo?.scope === 'dm') setReplyingTo(null);
        loadConversations();
      }
      setLocationTarget(null);
      onNotify('Location shared in chat!');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to send location');
    } finally {
      setSendingLocation(false);
    }
  }

  function renderAttachmentContent(
    mediaUrl: string,
    mediaType: string,
    fileName: string,
    msgId: string,
    senderName?: string,
    rawText?: string
  ) {
    const resolvedKind = resolveChatMediaKind(mediaType, fileName, mediaUrl);

    if (resolvedKind === 'location') {
      const isGeo = mediaUrl.startsWith('geo:');
      const coordsRaw = isGeo ? mediaUrl.slice(4) : '';
      const [latStr, lonStr] = coordsRaw.split(',').map((s) => s.trim());
      const mapHref =
        isGeo && latStr && lonStr
          ? `https://www.openstreetmap.org/?mlat=${encodeURIComponent(latStr)}&mlon=${encodeURIComponent(lonStr)}#map=16/${encodeURIComponent(latStr)}/${encodeURIComponent(lonStr)}`
          : `https://www.openstreetmap.org/search?query=${encodeURIComponent(fileName || 'Location')}`;
      return (
        <div className="rounded-2xl bg-black/30 border border-white/15 p-3 space-y-2 min-w-[210px]">
          <div className="flex items-start gap-2.5">
            <span className="w-9 h-9 rounded-xl bg-pink-500/25 border border-pink-400/40 text-pink-200 flex items-center justify-center shrink-0">
              <MapPin className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <p className="text-xs font-bold text-white truncate">{fileName || 'Shared Location'}</p>
              <p className="text-[11px] text-slate-300 font-mono truncate">
                {isGeo ? coordsRaw : 'Pinned Place'}
              </p>
            </div>
          </div>
          <a
            href={mapHref}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-[11px] font-semibold text-violet-200"
          >
            <ExternalLink className="w-3 h-3" /> Open Map
          </a>
        </div>
      );
    }

    if (resolvedKind === 'audio') {
      return (
        <VoiceNotePlayer
          src={mediaUrl}
          label={fileName || 'Voice Note'}
          rawText={rawText}
          onDownload={() =>
            triggerDeviceDownload(mediaUrl, fileName || `vibetribe-voice-${msgId}.webm`)
              .then(() => onNotify(t.savedNotice))
              .catch((e) => onNotify(e.message))
          }
        />
      );
    }

    if (resolvedKind === 'video') {
      return (
        <div
          className="space-y-1.5"
          onPointerDown={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            data-testid="chat-video-attachment"
            onClick={(e) => {
              e.stopPropagation();
              setLightboxMedia({
                kind: 'video',
                url: mediaUrl,
                fileName: fileName || `vibetribe-video-${msgId}.mp4`,
                senderName,
              });
            }}
            aria-label={`Play video ${fileName || ''}`}
            className="group relative block w-full overflow-hidden rounded-2xl bg-black/75 border border-white/15 focus:outline-none focus:ring-2 focus:ring-pink-400"
          >
            <video
              src={mediaUrl}
              preload="metadata"
              playsInline
              muted
              className="max-h-72 w-full object-contain pointer-events-none"
            />
            <div className="absolute inset-0 bg-black/30 group-hover:bg-black/45 transition-colors flex flex-col items-center justify-center gap-1.5">
              <span className="w-12 h-12 rounded-full bg-white/95 text-[#120E24] flex items-center justify-center shadow-xl group-hover:scale-105 transition-transform">
                <Play className="w-5 h-5 fill-current ml-0.5" />
              </span>
              <span className="px-2.5 py-0.5 rounded-full bg-black/65 text-[11px] font-semibold text-white">
                Play Video
              </span>
            </div>
          </button>
          <div className="flex items-center justify-between gap-2 px-0.5">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                triggerDeviceDownload(mediaUrl, fileName || `vibetribe-video-${msgId}.mp4`)
                  .then(() => onNotify(t.savedNotice))
                  .catch((err) => onNotify(err.message));
              }}
              className="text-[11px] opacity-85 hover:opacity-100 inline-flex items-center gap-1"
            >
              <Download className="w-3 h-3" /> Download
            </button>
          </div>
        </div>
      );
    }

    if (resolvedKind === 'image') {
      return (
        <div
          className="space-y-1.5"
          onPointerDown={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            data-testid="chat-image-attachment"
            onClick={(e) => {
              e.stopPropagation();
              setLightboxMedia({
                kind: 'image',
                url: mediaUrl,
                fileName: fileName || `vibetribe-photo-${msgId}.jpg`,
                senderName,
              });
            }}
            aria-label={`View full photo ${fileName || ''}`}
            className="group relative block w-full overflow-hidden rounded-2xl bg-black/25 border border-white/10 cursor-zoom-in focus:outline-none focus:ring-2 focus:ring-violet-400"
          >
            <img
              src={mediaUrl}
              alt={fileName || 'Shared media'}
              referrerPolicy="no-referrer"
              className="max-h-80 w-full object-contain rounded-2xl transition-transform group-hover:scale-[1.01]"
            />
            <span className="absolute bottom-2 right-2 px-2 py-1 rounded-full bg-black/65 backdrop-blur-sm text-[10px] font-semibold text-white inline-flex items-center gap-1 opacity-90 group-hover:opacity-100">
              <ZoomIn className="w-3 h-3" /> Zoom
            </span>
          </button>
          <div className="flex items-center justify-between gap-2 px-0.5">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                triggerDeviceDownload(mediaUrl, fileName || `vibetribe-image-${msgId}.jpg`)
                  .then(() => onNotify(t.savedNotice))
                  .catch((err) => onNotify(err.message));
              }}
              className="text-[11px] opacity-85 hover:opacity-100 inline-flex items-center gap-1"
            >
              <Download className="w-3 h-3" /> Download
            </button>
          </div>
        </div>
      );
    }

    const extLabel = (fileName.split('.').pop() || 'FILE').toUpperCase().slice(0, 5);
    return (
      <div className="rounded-2xl bg-black/30 border border-white/15 p-3 flex items-center justify-between gap-3 min-w-[220px]">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="w-10 h-10 rounded-xl bg-violet-500/25 border border-violet-400/40 text-violet-200 flex flex-col items-center justify-center shrink-0">
            <FileText className="w-4 h-4" />
            <span className="text-[8px] font-bold leading-none mt-0.5">{extLabel}</span>
          </span>
          <div className="min-w-0">
            <p className="text-xs font-semibold text-white truncate">{fileName || 'Document'}</p>
            <p className="text-[10px] text-slate-300">{extLabel} Document</p>
          </div>
        </div>
        <button
          type="button"
          onClick={() =>
            triggerDeviceDownload(mediaUrl, fileName || `vibetribe-doc-${msgId}`)
              .then(() => onNotify(t.savedNotice))
              .catch((e) => onNotify(e.message))
          }
          aria-label={`Download ${fileName || 'document'}`}
          className="px-2.5 py-1.5 rounded-xl bg-white/15 hover:bg-white/25 text-[11px] font-semibold text-white inline-flex items-center gap-1 shrink-0"
        >
          <Download className="w-3 h-3" /> Save
        </button>
      </div>
    );
  }

  const activePeer =
    conversations.find((c) => c.peer.id === activePeerId)?.peer ||
    (fallbackPeer?.id === activePeerId ? fallbackPeer : undefined);

  const filteredConversations = useMemo(() => {
    const q = inboxQuery.trim().toLowerCase();
    if (!q) return conversations;
    return conversations.filter(
      (c) =>
        c.peer.displayName.toLowerCase().includes(q) ||
        c.peer.username.toLowerCase().includes(q) ||
        (c.lastMessage?.text || '').toLowerCase().includes(q)
    );
  }, [conversations, inboxQuery]);

  const extraDirectoryPeople = useMemo(() => {
    const existingIds = new Set(conversations.map((c) => c.peer.id));
    return filterMessageableUsers(directoryMatches, existingIds, (u) => u.id);
  }, [directoryMatches, conversations]);

  function selectPeer(peerObj: ChatConversation['peer']) {
    setChatTab('direct');
    setActivePeerId(peerObj.id);
    setFallbackPeer(peerObj);
    setMobileThreadOpen(true);
    setShowCallHistory(false);
  }

  function selectGroup(groupObj: GroupChat) {
    setChatTab('groups');
    setActiveGroupId(groupObj.id);
    setMobileThreadOpen(true);
    setShowCallHistory(false);
    setGroupSettingsOpen(false);
  }

  async function handleUploadGroupImage(
    e: React.ChangeEvent<HTMLInputElement>,
    target: 'new-dp' | 'edit-dp' | 'edit-wall'
  ) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      onNotify('Please select a photo from your gallery.');
      return;
    }
    if (target === 'new-dp') setNewGroupDpUploading(true);
    if (target === 'edit-dp') setEditGroupDpUploading(true);
    if (target === 'edit-wall') setEditGroupWallUploading(true);
    try {
      const up = await uploadFilesToCloud([file], 'gallery', 'public');
      const url = up.items[0]?.url;
      if (!url) throw new Error('Upload failed');
      if (target === 'new-dp') {
        setNewGroupIconUrl(url);
        onNotify('Group DP added from gallery!');
      } else if (target === 'edit-dp') {
        setEditGroupIconUrl(url);
        onNotify('Group DP ready — tap Save & Sync Group to apply.');
      } else {
        setEditGroupWallpaper(url);
        onNotify('Group wallpaper ready — tap Save & Sync Group to apply.');
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to upload photo');
    } finally {
      if (target === 'new-dp') setNewGroupDpUploading(false);
      if (target === 'edit-dp') setEditGroupDpUploading(false);
      if (target === 'edit-wall') setEditGroupWallUploading(false);
    }
  }

  async function handleCreateGroup(e: React.FormEvent) {
    e.preventDefault();
    if (!currentUser) return;
    if (newGroupName.trim().length < 2) {
      onNotify('Group name must be at least 2 characters.');
      return;
    }
    if (!canUseGroupTheme(newGroupThemeId, isPremium)) {
      onNotify('Selected theme requires VIBE TRIBE Premium.');
      return;
    }
    setCreatingGroup(true);
    try {
      const createdName = newGroupName.trim();
      const res = await apiFetch<{ id: string; inviteCode?: string }>('/api/groups', {
        method: 'POST',
        body: JSON.stringify({
          name: createdName,
          description: newGroupDesc.trim(),
          emoji: newGroupEmoji.trim() || '💬',
          iconUrl: newGroupIconUrl.trim(),
          themeId: newGroupThemeId,
          memberIds: newGroupMemberIds,
        }),
      });
      setCreateGroupOpen(false);
      setNewGroupName('');
      setNewGroupDesc('');
      setNewGroupIconUrl('');
      setNewGroupMemberIds([]);
      await loadGroups();
      setChatTab('groups');
      setActiveGroupId(res.id);
      setMobileThreadOpen(true);
      if (res.inviteCode) {
        setCreatedShareGroup({ name: createdName, inviteCode: res.inviteCode });
      }
      onNotify('Group created! Share the invite link on WhatsApp or Instagram.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to create group');
    } finally {
      setCreatingGroup(false);
    }
  }

  async function handleJoinGroup(groupId: string) {
    try {
      await apiFetch(`/api/groups/${groupId}/join`, { method: 'POST' });
      await loadGroupDetail(groupId);
      await loadGroups();
      onNotify('Joined group chat!');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to join group');
    }
  }

  async function handleSendGroupText(outgoing: string) {
    if (!currentUser || !activeGroupId || !outgoing.trim()) return;
    const replyToId = replyingTo?.scope === 'group' ? replyingTo.id : undefined;
    const cleanOut = outgoing.trim();
    try {
      const enc = await encryptGroupText(
        currentUser.id,
        activeGroupId,
        groupMembers.map((m) => m.userId),
        cleanOut
      );
      const res = await apiFetch<{ message: GroupMessage }>(`/api/groups/${activeGroupId}/messages`, {
        method: 'POST',
        body: JSON.stringify({ text: enc.text, replyToId }),
      });
      lastMsgSentByMeRef.current = true;
      const localMsg = { ...res.message, text: cleanOut };
      setGroupMessages((prev) =>
        prev.some((x) => x.id === localMsg.id) ? prev : [...prev, localMsg]
      );
      setGroupText('');
      if (replyingTo?.scope === 'group') setReplyingTo(null);
      loadGroups();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to send group message');
    }
  }

  async function handleAttachGroupFile(e: React.ChangeEvent<HTMLInputElement>) {
    setAttachMenuScope(null);
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (!files.length || !activeGroupId || !currentUser) return;
    const replyToId = replyingTo?.scope === 'group' ? replyingTo.id : undefined;
    try {
      const up = await uploadFilesToCloud(files, 'chat', 'friends');
      for (const item of up.items) {
        const res = await apiFetch<{ message: GroupMessage }>(`/api/groups/${activeGroupId}/messages`, {
          method: 'POST',
          body: JSON.stringify({
            text: '',
            mediaUrl: item.url,
            mediaType: item.mediaType,
            fileName: item.originalName,
            replyToId,
          }),
        });
        setGroupMessages((prev) =>
          prev.some((x) => x.id === res.message.id) ? prev : [...prev, res.message]
        );
      }
      if (replyingTo?.scope === 'group') setReplyingTo(null);
      loadGroups();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Group file upload failed');
    }
  }

  async function handleSaveGroupSettings(e: React.FormEvent) {
    e.preventDefault();
    if (!activeGroupId || !activeGroup) return;
    if (!canEditGroupSettings(activeGroup.myRole)) {
      onNotify('Only group admins can change shared group settings.');
      return;
    }
    if (!canUseGroupTheme(editGroupThemeId, isPremium)) {
      onNotify('Selected theme requires VIBE TRIBE Premium.');
      onUnlockClick();
      return;
    }
    setSavingGroup(true);
    try {
      await apiFetch(`/api/groups/${activeGroupId}`, {
        method: 'PATCH',
        body: JSON.stringify({
          name: editGroupName.trim(),
          description: editGroupDesc.trim(),
          emoji: editGroupEmoji.trim() || '💬',
          iconUrl: editGroupIconUrl.trim(),
          announcement: editGroupAnnouncement.trim(),
          themeId: editGroupThemeId,
          wallpaperUrl: editGroupWallpaper.trim(),
          bgColor: editGroupBgColor.trim(),
        }),
      });
      await loadGroupDetail(activeGroupId);
      await loadGroups();
      setGroupSettingsOpen(false);
      onNotify('Group settings, DP & theme synced for all members!');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to update group settings');
    } finally {
      setSavingGroup(false);
    }
  }

  async function handleAddMemberByHandle(e: React.FormEvent) {
    e.preventDefault();
    if (!activeGroupId || !addMemberHandle.trim()) return;
    try {
      await apiFetch(`/api/groups/${activeGroupId}/members`, {
        method: 'POST',
        body: JSON.stringify({ usernameOrId: addMemberHandle.trim() }),
      });
      setAddMemberHandle('');
      await loadGroupDetail(activeGroupId);
      await loadGroups();
      onNotify('Member added to group!');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to add member');
    }
  }

  async function handleRemoveGroupMember(targetUserId: string, displayName: string) {
    if (!activeGroupId) return;
    try {
      await apiFetch(`/api/groups/${activeGroupId}/members/${targetUserId}`, { method: 'DELETE' });
      await loadGroupDetail(activeGroupId);
      await loadGroups();
      onNotify(`Removed ${displayName} from the group.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to remove member');
    }
  }

  async function handleChangeMemberRole(targetUserId: string, role: 'admin' | 'member') {
    if (!activeGroupId) return;
    try {
      await apiFetch(`/api/groups/${activeGroupId}/members/${targetUserId}/role`, {
        method: 'PATCH',
        body: JSON.stringify({ role }),
      });
      await loadGroupDetail(activeGroupId);
      await loadGroups();
      onNotify(role === 'admin' ? 'Promoted to Group Admin!' : 'Admin demoted to Member.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to update role');
    }
  }

  async function handleUpdateGroupNotifications(next: Partial<GroupNotificationPrefs>) {
    if (!activeGroupId) return;
    try {
      const res = await apiFetch<{ notifications: GroupNotificationPrefs }>(
        `/api/groups/${activeGroupId}/notifications`,
        { method: 'PATCH', body: JSON.stringify(next) }
      );
      setActiveGroup((prev) => (prev ? { ...prev, notifications: res.notifications } : prev));
      setGroups((prev) =>
        prev.map((g) => (g.id === activeGroupId ? { ...g, notifications: res.notifications } : g))
      );
      onNotify('Group notification preferences updated.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to update notification settings');
    }
  }

  async function handleResetInviteLink() {
    if (!activeGroupId) return;
    try {
      const res = await apiFetch<{ inviteCode: string }>(`/api/groups/${activeGroupId}/invite/reset`, {
        method: 'POST',
      });
      setActiveGroup((prev) => (prev ? { ...prev, inviteCode: res.inviteCode } : prev));
      setGroups((prev) =>
        prev.map((g) => (g.id === activeGroupId ? { ...g, inviteCode: res.inviteCode } : g))
      );
      onNotify('Invite link reset! Old links no longer work.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to reset invite link');
    }
  }

  async function handleLeaveGroup() {
    if (!activeGroupId || !currentUser) return;
    try {
      await apiFetch(`/api/groups/${activeGroupId}/members/${currentUser.id}`, { method: 'DELETE' });
      setGroupSettingsOpen(false);
      setActiveGroup(null);
      setActiveGroupId(null);
      setMobileThreadOpen(false);
      await loadGroups();
      onNotify('You left the group.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to leave group');
    }
  }

  async function handleDeleteGroup() {
    if (!activeGroupId) return;
    try {
      await apiFetch(`/api/groups/${activeGroupId}`, { method: 'DELETE' });
      setGroupSettingsOpen(false);
      setActiveGroup(null);
      setActiveGroupId(null);
      setMobileThreadOpen(false);
      await loadGroups();
      onNotify('Group deleted permanently.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to delete group');
    }
  }

  async function handleJoinGroupByCode() {
    if (!invitePreview) return;
    if (invitePreview.alreadyMember) {
      setActiveGroupId(invitePreview.id);
      setChatTab('groups');
      setMobileThreadOpen(true);
      setInvitePreview(null);
      return;
    }
    setJoiningByCode(true);
    try {
      const res = await apiFetch<{ groupId: string }>('/api/groups/join-by-code', {
        method: 'POST',
        body: JSON.stringify({ code: invitePreview.inviteCode }),
      });
      await loadGroups();
      setChatTab('groups');
      setActiveGroupId(res.groupId);
      setMobileThreadOpen(true);
      setInvitePreview(null);
      onNotify('Joined group via invite link!');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to join group');
    } finally {
      setJoiningByCode(false);
    }
  }

  const activeGroupTheme =
    GROUP_THEMES.find((gt) => gt.id === (groupSettingsOpen ? editGroupThemeId : activeGroup?.themeId)) ||
    GROUP_THEMES[0];

  if (!currentUser) {
    return (
      <div className="fixed inset-0 z-30 bg-[#0B0A1A] flex flex-col">
        <div
          style={{ paddingTop: 'var(--vt-safe-top)' }}
          className="border-b border-white/10 bg-[#0E0C20]"
        >
          <div className="h-16 px-4 sm:px-6 flex items-center justify-between">
            <button
              type="button"
              onClick={onBack}
              className="min-h-[40px] px-3 rounded-xl hover:bg-white/10 text-sm font-medium text-white flex items-center gap-2"
            >
              <ArrowLeft className="w-5 h-5" /> Back to Feed
            </button>
            <span className="font-display font-bold text-white">VIBE TRIBE Direct</span>
            <span className="w-20" />
          </div>
        </div>
        <div className="flex-1 flex items-center justify-center p-6">
          <div className="max-w-md w-full rounded-3xl bg-[#131026] border border-white/10 p-8 text-center space-y-5">
            <div className="w-20 h-20 mx-auto rounded-full border-2 border-violet-400/60 bg-violet-500/10 flex items-center justify-center">
              <MessageCircle className="w-9 h-9 text-violet-300" />
            </div>
            <div className="space-y-2">
              <h2 className="font-display text-2xl font-bold text-white">Your Direct Messages</h2>
              <p className="text-sm text-slate-300">
                Sign in to message friends full-screen, share photos &amp; videos, and make free voice or video calls.
              </p>
            </div>
            <button
              type="button"
              onClick={onRequireAuth}
              className="w-full min-h-[46px] px-6 rounded-2xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-sm font-semibold text-white"
            >
              {t.signIn}
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      data-testid="fullscreen-instagram-chat"
      className="fixed inset-0 z-30 bg-[#0B0A1A] flex flex-col overflow-hidden"
    >
      {/* Instagram-style Edge-to-Edge Full-Screen DM Split Layout */}
      <div className="flex-1 flex min-h-0 w-full">
        {/* Left Inbox Sidebar (Full-screen on mobile when no active thread open; fixed sidebar on desktop) */}
        <aside
          className={`w-full md:w-[340px] lg:w-[390px] h-full border-r border-white/10 bg-[#0E0C20] flex-col shrink-0 ${
            mobileThreadOpen && ((chatTab === 'direct' && activePeer) || (chatTab === 'groups' && activeGroup))
              ? 'hidden md:flex'
              : 'flex'
          }`}
        >
          {/* Inbox Header */}
          <div
            style={{ paddingTop: 'var(--vt-safe-top)' }}
            className="border-b border-white/10 shrink-0"
          >
            <div className="h-16 px-4 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <button
                type="button"
                onClick={onBack}
                aria-label="Back to feed"
                className="min-h-[40px] min-w-[40px] rounded-full hover:bg-white/10 text-white flex items-center justify-center shrink-0"
              >
                <ArrowLeft className="w-5 h-5" />
              </button>
              <div className="min-w-0">
                <h1 className="font-display text-base font-bold text-white truncate flex items-center gap-1">
                  <span className="truncate">@{currentUser.username}</span>
                  {currentUser.isPremium && <VerifiedBlueBadge size="xs" />}
                </h1>
                <p className="text-[11px] text-slate-400 leading-none mt-0.5">
                  {chatTab === 'groups' ? 'Group Conversations' : 'Direct Messages'}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {chatTab === 'groups' && (
                <button
                  type="button"
                  onClick={() => setCreateGroupOpen(true)}
                  aria-label="Create new group"
                  className="min-h-[36px] px-2.5 rounded-full bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-white text-xs font-semibold flex items-center gap-1"
                >
                  <Plus className="w-3.5 h-3.5" /> New
                </button>
              )}
              <button
                type="button"
                onClick={() => setShowCallHistory((s) => !s)}
                className={`min-h-[36px] px-3 rounded-full text-xs font-medium flex items-center gap-1.5 transition-colors shrink-0 ${
                  showCallHistory
                    ? 'bg-violet-500/25 text-violet-200 border border-violet-400/30'
                    : 'bg-white/5 hover:bg-white/10 text-slate-200'
                }`}
              >
                <PhoneMissed className="w-3.5 h-3.5" />
                {showCallHistory ? 'Chats' : 'Calls'}
              </button>
            </div>
            </div>
          </div>

          {/* Direct | Groups Switcher */}
          {!showCallHistory && (
            <div className="px-4 pt-3 shrink-0">
              <div className="grid grid-cols-2 gap-1.5 p-1 rounded-2xl bg-[#15112B] border border-white/10 text-xs font-semibold">
                <button
                  type="button"
                  onClick={() => setChatTab('direct')}
                  className={`h-8 rounded-xl flex items-center justify-center gap-1.5 transition-colors ${
                    chatTab === 'direct'
                      ? 'bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-white'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  <MessageCircle className="w-3.5 h-3.5" />
                  Direct ({conversations.length})
                </button>
                <button
                  type="button"
                  onClick={() => setChatTab('groups')}
                  className={`h-8 rounded-xl flex items-center justify-center gap-1.5 transition-colors ${
                    chatTab === 'groups'
                      ? 'bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-white'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  <Users className="w-3.5 h-3.5" />
                  Groups ({groups.length})
                </button>
              </div>
            </div>
          )}

          {/* Search Bar inside Inbox */}
          {!showCallHistory && (
            <div className="px-4 py-3 border-b border-white/5 shrink-0">
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  value={inboxQuery}
                  onChange={(e) => setInboxQuery(e.target.value)}
                  placeholder={chatTab === 'groups' ? 'Search groups...' : 'Search people or messages...'}
                  aria-label="Search direct messages or groups"
                  className="w-full h-10 pl-10 pr-8 rounded-full bg-[#171330] border border-white/10 focus:border-violet-400 text-xs text-white placeholder:text-slate-400 outline-none"
                />
                {inboxQuery && (
                  <button
                    type="button"
                    onClick={() => setInboxQuery('')}
                    aria-label="Clear search"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-white"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Instagram-style 24h Notes Floating Bubble Bar */}
          {!showCallHistory && chatTab === 'direct' && !inboxQuery.trim() && (
            <InstagramNotesBar
              currentUser={currentUser}
              onNotify={onNotify}
              onReplyToUser={(userId, initialText) => {
                const match = conversations.find((c) => c.peer.id === userId)?.peer;
                if (match) {
                  selectPeer(match);
                  setText(initialText);
                } else {
                  setActivePeerId(userId);
                  setText(initialText);
                  setMobileThreadOpen(true);
                }
              }}
            />
          )}

          {/* Instagram-style Active Friends Quick Strip */}
          {!showCallHistory && chatTab === 'direct' && !inboxQuery.trim() && conversations.length > 0 && (
            <div className="px-4 py-3 border-b border-white/5 flex items-center gap-3 overflow-x-auto shrink-0">
              {conversations.slice(0, 10).map((conv) => (
                <button
                  key={`strip-${conv.peer.id}`}
                  type="button"
                  onClick={() => selectPeer(conv.peer)}
                  className="flex flex-col items-center gap-1 shrink-0 w-14 group"
                >
                  <Avatar
                    src={conv.peer.avatarUrl}
                    name={conv.peer.displayName}
                    size="md"
                    frame={conv.peer.profileFrame}
                    online={conv.peer.online}
                  />
                  <span className="text-[11px] text-slate-300 group-hover:text-white truncate w-full text-center">
                    {conv.peer.displayName.split(' ')[0]}
                  </span>
                </button>
              ))}
            </div>
          )}

          {/* Scrollable Conversations / Groups / Call History */}
          {showCallHistory ? (
            <div className="flex-1 overflow-y-auto p-3 space-y-2">
              {calls.length === 0 ? (
                <p className="text-xs text-slate-400 py-10 text-center">No voice or video calls yet.</p>
              ) : (
                calls.map((c) => (
                  <div
                    key={c.id}
                    className="p-3 rounded-2xl bg-[#141028] border border-white/5 flex items-center justify-between text-xs"
                  >
                    <div>
                      <p className="font-semibold text-white">
                        {c.caller_id === currentUser.id ? c.callee_name : c.caller_name}
                      </p>
                      <p className="text-slate-400 mt-0.5">
                        {c.call_type} · {c.status} · {formatRelativeTime(c.started_at)}
                      </p>
                    </div>
                    <span className="font-mono tabular-nums text-violet-300">{c.duration_sec}s</span>
                  </div>
                ))
              )}
            </div>
          ) : chatTab === 'groups' ? (
            <div className="flex-1 overflow-y-auto px-2 py-2 space-y-1.5">
              <div className="px-1.5 pb-1">
                <button
                  type="button"
                  onClick={() => setCreateGroupOpen(true)}
                  className="w-full min-h-[40px] px-3 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-white text-xs font-semibold flex items-center justify-center gap-1.5 shadow"
                >
                  <Plus className="w-4 h-4" /> Create New Group {isPremium ? '(30+ Themes Unlocked)' : ''}
                </button>
              </div>
              {groups
                .filter((g) => {
                  const q = inboxQuery.trim().toLowerCase();
                  if (!q) return true;
                  return g.name.toLowerCase().includes(q) || (g.description || '').toLowerCase().includes(q);
                })
                .map((g) => {
                  const themeObj = GROUP_THEMES.find((gt) => gt.id === g.themeId) || GROUP_THEMES[0];
                  const selected = g.id === activeGroupId;
                  return (
                    <button
                      key={g.id}
                      type="button"
                      onClick={() => selectGroup(g)}
                      className={`w-full px-3 py-2.5 rounded-2xl flex items-center justify-between gap-3 text-left transition-colors ${
                        selected ? 'bg-white/10' : 'hover:bg-white/5'
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        {g.iconUrl ? (
                          <div className="relative w-11 h-11 shrink-0">
                            <img
                              src={g.iconUrl}
                              alt={g.name}
                              className="w-11 h-11 rounded-full object-cover border border-white/20 shadow"
                            />
                            <span
                              style={{ background: g.bgColor && g.bgColor !== '#0B0F1E' ? g.bgColor : themeObj.ownBubbleBg }}
                              className="absolute -bottom-0.5 -right-0.5 w-5 h-5 rounded-full flex items-center justify-center text-[10px] border border-[#0E0C20]"
                            >
                              {g.emoji || themeObj.badgeEmoji}
                            </span>
                          </div>
                        ) : (
                          <span
                            style={{ background: g.bgColor && g.bgColor !== '#0B0F1E' ? g.bgColor : themeObj.ownBubbleBg }}
                            className="w-11 h-11 rounded-full flex items-center justify-center text-lg shrink-0 shadow"
                          >
                            {g.emoji || themeObj.badgeEmoji}
                          </span>
                        )}
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-white truncate flex items-center gap-1.5">
                            <span className="truncate">{g.name}</span>
                            {g.myRole === 'owner' && (
                              <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-400/25 text-amber-200 inline-flex items-center gap-0.5 shrink-0">
                                <Crown className="w-2.5 h-2.5" /> Owner
                              </span>
                            )}
                            {g.myRole === 'admin' && (
                              <span className="text-[10px] px-1.5 py-0.5 rounded bg-violet-400/25 text-violet-200 shrink-0">
                                Admin
                              </span>
                            )}
                            {(g.notifications?.dndEnabled || g.notifications?.muteMessages) && (
                              <BellOff className="w-3 h-3 text-slate-400 shrink-0" />
                            )}
                          </p>
                          <p className="text-xs text-slate-400 truncate mt-0.5">
                            {g.lastMessage
                              ? `${g.lastMessage.senderName}: ${g.lastMessage.text}`
                              : g.description || `${g.membersCount} members · ${themeObj.name}`}
                          </p>
                        </div>
                      </div>
                      <span className="text-[10px] text-slate-400 shrink-0">{g.membersCount}</span>
                    </button>
                  );
                })}
            </div>
          ) : (
            <div className="flex-1 overflow-y-auto px-2 py-2 space-y-0.5">
              {filteredConversations.length === 0 && extraDirectoryPeople.length === 0 ? (
                <div className="text-center py-12 px-4 space-y-2">
                  <p className="text-sm font-medium text-white">No chats yet</p>
                  <p className="text-xs text-slate-400">
                    Follow someone (or have them follow you) first — then search their @username or message them from their profile.
                  </p>
                </div>
              ) : (
                <>
                  {filteredConversations.map((conv) => {
                    const selected = conv.peer.id === activePeerId;
                    return (
                      <button
                        key={conv.peer.id}
                        type="button"
                        onClick={() => selectPeer(conv.peer)}
                        className={`w-full px-3 py-2.5 rounded-2xl flex items-center justify-between gap-3 text-left transition-colors ${
                          selected
                            ? 'bg-white/10'
                            : 'hover:bg-white/5'
                        }`}
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <Avatar
                            src={conv.peer.avatarUrl}
                            name={conv.peer.displayName}
                            size="md"
                            frame={conv.peer.profileFrame}
                            online={conv.peer.online}
                          />
                          <div className="min-w-0">
                            <p
                              className={`text-sm truncate flex items-center gap-1 ${
                                conv.unreadCount > 0 ? 'font-bold text-white' : 'font-semibold text-slate-100'
                              }`}
                            >
                              <span className="truncate">{conv.peer.displayName}</span>
                              {conv.peer.isPremium && <VerifiedBlueBadge size="xs" />}
                            </p>
                            <p
                              className={`text-xs truncate mt-0.5 ${
                                conv.unreadCount > 0 ? 'text-white font-medium' : 'text-slate-400'
                              }`}
                            >
                              {conv.lastMessage?.text
                                ? conv.lastMessage.text
                                : conv.peer.online
                                ? 'Active now'
                                : `@${conv.peer.username}`}
                            </p>
                          </div>
                        </div>

                        <div className="flex flex-col items-end gap-1 shrink-0">
                          {conv.lastMessage?.createdAt && (
                            <span className="text-[10px] text-slate-400">
                              {formatRelativeTime(conv.lastMessage.createdAt)}
                            </span>
                          )}
                          {conv.unreadCount > 0 && (
                            <span className="min-w-[20px] h-[20px] px-1.5 rounded-full bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-white text-[10px] font-bold flex items-center justify-center tabular-nums">
                              {conv.unreadCount}
                            </span>
                          )}
                        </div>
                      </button>
                    );
                  })}

                  {extraDirectoryPeople.length > 0 && (
                    <div className="pt-2 mt-2 border-t border-white/10 space-y-1">
                      <p className="px-3 text-[11px] font-semibold text-violet-300">More people on VIBE TRIBE</p>
                      {extraDirectoryPeople.map((u) => (
                        <button
                          key={u.id}
                          type="button"
                          onClick={() =>
                            selectPeer({
                              id: u.id,
                              username: u.username,
                              displayName: u.displayName,
                              avatarUrl: u.avatarUrl,
                              vipBadge: u.vipBadge,
                              profileFrame: u.profileFrame,
                              isPremium: u.isPremium,
                              online: Boolean(u.online),
                              isFollowing: u.isFollowing,
                              followsMe: u.followsMe,
                              canMessage: u.canMessage ?? Boolean(u.isFollowing || u.followsMe),
                            })
                          }
                          className="w-full px-3 py-2.5 rounded-2xl flex items-center justify-between gap-3 text-left hover:bg-white/5"
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <Avatar
                              src={u.avatarUrl}
                              name={u.displayName}
                              size="md"
                              frame={u.profileFrame}
                              online={u.online}
                            />
                            <div className="min-w-0">
                              <p className="text-sm font-semibold text-white truncate flex items-center gap-1">
                                <span className="truncate">{u.displayName}</span>
                                {u.isPremium && <VerifiedBlueBadge size="xs" />}
                              </p>
                              <p className="text-xs text-slate-400 truncate">@{u.username}</p>
                            </div>
                          </div>
                          <span className="text-xs font-medium text-pink-300">Message</span>
                        </button>
                      ))}
                    </div>
                  )}
                </>
              )}
            </div>
          )}
        </aside>

        {/* Right Active Full-Screen Instagram-style DM or Group Conversation Pane */}
        <section
          className={`flex-1 h-full flex-col bg-[#0B0A1A] min-w-0 ${
            mobileThreadOpen && ((chatTab === 'direct' && activePeer) || (chatTab === 'groups' && activeGroup))
              ? 'flex'
              : 'hidden md:flex'
          }`}
        >
          {chatTab === 'groups' && activeGroup ? (
            (() => {
              const previewWallpaper = groupSettingsOpen ? editGroupWallpaper : activeGroup.wallpaperUrl;
              const previewDp = groupSettingsOpen ? editGroupIconUrl : activeGroup.iconUrl;
              const previewBg = groupSettingsOpen ? editGroupBgColor : activeGroup.bgColor;
              const previewEmoji = groupSettingsOpen ? editGroupEmoji : activeGroup.emoji;
              const resolvedBackground = previewWallpaper
                ? `linear-gradient(rgba(8,6,18,0.68), rgba(8,6,18,0.82)), url(${previewWallpaper}) center/cover`
                : previewBg && previewBg !== '#0B0F1E' && activeGroupTheme.id === 'dark-premium'
                  ? `radial-gradient(circle at top right, ${previewBg}e6, #080614 75%)`
                  : activeGroupTheme.bgGradient;
              return (
            <div
              className="flex-1 h-full flex flex-col min-h-0"
              style={{
                background: resolvedBackground,
                color: activeGroupTheme.textColor,
              }}
            >
              {/* Group Sticky Header */}
              <header
                style={{
                  backgroundColor: activeGroupTheme.headerBg,
                  paddingTop: 'var(--vt-safe-top)',
                }}
                className="min-h-16 px-4 sm:px-6 py-2 border-b border-white/10 backdrop-blur-md flex items-center justify-between gap-3 shrink-0"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <button
                    type="button"
                    onClick={() => setMobileThreadOpen(false)}
                    aria-label="Back to groups list"
                    className="md:hidden min-h-[40px] min-w-[40px] rounded-full hover:bg-white/10 text-white flex items-center justify-center shrink-0"
                  >
                    <ArrowLeft className="w-5 h-5" />
                  </button>
                  {previewDp ? (
                    <div className="relative w-10 h-10 shrink-0">
                      <img
                        src={previewDp}
                        alt={activeGroup.name}
                        className="w-10 h-10 rounded-full object-cover border border-white/25"
                      />
                      <span
                        style={{ background: previewBg && previewBg !== '#0B0F1E' ? previewBg : activeGroupTheme.ownBubbleBg }}
                        className="absolute -bottom-0.5 -right-0.5 w-4 h-4 rounded-full flex items-center justify-center text-[9px] border border-[#0B0A1A]"
                      >
                        {previewEmoji || activeGroupTheme.badgeEmoji}
                      </span>
                    </div>
                  ) : (
                    <span
                      style={{ background: previewBg && previewBg !== '#0B0F1E' ? previewBg : activeGroupTheme.ownBubbleBg }}
                      className="w-10 h-10 rounded-full flex items-center justify-center text-lg shrink-0"
                    >
                      {previewEmoji || activeGroupTheme.badgeEmoji}
                    </span>
                  )}
                  <div className="min-w-0">
                    <p className="text-sm sm:text-base font-semibold text-white truncate flex items-center gap-1.5">
                      <span className="truncate">{activeGroup.name}</span>
                      <span
                        title="End-to-End Encrypted Group Chat (AES-256-GCM)"
                        className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-500/15 border border-emerald-400/30 text-[9px] font-semibold text-emerald-300 shrink-0"
                      >
                        <Lock className="w-2.5 h-2.5" />
                        E2EE
                      </span>
                    </p>
                    <p className="text-[11px] text-slate-300 truncate">
                      {activeGroup.membersCount} members · {activeGroup.description || `${activeGroupTheme.name} Theme`}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  {activeGroup.inviteCode && (
                    <button
                      type="button"
                      aria-label="Share group invite link"
                      onClick={() =>
                        setCreatedShareGroup({
                          name: activeGroup.name,
                          inviteCode: activeGroup.inviteCode || '',
                        })
                      }
                      className="min-h-[38px] min-w-[38px] px-2.5 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-xs font-semibold text-white flex items-center justify-center"
                    >
                      <Link2 className="w-4 h-4" />
                    </button>
                  )}
                  {!activeGroup.myRole ? (
                    <button
                      type="button"
                      onClick={() => handleJoinGroup(activeGroup.id)}
                      className="min-h-[38px] px-4 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-xs font-semibold text-white"
                    >
                      Join Group
                    </button>
                  ) : (
                    <button
                      type="button"
                      data-testid="group-customize-btn"
                      onClick={() => setGroupSettingsOpen((o) => !o)}
                      className="min-h-[38px] px-3.5 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-xs font-semibold text-white flex items-center gap-1.5"
                    >
                      <Palette className="w-4 h-4" />
                      <span className="hidden sm:inline">Manage</span>
                    </button>
                  )}
                </div>
              </header>

              {/* Pinned Announcement */}
              {activeGroup.announcement && (
                <div className="px-4 sm:px-6 py-2 bg-black/35 border-b border-white/10 text-xs flex items-center gap-2">
                  <Megaphone className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                  <span className="truncate text-amber-100">{activeGroup.announcement}</span>
                </div>
              )}

              {/* Group Customization Drawer (DP, Wallpaper, Info, Members & 30 Themes) */}
              {groupSettingsOpen && (
                <div className="p-4 sm:p-5 bg-[#120E24]/95 border-b border-white/15 max-h-[68vh] overflow-y-auto space-y-4">
                  <div className="flex items-center justify-between">
                    <h3 className="font-display text-sm font-bold text-white flex items-center gap-2">
                      <Palette className="w-4 h-4 text-pink-300" />
                      Customize Group, DP &amp; 30 Themes
                      {!canEditGroupSettings(activeGroup.myRole) && (
                        <span className="text-[11px] font-normal text-amber-300">(Admin-only edit)</span>
                      )}
                    </h3>
                    <button
                      type="button"
                      onClick={() => setGroupSettingsOpen(false)}
                      aria-label="Close group settings"
                      className="p-1 text-slate-400 hover:text-white"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  <GroupManagementSections
                    group={activeGroup}
                    members={groupMembers}
                    currentUserId={currentUser.id}
                    addMemberHandle={addMemberHandle}
                    onChangeAddMemberHandle={setAddMemberHandle}
                    onAddMember={handleAddMemberByHandle}
                    onRemoveMember={handleRemoveGroupMember}
                    onChangeMemberRole={handleChangeMemberRole}
                    onUpdateNotifications={handleUpdateGroupNotifications}
                    onResetInviteLink={handleResetInviteLink}
                    onLeaveGroup={handleLeaveGroup}
                    onDeleteGroup={handleDeleteGroup}
                    onNotify={onNotify}
                  />

                  {canEditGroupSettings(activeGroup.myRole) && (
                    <>

                      <form onSubmit={handleSaveGroupSettings} className="space-y-3">
                        {/* Group DP Upload from Phone/Gallery */}
                        <div className="p-3 rounded-2xl bg-[#0B0918] border border-white/10 flex flex-wrap items-center justify-between gap-3">
                          <div className="flex items-center gap-3 min-w-0">
                            {editGroupIconUrl ? (
                              <img
                                src={editGroupIconUrl}
                                alt="Group DP preview"
                                className="w-12 h-12 rounded-full object-cover border border-violet-400/50 shrink-0"
                              />
                            ) : (
                              <span
                                style={{ background: activeGroupTheme.ownBubbleBg }}
                                className="w-12 h-12 rounded-full flex items-center justify-center text-xl shrink-0"
                              >
                                {editGroupEmoji || '💬'}
                              </span>
                            )}
                            <div className="min-w-0">
                              <p className="text-xs font-semibold text-white">Group Profile Photo (DP)</p>
                              <p className="text-[11px] text-slate-400 truncate">
                                Pick any photo from your gallery
                              </p>
                            </div>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <input
                              ref={editGroupDpInputRef}
                              type="file"
                              accept="image/*"
                              data-testid="edit-group-dp-input"
                              className="hidden"
                              onChange={(e) => handleUploadGroupImage(e, 'edit-dp')}
                            />
                            <button
                              type="button"
                              disabled={editGroupDpUploading}
                              onClick={() => editGroupDpInputRef.current?.click()}
                              className="h-8 px-3 rounded-xl bg-violet-500/20 hover:bg-violet-500/30 border border-violet-400/40 text-xs font-semibold text-violet-100 flex items-center gap-1.5"
                            >
                              <ImageIcon className="w-3.5 h-3.5" />
                              {editGroupDpUploading ? 'Uploading...' : 'Gallery DP'}
                            </button>
                            {editGroupIconUrl && (
                              <button
                                type="button"
                                onClick={() => setEditGroupIconUrl('')}
                                className="h-8 px-2.5 rounded-xl bg-white/5 hover:bg-white/15 text-[11px] text-slate-300"
                              >
                                Remove
                              </button>
                            )}
                          </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                          <input
                            type="text"
                            value={editGroupName}
                            onChange={(e) => setEditGroupName(e.target.value)}
                            placeholder="Group name"
                            className="h-9 px-3 rounded-xl bg-[#0B0918] border border-white/10 text-xs text-white sm:col-span-2"
                          />
                          <input
                            type="text"
                            value={editGroupEmoji}
                            onChange={(e) => setEditGroupEmoji(e.target.value)}
                            placeholder="Emoji"
                            maxLength={6}
                            className="h-9 px-3 rounded-xl bg-[#0B0918] border border-white/10 text-xs text-white text-center"
                          />
                        </div>

                        {/* Quick Emoji Chips */}
                        <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
                          {['💬', '🔥', '👑', '🎧', '🎮', '✨', '💎', '🖤', '🚀', '🌸'].map((em) => (
                            <button
                              key={`edit-em-${em}`}
                              type="button"
                              onClick={() => setEditGroupEmoji(em)}
                              className={`min-w-[32px] h-8 px-2 rounded-lg text-sm border transition-colors ${
                                editGroupEmoji === em
                                  ? 'bg-pink-500/25 border-pink-400'
                                  : 'bg-[#0B0918] border-white/10 hover:bg-white/10'
                              }`}
                            >
                              {em}
                            </button>
                          ))}
                        </div>

                        <input
                          type="text"
                          value={editGroupDesc}
                          onChange={(e) => setEditGroupDesc(e.target.value)}
                          placeholder="Group bio / description..."
                          maxLength={240}
                          className="w-full h-9 px-3 rounded-xl bg-[#0B0918] border border-white/10 text-xs text-white"
                        />

                        <input
                          type="text"
                          value={editGroupAnnouncement}
                          onChange={(e) => setEditGroupAnnouncement(e.target.value)}
                          placeholder="Pinned announcement message..."
                          className="w-full h-9 px-3 rounded-xl bg-[#0B0918] border border-white/10 text-xs text-white"
                        />

                        {/* Group Chat Wallpaper from Gallery + Accent Color */}
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                          <div className="p-2.5 rounded-2xl bg-[#0B0918] border border-white/10 flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2 min-w-0">
                              {editGroupWallpaper ? (
                                <img
                                  src={editGroupWallpaper}
                                  alt="Wallpaper preview"
                                  className="w-9 h-9 rounded-lg object-cover border border-white/15 shrink-0"
                                />
                              ) : (
                                <div className="w-9 h-9 rounded-lg bg-white/5 border border-white/10 flex items-center justify-center shrink-0">
                                  <ImageIcon className="w-4 h-4 text-slate-400" />
                                </div>
                              )}
                              <div className="min-w-0">
                                <p className="text-[11px] font-semibold text-white truncate">Chat Wallpaper</p>
                                <p className="text-[10px] text-slate-400 truncate">
                                  {editGroupWallpaper ? 'Custom photo set' : 'Using theme background'}
                                </p>
                              </div>
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0">
                              <input
                                ref={editGroupWallInputRef}
                                type="file"
                                accept="image/*"
                                data-testid="edit-group-wallpaper-input"
                                className="hidden"
                                onChange={(e) => handleUploadGroupImage(e, 'edit-wall')}
                              />
                              <button
                                type="button"
                                disabled={editGroupWallUploading}
                                onClick={() => editGroupWallInputRef.current?.click()}
                                className="h-8 px-2.5 rounded-lg bg-white/10 hover:bg-white/20 text-[11px] font-semibold text-white"
                              >
                                {editGroupWallUploading ? '...' : 'Gallery'}
                              </button>
                              {editGroupWallpaper && (
                                <button
                                  type="button"
                                  onClick={() => setEditGroupWallpaper('')}
                                  className="h-8 px-2 rounded-lg bg-white/5 hover:bg-white/15 text-[11px] text-slate-300"
                                >
                                  Clear
                                </button>
                              )}
                            </div>
                          </div>

                          <div className="p-2.5 rounded-2xl bg-[#0B0918] border border-white/10 flex items-center justify-between gap-2">
                            <span className="text-[11px] font-semibold text-slate-200 shrink-0">Accent Color</span>
                            <div className="flex items-center gap-1.5 flex-wrap justify-end">
                              {['#0B0F1E', '#4C1D95', '#831843', '#064E3B', '#1E3A8A', '#7C2D12'].map((hex) => (
                                <button
                                  key={hex}
                                  type="button"
                                  aria-label={`Set group accent color ${hex}`}
                                  onClick={() => setEditGroupBgColor(hex)}
                                  style={{ backgroundColor: hex }}
                                  className={`w-5 h-5 rounded-full border ${
                                    editGroupBgColor === hex ? 'border-white ring-2 ring-pink-400/60' : 'border-white/25'
                                  }`}
                                />
                              ))}
                              <input
                                type="color"
                                aria-label="Custom group color picker"
                                value={editGroupBgColor || '#0B0F1E'}
                                onChange={(e) => setEditGroupBgColor(e.target.value)}
                                className="w-6 h-6 rounded cursor-pointer bg-transparent border-0 p-0"
                              />
                            </div>
                          </div>
                        </div>

                        <div>
                          <p className="text-[11px] font-semibold text-violet-300 mb-1.5">
                            Live Theme Preview ({GROUP_THEMES.length} Group Themes)
                          </p>
                          <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5 max-h-44 overflow-y-auto pr-1">
                            {GROUP_THEMES.map((gt) => {
                              const locked = gt.tier === 'premium' && !isPremium;
                              const active = editGroupThemeId === gt.id;
                              return (
                                <button
                                  key={gt.id}
                                  type="button"
                                  onClick={() => {
                                    if (locked) {
                                      onNotify(`${gt.name} requires VIBE TRIBE Premium.`);
                                      onUnlockClick();
                                      return;
                                    }
                                    setEditGroupThemeId(gt.id);
                                  }}
                                  style={{ background: gt.bgGradient }}
                                  className={`p-2 rounded-xl border text-left text-[11px] transition-all ${
                                    active
                                      ? 'border-pink-400 ring-2 ring-pink-400/50 text-white'
                                      : 'border-white/15 text-slate-200'
                                  }`}
                                >
                                  <div className="flex items-center justify-between gap-1">
                                    <span>{gt.badgeEmoji}</span>
                                    {locked && <Lock className="w-3 h-3 text-amber-300" />}
                                  </div>
                                  <p className="font-semibold truncate mt-0.5">{gt.name}</p>
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        <button
                          type="submit"
                          disabled={savingGroup}
                          className="h-10 px-4 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-xs font-semibold text-white"
                        >
                          {savingGroup ? 'Saving...' : 'Save & Sync Group'}
                        </button>
                      </form>
                    </>
                  )}
                </div>
              )}

              {/* Group Messages Stream (Bottom-Anchored Current Message Start) */}
              <div className="relative flex-1 min-h-0 flex flex-col">
              <div
                ref={groupScrollRef}
                data-testid="group-messages-scroll"
                onScroll={(e) => handleThreadScroll(e.currentTarget)}
                className="flex-1 overflow-y-auto px-4 sm:px-6 py-4 flex flex-col"
              >
                <div className="mt-auto space-y-2.5">
                {groupMessages.length === 0 ? (
                  <p className="text-xs text-slate-300 text-center py-8">
                    Welcome to {activeGroup.name}. Send a message, photo, GIF, meme, or emoji!
                  </p>
                ) : (
                  groupMessages.map((gm) => {
                    const isMine = gm.senderId === currentUser.id;
                    const displayCleanText = gm.fileName?.startsWith('shared-post:')
                      ? gm.text.replace(/https?:\/\/\S+\/\?post=\S+/gi, '').trim()
                      : gm.text;
                    const senderLabel = isMine
                      ? 'You'
                      : gm.sender?.customNickname || gm.sender?.displayName || 'Member';
                    const previewTxt = buildReplyPreview({
                      text: displayCleanText,
                      mediaType: gm.mediaType,
                      fileName: gm.fileName,
                    });
                    const menuPayload = {
                      scope: 'group' as const,
                      id: gm.id,
                      isMine,
                      senderName: senderLabel,
                      previewText: previewTxt,
                      reactions: gm.reactions || {},
                    };
                    const reactionEntries = Object.entries(gm.reactions || {}).filter(
                      ([, users]) => users.length > 0
                    );
                    return (
                      <div key={gm.id} className={`group flex items-end gap-2 ${isMine ? 'justify-end' : 'justify-start'}`}>
                        {!isMine && gm.sender && (
                          <Avatar src={gm.sender.avatarUrl} name={gm.sender.displayName} size="xs" />
                        )}
                        <div className={`max-w-[78%] sm:max-w-[65%] space-y-1 flex flex-col ${isMine ? 'items-end' : 'items-start'}`}>
                          {!isMine && gm.sender && (
                            <span className="text-[11px] font-semibold text-slate-200 px-1 inline-flex items-center gap-1">
                              <span>{gm.sender.customNickname || gm.sender.displayName}</span>
                              {gm.sender.isPremium && <VerifiedBlueBadge size="xs" />}
                            </span>
                          )}
                          <div className={`flex items-center gap-1.5 ${isMine ? 'flex-row-reverse' : 'flex-row'}`}>
                            <div
                              onPointerDown={(e) => startLongPress(e, menuPayload)}
                              onPointerMove={handlePointerMoveLongPress}
                              onPointerUp={cancelLongPress}
                              onPointerCancel={cancelLongPress}
                              onContextMenu={(e) => {
                                e.preventDefault();
                                setActionMenuMsg(menuPayload);
                              }}
                              style={{
                                background: isMine ? activeGroupTheme.ownBubbleBg : activeGroupTheme.peerBubbleBg,
                              }}
                              className={`px-4 py-2.5 text-sm space-y-2 border border-white/10 select-none touch-manipulation cursor-pointer ${
                                isMine ? 'rounded-3xl rounded-br-md text-white' : 'rounded-3xl rounded-bl-md'
                              }`}
                            >
                              {gm.replyTo && (
                                <div className="px-2.5 py-1.5 rounded-xl bg-black/30 border-l-2 border-pink-300 text-[11px] space-y-0.5">
                                  <p className="font-semibold text-pink-200 truncate">{gm.replyTo.senderName}</p>
                                  <p className="text-slate-200/90 truncate">{gm.replyTo.text}</p>
                                </div>
                              )}
                              {gm.fileName?.startsWith('shared-post:') && (
                                <div className="px-2.5 py-1 rounded-xl bg-black/25 border border-white/15 text-[11px] font-semibold text-pink-200">
                                  Shared Vibe · @{gm.fileName.split(':')[2] || 'creator'}
                                </div>
                              )}
                              {gm.mediaUrl && renderAttachmentContent(gm.mediaUrl, gm.mediaType, gm.fileName, gm.id, senderLabel, gm.text)}
                              {displayCleanText && gm.mediaType !== 'location' && gm.mediaType !== 'audio' && (
                                <RichMediaTextRenderer text={displayCleanText} />
                              )}
                            </div>

                            <button
                              type="button"
                              onClick={() => setActionMenuMsg(menuPayload)}
                              aria-label="Message options"
                              title="Long-press or click for React, Reply, Delete"
                              className="opacity-70 md:opacity-0 md:group-hover:opacity-100 focus:opacity-100 min-h-[28px] min-w-[28px] rounded-full bg-white/5 hover:bg-white/15 text-slate-300 flex items-center justify-center transition-opacity shrink-0"
                            >
                              <MoreHorizontal className="w-3.5 h-3.5" />
                            </button>
                          </div>

                          {reactionEntries.length > 0 && (
                            <div className="flex flex-wrap gap-1 px-1">
                              {reactionEntries.map(([emoji, userIds]) => {
                                const iReacted = userIds.includes(currentUser.id);
                                return (
                                  <button
                                    key={emoji}
                                    type="button"
                                    onClick={() => handleReactMessage('group', gm.id, emoji)}
                                    className={`px-2 py-0.5 rounded-full text-[11px] flex items-center gap-1 border transition-colors ${
                                      iReacted
                                        ? 'bg-pink-500/30 border-pink-400/60 text-white'
                                        : 'bg-black/40 border-white/15 text-slate-200 hover:bg-white/10'
                                    }`}
                                  >
                                    <span>{emoji}</span>
                                    <span className="font-mono text-[10px]">{userIds.length}</span>
                                  </button>
                                );
                              })}
                            </div>
                          )}

                          <span className="text-[10px] text-slate-300/80 px-1">
                            {formatRelativeTime(gm.createdAt)}
                          </span>
                        </div>
                      </div>
                    );
                  })
                )}
                <div ref={messagesEndRef} />
                </div>
              </div>
              {showJumpToBottom && (
                <button
                  type="button"
                  data-testid="jump-to-latest-btn"
                  onClick={() => scrollActiveThreadToBottom('smooth')}
                  aria-label="Scroll to latest message"
                  className="absolute bottom-3 right-4 z-10 min-h-[36px] px-3 rounded-full bg-[#1C1638]/95 hover:bg-[#251E48] border border-violet-400/45 shadow-xl text-xs font-semibold text-white flex items-center gap-1.5 backdrop-blur-md"
                >
                  <ArrowDown className="w-3.5 h-3.5 text-pink-300" />
                  <span>{unreadWhileUpCount > 0 ? `${unreadWhileUpCount} New` : 'Latest'}</span>
                </button>
              )}
              </div>

              {/* Professional Group Message Composer: Unified Pin Drawer, Full Emoji Keyboard, Voice Note */}
              {activeGroup.myRole && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    handleSendGroupText(groupText);
                  }}
                  className="relative px-3 sm:px-5 pt-2 pb-3 border-t border-white/10 bg-black/45 backdrop-blur-md space-y-2 shrink-0"
                >
                  {replyingTo?.scope === 'group' && (
                    <div className="px-3 py-2 rounded-2xl bg-[#191433] border border-pink-400/35 flex items-center justify-between gap-2 text-xs">
                      <div className="min-w-0">
                        <p className="font-semibold text-pink-200 truncate">
                          Replying to {replyingTo.senderName}
                        </p>
                        <p className="text-slate-300 truncate">{replyingTo.text}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setReplyingTo(null)}
                        aria-label="Cancel reply"
                        className="p-1 text-slate-400 hover:text-white shrink-0"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}

                  {emojiPopoverScope === 'group' && (
                    <div className="mb-1">
                      <EmojiKeyboardPopover
                        open
                        onSelectEmoji={(char) => {
                          setGroupText((prev) => `${prev}${char}`);
                          groupInputRef.current?.focus();
                        }}
                        onOpenRichMediaTab={(tab) => setMediaPickerTarget({ scope: 'group', tab })}
                        onClose={() => setEmojiPopoverScope(null)}
                      />
                    </div>
                  )}

                  {attachMenuScope === 'group' && (
                    <div
                      data-testid="chat-attach-menu"
                      className="mb-1 p-3 rounded-2xl bg-[#16122E] border border-white/15 shadow-2xl grid grid-cols-3 sm:grid-cols-6 gap-2"
                    >
                      <label className="p-2.5 rounded-xl bg-violet-500/15 hover:bg-violet-500/30 border border-violet-400/25 flex flex-col items-center gap-1.5 cursor-pointer text-[11px] font-semibold text-violet-100">
                        <ImageIcon className="w-4 h-4 text-violet-300" />
                        <span>Photo</span>
                        <input
                          type="file"
                          accept="image/*"
                          multiple
                          onChange={handleAttachGroupFile}
                          className="sr-only"
                        />
                      </label>
                      <label className="p-2.5 rounded-xl bg-pink-500/15 hover:bg-pink-500/30 border border-pink-400/25 flex flex-col items-center gap-1.5 cursor-pointer text-[11px] font-semibold text-pink-100">
                        <Film className="w-4 h-4 text-pink-300" />
                        <span>Video</span>
                        <input
                          type="file"
                          accept="video/*,.mp4,.mov,.webm,.mkv,.avi,.3gp,.m4v"
                          multiple
                          onChange={handleAttachGroupFile}
                          className="sr-only"
                        />
                      </label>
                      <label className="p-2.5 rounded-xl bg-sky-500/15 hover:bg-sky-500/30 border border-sky-400/25 flex flex-col items-center gap-1.5 cursor-pointer text-[11px] font-semibold text-sky-100">
                        <FileText className="w-4 h-4 text-sky-300" />
                        <span>PDF / File</span>
                        <input
                          type="file"
                          accept=".pdf,application/pdf,.doc,.docx,.txt,.csv,.xls,.xlsx,.ppt,.pptx,.zip,video/*,audio/*,image/*"
                          multiple
                          onChange={handleAttachGroupFile}
                          className="sr-only"
                        />
                      </label>
                      <button
                        type="button"
                        onClick={() => {
                          setAttachMenuScope(null);
                          openLocationPicker('group');
                        }}
                        className="p-2.5 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/30 border border-emerald-400/25 flex flex-col items-center gap-1.5 text-[11px] font-semibold text-emerald-100"
                      >
                        <MapPin className="w-4 h-4 text-emerald-300" />
                        <span>Location</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setAttachMenuScope(null);
                          setMediaPickerTarget({ scope: 'group', tab: 'gifs' });
                        }}
                        className="p-2.5 rounded-xl bg-fuchsia-500/15 hover:bg-fuchsia-500/30 border border-fuchsia-400/25 flex flex-col items-center gap-1.5 text-[11px] font-semibold text-fuchsia-100"
                      >
                        <Sparkles className="w-4 h-4 text-fuchsia-300" />
                        <span>GIFs</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setAttachMenuScope(null);
                          setMediaPickerTarget({ scope: 'group', tab: 'memes' });
                        }}
                        className="p-2.5 rounded-xl bg-amber-500/15 hover:bg-amber-500/30 border border-amber-400/25 flex flex-col items-center gap-1.5 text-[11px] font-semibold text-amber-100"
                      >
                        <Smile className="w-4 h-4 text-amber-300" />
                        <span>Memes</span>
                      </button>
                    </div>
                  )}

                  {voiceScope === 'group' ? (
                    <div
                      data-testid="voice-recording-bar"
                      className="rounded-2xl bg-[#1A1230] border border-pink-400/40 px-3.5 py-2.5 space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${voicePaused ? 'bg-amber-400' : 'bg-rose-500 animate-pulse'}`} />
                          <span className="font-mono text-xs font-bold text-white tabular-nums shrink-0">
                            {formatAudioDuration(voiceSeconds)}
                          </span>
                          <div className="flex items-center gap-[2px] h-6 flex-1 min-w-[90px] max-w-[220px] overflow-hidden">
                            {liveWaveBars.map((amp, i) => (
                              <span
                                key={i}
                                style={{ height: `${Math.round(amp * 22)}px` }}
                                className="flex-1 min-w-[2px] rounded-full bg-gradient-to-t from-[#8B5CF6] to-[#EC4899] transition-all duration-75"
                              />
                            ))}
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={togglePauseVoiceRecording}
                            aria-label={voicePaused ? 'Resume voice recording' : 'Pause voice recording'}
                            className="min-h-[34px] min-w-[34px] rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center"
                          >
                            {voicePaused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
                          </button>
                          <button
                            type="button"
                            onClick={cancelVoiceRecording}
                            aria-label="Cancel voice note"
                            className="min-h-[34px] px-2.5 rounded-full bg-white/10 hover:bg-white/20 text-xs font-semibold text-slate-200 flex items-center gap-1"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={finishVoiceRecording}
                            aria-label="Send voice note"
                            className="min-h-[34px] px-3.5 rounded-full bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-white text-xs font-semibold flex items-center gap-1.5"
                          >
                            <Send className="w-3.5 h-3.5" /> Send
                          </button>
                        </div>
                      </div>
                      <p className="text-[11px] text-violet-100/90 leading-snug truncate">
                        {liveTranscript
                          ? `"${liveTranscript}"`
                          : voicePaused
                            ? 'Paused — tap play to continue speaking or Send.'
                            : 'Listening live — speak clearly, waveform & words update automatically...'}
                      </p>
                    </div>
                  ) : (
                    <div className="flex items-center gap-1.5 sm:gap-2 rounded-full bg-[#16122B]/90 border border-white/15 px-2 py-1.5">
                      <button
                        type="button"
                        data-testid="chat-pin-btn"
                        onClick={() => {
                          setEmojiPopoverScope(null);
                          setAttachMenuScope((prev) => (prev === 'group' ? null : 'group'));
                        }}
                        aria-label="Open attachments menu"
                        aria-expanded={attachMenuScope === 'group'}
                        className={`min-h-[38px] min-w-[38px] rounded-full flex items-center justify-center shrink-0 transition-colors ${
                          attachMenuScope === 'group'
                            ? 'bg-violet-500 text-white'
                            : 'bg-violet-500/20 hover:bg-violet-500/30 text-violet-200'
                        }`}
                      >
                        <Paperclip className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        data-testid="chat-emoji-btn"
                        onClick={() => {
                          setAttachMenuScope(null);
                          setEmojiPopoverScope((prev) => (prev === 'group' ? null : 'group'));
                        }}
                        aria-label="Open Emoji Keyboard"
                        aria-expanded={emojiPopoverScope === 'group'}
                        className={`min-h-[38px] min-w-[38px] rounded-full flex items-center justify-center shrink-0 transition-colors ${
                          emojiPopoverScope === 'group'
                            ? 'bg-amber-400/30 text-amber-200'
                            : 'bg-white/10 hover:bg-white/20 text-amber-300'
                        }`}
                      >
                        <Smile className="w-4 h-4" />
                      </button>
                      <input
                        ref={groupInputRef}
                        type="text"
                        value={groupText}
                        onChange={(e) => setGroupText(e.target.value)}
                        placeholder={uploadingVoice ? 'Sending voice note...' : `Message ${activeGroup.name}...`}
                        className="flex-1 h-9 bg-transparent text-sm text-white placeholder:text-slate-400 outline-none px-1.5 min-w-0"
                      />
                      {groupText.trim() ? (
                        <button
                          type="submit"
                          aria-label="Send group message"
                          className="min-h-[38px] px-4 rounded-full bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-white text-xs font-semibold flex items-center gap-1.5 shrink-0"
                        >
                          <Send className="w-3.5 h-3.5" />
                          <span className="hidden sm:inline">Send</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          data-testid="chat-mic-btn"
                          disabled={uploadingVoice}
                          onClick={() => startVoiceRecording('group')}
                          aria-label="Record voice note"
                          title="Record Voice Note"
                          className="min-h-[38px] min-w-[38px] rounded-full bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-white flex items-center justify-center shrink-0 disabled:opacity-50"
                        >
                          <Mic className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  )}
                </form>
              )}
            </div>
              );
            })()
          ) : activePeer ? (
            <>
              {/* Sticky Thread Header */}
              <header
                style={{ paddingTop: 'var(--vt-safe-top)' }}
                className="min-h-16 px-4 sm:px-6 py-2 border-b border-white/10 bg-[#0E0C20]/95 backdrop-blur-md flex items-center justify-between gap-3 shrink-0"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <button
                    type="button"
                    onClick={() => setMobileThreadOpen(false)}
                    aria-label="Back to chats list"
                    className="md:hidden min-h-[40px] min-w-[40px] rounded-full hover:bg-white/10 text-white flex items-center justify-center shrink-0"
                  >
                    <ArrowLeft className="w-5 h-5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenUserProfile?.(activePeer.id)}
                    aria-label={`View @${activePeer.username} profile`}
                    className="flex items-center gap-3 min-w-0 text-left hover:opacity-90 transition-opacity"
                  >
                    <Avatar
                      src={activePeer.avatarUrl}
                      name={activePeer.displayName}
                      size="sm"
                      frame={activePeer.profileFrame}
                      online={activePeer.online}
                    />
                    <div className="min-w-0">
                      <p className="text-sm sm:text-base font-semibold text-white truncate flex items-center gap-1.5">
                        <span className="truncate">{activePeer.displayName}</span>
                        {activePeer.isPremium && <VerifiedBlueBadge size="xs" />}
                      </p>
                      <p className="text-xs text-slate-400 truncate flex items-center gap-1.5">
                        {peerTyping ? (
                          <span className="text-pink-400 font-medium">Typing...</span>
                        ) : activePeer.online ? (
                          <span className="text-emerald-300">Active now</span>
                        ) : (
                          `@${activePeer.username}`
                        )}
                      </p>
                    </div>
                  </button>
                  <button
                    type="button"
                    aria-label="Verify End-to-End Encryption Safety Number"
                    title="End-to-End Encrypted (ECDH P-256 + AES-256-GCM) — click to verify fingerprint"
                    onClick={async () => {
                      if (!currentUser || !activePeerId) return;
                      const fp = await getDmSafetyFingerprint(currentUser.id, activePeerId);
                      onNotify(
                        fp
                          ? `E2EE Safety Number: ${fp}`
                          : 'Storage Encrypted (peer key activates automatically when they open chat).'
                      );
                    }}
                    className="hidden sm:inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-400/30 text-[10px] font-semibold text-emerald-300 shrink-0"
                  >
                    <Lock className="w-3 h-3" />
                    E2EE
                  </button>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    data-testid="start-voice-call-btn"
                    onClick={() => handleStartCallForActivePeer('voice')}
                    aria-label={t.voiceCall}
                    title="Free Voice Call"
                    className="min-h-[42px] min-w-[42px] rounded-full bg-white/5 hover:bg-white/15 text-white flex items-center justify-center transition-colors"
                  >
                    <Phone className="w-5 h-5" />
                  </button>
                  <button
                    type="button"
                    data-testid="start-video-call-btn"
                    onClick={() => handleStartCallForActivePeer('video')}
                    aria-label={t.videoCall}
                    title="Free Video Call"
                    className="min-h-[42px] min-w-[42px] rounded-full bg-white/5 hover:bg-white/15 text-pink-300 flex items-center justify-center transition-colors"
                  >
                    <Video className="w-5 h-5" />
                  </button>
                  <button
                    type="button"
                    data-testid="dm-report-user-btn"
                    onClick={() =>
                      setReportTarget({
                        id: activePeer.id,
                        username: activePeer.username,
                        displayName: activePeer.displayName,
                      })
                    }
                    aria-label={`Report @${activePeer.username}`}
                    title="Report User"
                    className="min-h-[42px] min-w-[42px] rounded-full bg-white/5 hover:bg-rose-500/20 text-slate-300 hover:text-rose-300 flex items-center justify-center transition-colors"
                  >
                    <Flag className="w-4 h-4" />
                  </button>
                </div>
              </header>

              {/* Full-Height Scrollable Message Canvas (Bottom-Anchored Current Message Start) */}
              <div className="relative flex-1 min-h-0 flex flex-col">
              <div
                ref={dmScrollRef}
                data-testid="dm-messages-scroll"
                onScroll={(e) => handleThreadScroll(e.currentTarget)}
                className="flex-1 overflow-y-auto px-4 sm:px-6 py-5"
              >
                <div className="min-h-full flex flex-col justify-end space-y-2.5">
                {/* Instagram DM Peer Intro at top of stream */}
                <button
                  type="button"
                  onClick={() => onOpenUserProfile?.(activePeer.id)}
                  className="w-full py-6 flex flex-col items-center text-center space-y-2 border-b border-white/5 mb-4 hover:bg-white/[0.02] rounded-2xl transition-colors"
                >
                  <Avatar
                    src={activePeer.avatarUrl}
                    name={activePeer.displayName}
                    size="xl"
                    frame={activePeer.profileFrame}
                  />
                  <div>
                    <p className="font-display text-base font-bold text-white flex items-center justify-center gap-1.5">
                      <span>{activePeer.displayName}</span>
                      {activePeer.isPremium && <VerifiedBlueBadge size="sm" />}
                    </p>
                    <p className="text-xs text-slate-400">@{activePeer.username} · Tap to view profile &amp; posts</p>
                  </div>
                </button>

                {messages.length === 0 ? (
                  <p className="text-xs text-slate-400 text-center py-6">
                    Say hello to {activePeer.displayName}. Free real-time chat, media sharing &amp; read receipts.
                  </p>
                ) : (
                  messages.map((m, idx) => {
                    const isMine = m.senderId === currentUser.id;
                    const showAvatar = !isMine && (idx === 0 || messages[idx - 1].senderId !== m.senderId);
                    const isLatestMine = isMine && idx === messages.length - 1;
                    const displayCleanText = m.fileName?.startsWith('shared-post:')
                      ? m.text.replace(/https?:\/\/\S+\/\?post=\S+/gi, '').trim()
                      : m.text;
                    const senderLabel = isMine ? 'You' : activePeer.displayName;
                    const previewTxt = buildReplyPreview({
                      text: displayCleanText,
                      mediaType: m.mediaType,
                      fileName: m.fileName,
                    });
                    const menuPayload = {
                      scope: 'dm' as const,
                      id: m.id,
                      isMine,
                      senderName: senderLabel,
                      previewText: previewTxt,
                      reactions: m.reactions || {},
                    };
                    const reactionEntries = Object.entries(m.reactions || {}).filter(
                      ([, users]) => users.length > 0
                    );
                    const viewState = computeViewOnceState({
                      viewLimit: m.viewLimit,
                      viewsUsed: m.viewsUsed,
                      isSender: isMine,
                    });
                    const voKind = m.viewOnceKind || inferViewOnceKind({ mediaType: m.mediaType, text: displayCleanText });
                    const voLabel = getViewOnceKindLabel(voKind);
                    return (
                      <div key={m.id} className={`group flex items-end gap-2 ${isMine ? 'justify-end' : 'justify-start'}`}>
                        {!isMine && (
                          <div className="w-7 shrink-0">
                            {showAvatar && (
                              <Avatar
                                src={activePeer.avatarUrl}
                                name={activePeer.displayName}
                                size="xs"
                              />
                            )}
                          </div>
                        )}

                        <div className={`max-w-[78%] sm:max-w-[65%] space-y-1 flex flex-col ${isMine ? 'items-end' : 'items-start'}`}>
                          <div className={`flex items-center gap-1.5 ${isMine ? 'flex-row-reverse' : 'flex-row'}`}>
                            <div
                              onPointerDown={(e) => startLongPress(e, menuPayload)}
                              onPointerMove={handlePointerMoveLongPress}
                              onPointerUp={cancelLongPress}
                              onPointerCancel={cancelLongPress}
                              onContextMenu={(e) => {
                                e.preventDefault();
                                setActionMenuMsg(menuPayload);
                              }}
                              className={`px-4 py-2.5 text-sm space-y-2 select-none touch-manipulation cursor-pointer ${
                                isMine
                                  ? 'bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-white rounded-3xl rounded-br-md'
                                  : 'bg-[#1C1833] text-slate-100 rounded-3xl rounded-bl-md border border-white/5'
                              }`}
                            >
                              {m.replyTo && (
                                <div className="px-2.5 py-1.5 rounded-xl bg-black/25 border-l-2 border-pink-200 text-[11px] space-y-0.5">
                                  <p className="font-semibold text-pink-100 truncate">{m.replyTo.senderName}</p>
                                  <p className="text-white/85 truncate">{m.replyTo.text}</p>
                                </div>
                              )}
                              {viewState.isLimited && !isMine ? (
                                viewState.expired ? (
                                  <div
                                    data-testid={`view-once-expired-${m.id}`}
                                    className="flex items-center gap-2 text-slate-400 italic text-xs py-0.5"
                                  >
                                    <CircleOff className="w-4 h-4 shrink-0" />
                                    <span>Opened · {voLabel}</span>
                                  </div>
                                ) : (
                                  <button
                                    type="button"
                                    data-testid={`view-once-open-${m.id}`}
                                    disabled={openingViewOnceId === m.id}
                                    onClick={() => void handleOpenViewOnce(m)}
                                    className="flex items-center gap-2.5 text-left py-0.5 disabled:opacity-60"
                                  >
                                    <span className="w-7 h-7 rounded-full border-2 border-emerald-400 bg-emerald-500/20 text-emerald-200 font-bold text-xs flex items-center justify-center shrink-0">
                                      {viewState.viewLimit === 2 ? '2' : '1'}
                                    </span>
                                    <div className="min-w-0">
                                      <p className="text-sm font-semibold text-white flex items-center gap-1.5">
                                        {voLabel}
                                      </p>
                                      <p className="text-[11px] text-emerald-300">
                                        {openingViewOnceId === m.id
                                          ? 'Opening...'
                                          : `Tap to view · ${viewState.remainingViews} left`}
                                      </p>
                                    </div>
                                  </button>
                                )
                              ) : (
                                <>
                                  {viewState.isLimited && isMine && (
                                    <div className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-black/25 text-[10px] font-semibold text-white/95">
                                      <span className="w-3.5 h-3.5 rounded-full border border-white/70 flex items-center justify-center text-[9px] font-bold">
                                        {viewState.expired ? '×' : viewState.viewLimit}
                                      </span>
                                      <span>{viewState.senderBadge}</span>
                                    </div>
                                  )}
                                  {m.fileName?.startsWith('shared-post:') && (
                                    <div className="px-2.5 py-1.5 rounded-xl bg-black/25 border border-white/15 flex items-center justify-between gap-2 text-[11px]">
                                      <span className="font-semibold text-pink-200 truncate">
                                        Shared Vibe · @{m.fileName.split(':')[2] || 'creator'}
                                      </span>
                                    </div>
                                  )}
                                  {m.mediaUrl && renderAttachmentContent(m.mediaUrl, m.mediaType, m.fileName, m.id, senderLabel, m.text)}
                                  {displayCleanText && m.mediaType !== 'location' && m.mediaType !== 'audio' && (
                                    <RichMediaTextRenderer text={displayCleanText} />
                                  )}
                                </>
                              )}
                            </div>

                            <button
                              type="button"
                              onClick={() => setActionMenuMsg(menuPayload)}
                              aria-label="Message options"
                              title="Long-press or click for React, Reply, Delete"
                              className="opacity-70 md:opacity-0 md:group-hover:opacity-100 focus:opacity-100 min-h-[28px] min-w-[28px] rounded-full bg-white/5 hover:bg-white/15 text-slate-300 flex items-center justify-center transition-opacity shrink-0"
                            >
                              <MoreHorizontal className="w-3.5 h-3.5" />
                            </button>
                          </div>

                          {reactionEntries.length > 0 && (
                            <div className="flex flex-wrap gap-1 px-1">
                              {reactionEntries.map(([emoji, userIds]) => {
                                const iReacted = userIds.includes(currentUser.id);
                                return (
                                  <button
                                    key={emoji}
                                    type="button"
                                    onClick={() => handleReactMessage('dm', m.id, emoji)}
                                    className={`px-2 py-0.5 rounded-full text-[11px] flex items-center gap-1 border transition-colors ${
                                      iReacted
                                        ? 'bg-pink-500/30 border-pink-400/60 text-white'
                                        : 'bg-[#171330] border-white/15 text-slate-200 hover:bg-white/10'
                                    }`}
                                  >
                                    <span>{emoji}</span>
                                    <span className="font-mono text-[10px]">{userIds.length}</span>
                                  </button>
                                );
                              })}
                            </div>
                          )}

                          <div className="flex items-center gap-1 text-[10px] text-slate-400 px-1">
                            <span>{formatRelativeTime(m.createdAt)}</span>
                            {isLatestMine &&
                              (m.status === 'read' ? (
                                <span className="inline-flex items-center gap-0.5 text-violet-300">
                                  · Seen <CheckCheck className="w-3 h-3" />
                                </span>
                              ) : (
                                <Check className="w-3 h-3" />
                              ))}
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
                <div ref={messagesEndRef} />
                </div>
              </div>
              {showJumpToBottom && (
                <button
                  type="button"
                  data-testid="jump-to-latest-btn"
                  onClick={() => scrollActiveThreadToBottom('smooth')}
                  aria-label="Scroll to latest message"
                  className="absolute bottom-3 right-4 z-10 min-h-[36px] px-3 rounded-full bg-[#1C1638]/95 hover:bg-[#251E48] border border-violet-400/45 shadow-xl text-xs font-semibold text-white flex items-center gap-1.5 backdrop-blur-md"
                >
                  <ArrowDown className="w-3.5 h-3.5 text-pink-300" />
                  <span>{unreadWhileUpCount > 0 ? `${unreadWhileUpCount} New` : 'Latest'}</span>
                </button>
              )}
              </div>

              {/* Instagram-style Floating Pill Message Composer (Follow-Gated) */}
              {activePeer.canMessage === false ? (
                <div className="px-4 sm:px-6 py-4 border-t border-white/10 bg-[#0E0C20] flex flex-wrap items-center justify-between gap-3 shrink-0">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="w-9 h-9 rounded-full bg-violet-500/20 border border-violet-400/30 text-violet-200 flex items-center justify-center shrink-0">
                      <Lock className="w-4 h-4" />
                    </span>
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-white">
                        Follow required to message @{activePeer.username}
                      </p>
                      <p className="text-[11px] text-slate-400">
                        Messaging unlocks when one of you follows the other.
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={handleFollowActivePeer}
                    className="min-h-[38px] px-4 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-xs font-semibold text-white flex items-center gap-1.5 shrink-0"
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    Follow @{activePeer.username}
                  </button>
                </div>
              ) : (
              <form
                onSubmit={handleSendText}
                className="relative px-3 sm:px-5 pt-2 pb-3 border-t border-white/10 bg-[#0B0A1A] space-y-2 shrink-0"
              >
                {replyingTo?.scope === 'dm' && (
                  <div className="px-3 py-2 rounded-2xl bg-[#191433] border border-pink-400/35 flex items-center justify-between gap-2 text-xs">
                    <div className="min-w-0">
                      <p className="font-semibold text-pink-200 truncate">
                        Replying to {replyingTo.senderName}
                      </p>
                      <p className="text-slate-300 truncate">{replyingTo.text}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setReplyingTo(null)}
                      aria-label="Cancel reply"
                      className="p-1 text-slate-400 hover:text-white shrink-0"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}

                {emojiPopoverScope === 'dm' && (
                  <div className="mb-1">
                    <EmojiKeyboardPopover
                      open
                      onSelectEmoji={(char) => {
                        setText((prev) => `${prev}${char}`);
                        dmInputRef.current?.focus();
                      }}
                      onOpenRichMediaTab={(tab) => setMediaPickerTarget({ scope: 'dm', tab })}
                      onClose={() => setEmojiPopoverScope(null)}
                    />
                  </div>
                )}

                {attachMenuScope === 'dm' && (
                  <div
                    data-testid="chat-attach-menu"
                    className="mb-1 p-3 rounded-2xl bg-[#16122E] border border-white/15 shadow-2xl grid grid-cols-3 sm:grid-cols-6 gap-2"
                  >
                    <label className="p-2.5 rounded-xl bg-violet-500/15 hover:bg-violet-500/30 border border-violet-400/25 flex flex-col items-center gap-1.5 cursor-pointer text-[11px] font-semibold text-violet-100">
                      <ImageIcon className="w-4 h-4 text-violet-300" />
                      <span>Photo</span>
                      <input
                        type="file"
                        accept="image/*"
                        multiple
                        onChange={handleAttachFile}
                        className="sr-only"
                      />
                    </label>
                    <label className="p-2.5 rounded-xl bg-pink-500/15 hover:bg-pink-500/30 border border-pink-400/25 flex flex-col items-center gap-1.5 cursor-pointer text-[11px] font-semibold text-pink-100">
                      <Film className="w-4 h-4 text-pink-300" />
                      <span>Video</span>
                      <input
                        type="file"
                        accept="video/*,.mp4,.mov,.webm,.mkv,.avi,.3gp,.m4v"
                        multiple
                        onChange={handleAttachFile}
                        className="sr-only"
                      />
                    </label>
                    <label className="p-2.5 rounded-xl bg-sky-500/15 hover:bg-sky-500/30 border border-sky-400/25 flex flex-col items-center gap-1.5 cursor-pointer text-[11px] font-semibold text-sky-100">
                      <FileText className="w-4 h-4 text-sky-300" />
                      <span>PDF / File</span>
                      <input
                        type="file"
                        accept=".pdf,application/pdf,.doc,.docx,.txt,.csv,.xls,.xlsx,.ppt,.pptx,.zip,video/*,audio/*,image/*"
                        multiple
                        onChange={handleAttachFile}
                        className="sr-only"
                      />
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        setAttachMenuScope(null);
                        openLocationPicker('dm');
                      }}
                      className="p-2.5 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/30 border border-emerald-400/25 flex flex-col items-center gap-1.5 text-[11px] font-semibold text-emerald-100"
                    >
                      <MapPin className="w-4 h-4 text-emerald-300" />
                      <span>Location</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setAttachMenuScope(null);
                        setMediaPickerTarget({ scope: 'dm', tab: 'gifs' });
                      }}
                      className="p-2.5 rounded-xl bg-fuchsia-500/15 hover:bg-fuchsia-500/30 border border-fuchsia-400/25 flex flex-col items-center gap-1.5 text-[11px] font-semibold text-fuchsia-100"
                    >
                      <Sparkles className="w-4 h-4 text-fuchsia-300" />
                      <span>GIFs</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setAttachMenuScope(null);
                        setMediaPickerTarget({ scope: 'dm', tab: 'memes' });
                      }}
                      className="p-2.5 rounded-xl bg-amber-500/15 hover:bg-amber-500/30 border border-amber-400/25 flex flex-col items-center gap-1.5 text-[11px] font-semibold text-amber-100"
                    >
                      <Smile className="w-4 h-4 text-amber-300" />
                      <span>Memes</span>
                    </button>
                  </div>
                )}

                {voiceScope === 'dm' ? (
                  <div
                    data-testid="voice-recording-bar"
                    className="rounded-2xl bg-[#1A1230] border border-pink-400/40 px-3.5 py-2.5 space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${voicePaused ? 'bg-amber-400' : 'bg-rose-500 animate-pulse'}`} />
                        <span className="font-mono text-xs font-bold text-white tabular-nums shrink-0">
                          {formatAudioDuration(voiceSeconds)}
                        </span>
                        <div className="flex items-center gap-[2px] h-6 flex-1 min-w-[90px] max-w-[220px] overflow-hidden">
                          {liveWaveBars.map((amp, i) => (
                            <span
                              key={i}
                              style={{ height: `${Math.round(amp * 22)}px` }}
                              className="flex-1 min-w-[2px] rounded-full bg-gradient-to-t from-[#8B5CF6] to-[#EC4899] transition-all duration-75"
                            />
                          ))}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={togglePauseVoiceRecording}
                          aria-label={voicePaused ? 'Resume voice recording' : 'Pause voice recording'}
                          className="min-h-[34px] min-w-[34px] rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center"
                        >
                          {voicePaused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
                        </button>
                        <button
                          type="button"
                          onClick={cancelVoiceRecording}
                          aria-label="Cancel voice note"
                          className="min-h-[34px] px-2.5 rounded-full bg-white/10 hover:bg-white/20 text-xs font-semibold text-slate-200 flex items-center gap-1"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={finishVoiceRecording}
                          aria-label="Send voice note"
                          className="min-h-[34px] px-3.5 rounded-full bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-white text-xs font-semibold flex items-center gap-1.5"
                        >
                          <Send className="w-3.5 h-3.5" /> Send
                        </button>
                      </div>
                    </div>
                    <p className="text-[11px] text-violet-100/90 leading-snug truncate">
                      {liveTranscript
                        ? `"${liveTranscript}"`
                        : voicePaused
                          ? 'Paused — tap play to continue speaking or Send.'
                          : 'Listening live — speak clearly, waveform & words update automatically...'}
                    </p>
                  </div>
                ) : (
                  <div className="flex items-center gap-1.5 sm:gap-2 rounded-full bg-[#16122B] border border-white/15 focus-within:border-violet-400 px-2 py-1.5">
                    <button
                      type="button"
                      data-testid="chat-pin-btn"
                      onClick={() => {
                        setEmojiPopoverScope(null);
                        setAttachMenuScope((prev) => (prev === 'dm' ? null : 'dm'));
                      }}
                      aria-label="Open attachments menu"
                      aria-expanded={attachMenuScope === 'dm'}
                      className={`min-h-[38px] min-w-[38px] rounded-full flex items-center justify-center shrink-0 transition-colors ${
                        attachMenuScope === 'dm'
                          ? 'bg-violet-500 text-white'
                          : 'bg-violet-500/20 hover:bg-violet-500/30 text-violet-200'
                      }`}
                    >
                      <Paperclip className="w-4 h-4" />
                    </button>

                    <button
                      type="button"
                      data-testid="chat-emoji-btn"
                      onClick={() => {
                        setAttachMenuScope(null);
                        setEmojiPopoverScope((prev) => (prev === 'dm' ? null : 'dm'));
                      }}
                      aria-label="Open Emoji Keyboard"
                      aria-expanded={emojiPopoverScope === 'dm'}
                      className={`min-h-[38px] min-w-[38px] rounded-full flex items-center justify-center shrink-0 transition-colors ${
                        emojiPopoverScope === 'dm'
                          ? 'bg-amber-400/30 text-amber-200'
                          : 'bg-white/5 hover:bg-white/15 text-amber-300'
                      }`}
                    >
                      <Smile className="w-4 h-4" />
                    </button>

                    <input
                      ref={dmInputRef}
                      type="text"
                      value={text}
                      onChange={(e) => {
                        setText(e.target.value);
                        if (ws && activePeerId) {
                          ws.send(JSON.stringify({ event: 'chat:typing', payload: { peerId: activePeerId, isTyping: true } }));
                          if (typingTimeoutRef.current) window.clearTimeout(typingTimeoutRef.current);
                          typingTimeoutRef.current = window.setTimeout(() => {
                            ws.send(JSON.stringify({ event: 'chat:typing', payload: { peerId: activePeerId, isTyping: false } }));
                          }, 1500);
                        }
                      }}
                      placeholder={uploadingVoice ? 'Sending voice note...' : 'Message...'}
                      className="flex-1 h-9 bg-transparent text-sm text-white placeholder:text-slate-400 outline-none px-1.5 min-w-0"
                    />

                    {text.trim() ? (
                      <button
                        type="submit"
                        aria-label={t.sendMessage}
                        className="min-h-[38px] px-4 rounded-full bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-white text-xs font-semibold flex items-center gap-1.5 shrink-0"
                      >
                        <Send className="w-3.5 h-3.5" />
                        <span className="hidden sm:inline">Send</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        data-testid="chat-mic-btn"
                        disabled={uploadingVoice}
                        onClick={() => startVoiceRecording('dm')}
                        aria-label="Record voice note"
                        title="Record Voice Note"
                        className="min-h-[38px] min-w-[38px] rounded-full bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-white flex items-center justify-center shrink-0 disabled:opacity-50"
                      >
                        <Mic className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                )}

                {/* Compact View Limit Selector (1 time / 2 time / Unlimited) for Message, Photo & Voice Note */}
                <div
                  data-testid="view-once-selector"
                  className="flex items-center justify-between gap-2 px-1 pt-0.5"
                >
                  <span className="text-[10px] text-slate-400 truncate">
                    {dmViewLimit === 1
                      ? 'Next message, pic or voice opens 1 time only'
                      : dmViewLimit === 2
                        ? 'Next message, pic or voice opens 2 times only'
                        : 'View mode (message, pic, voice):'}
                  </span>
                  <div className="inline-flex items-center gap-1 rounded-full bg-[#15112B] border border-white/10 p-0.5 shrink-0">
                    {([
                      { value: 1 as ViewOnceLimit, label: '1 time', badge: '1' },
                      { value: 2 as ViewOnceLimit, label: '2 time', badge: '2' },
                      { value: 0 as ViewOnceLimit, label: 'Unlimited', badge: '∞' },
                    ]).map((opt) => {
                      const active = dmViewLimit === opt.value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          data-testid={`view-limit-opt-${opt.value}`}
                          onClick={() => setDmViewLimit(opt.value)}
                          aria-pressed={active}
                          className={`min-h-[24px] px-2 rounded-full text-[10px] font-semibold flex items-center gap-1 transition-colors ${
                            active
                              ? opt.value === 0
                                ? 'bg-violet-500/35 text-violet-100 border border-violet-400/50'
                                : 'bg-emerald-500 text-slate-950 font-bold'
                              : 'text-slate-400 hover:text-white'
                          }`}
                        >
                          {opt.value === 0 ? (
                            <InfinityIcon className="w-3 h-3" />
                          ) : (
                            <span className="w-3.5 h-3.5 rounded-full border border-current flex items-center justify-center text-[9px] leading-none font-bold">
                              {opt.badge}
                            </span>
                          )}
                          <span>{opt.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </form>
              )}
            </>
          ) : (
            <div className="flex-1 flex flex-col items-center justify-center p-8 text-center space-y-4">
              <div className="w-24 h-24 rounded-full border-2 border-white/20 flex items-center justify-center">
                <MessageCircle className="w-10 h-10 text-slate-300" />
              </div>
              <div className="space-y-1 max-w-sm">
                <h2 className="font-display text-xl font-bold text-white">Your Messages &amp; Groups</h2>
                <p className="text-sm text-slate-400">
                  Send private photos, GIFs, memes, files, join themed group chats, or start free voice &amp; video calls.
                </p>
              </div>
            </div>
          )}
        </section>
      </div>

      {/* Create Group Modal */}
      {createGroupOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Create Group Chat"
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <form
            onSubmit={handleCreateGroup}
            className="w-full max-w-md max-h-[90vh] overflow-y-auto rounded-3xl bg-[#141028] border border-violet-400/30 p-6 text-white space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-bold">Create VIBE TRIBE Group</h3>
              <button
                type="button"
                onClick={() => setCreateGroupOpen(false)}
                aria-label="Close create group modal"
                className="p-1.5 text-slate-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Group DP from Gallery */}
            <div className="p-3 rounded-2xl bg-[#0B0918] border border-white/10 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                {newGroupIconUrl ? (
                  <img
                    src={newGroupIconUrl}
                    alt="New group DP"
                    className="w-12 h-12 rounded-full object-cover border border-violet-400/50 shrink-0"
                  />
                ) : (
                  <span className="w-12 h-12 rounded-full bg-gradient-to-br from-violet-500/40 to-pink-500/40 flex items-center justify-center text-xl shrink-0">
                    {newGroupEmoji || '💬'}
                  </span>
                )}
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-white">Group DP Photo</p>
                  <p className="text-[11px] text-slate-400 truncate">Add photo from your gallery</p>
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <input
                  ref={newGroupDpInputRef}
                  type="file"
                  accept="image/*"
                  data-testid="new-group-dp-input"
                  className="hidden"
                  onChange={(e) => handleUploadGroupImage(e, 'new-dp')}
                />
                <button
                  type="button"
                  disabled={newGroupDpUploading}
                  onClick={() => newGroupDpInputRef.current?.click()}
                  className="h-9 px-3 rounded-xl bg-violet-500/20 hover:bg-violet-500/30 border border-violet-400/40 text-xs font-semibold text-violet-100 flex items-center gap-1.5"
                >
                  <ImageIcon className="w-3.5 h-3.5" />
                  {newGroupDpUploading ? 'Uploading...' : 'Gallery'}
                </button>
                {newGroupIconUrl && (
                  <button
                    type="button"
                    onClick={() => setNewGroupIconUrl('')}
                    className="h-9 px-2.5 rounded-xl bg-white/5 hover:bg-white/15 text-[11px] text-slate-300"
                  >
                    Clear
                  </button>
                )}
              </div>
            </div>

            <div className="grid grid-cols-4 gap-2">
              <input
                type="text"
                value={newGroupName}
                onChange={(e) => setNewGroupName(e.target.value)}
                placeholder="Group name (e.g. Night Creators)"
                required
                className="col-span-3 h-10 px-3 rounded-xl bg-[#0B0918] border border-white/10 text-xs text-white"
              />
              <input
                type="text"
                value={newGroupEmoji}
                onChange={(e) => setNewGroupEmoji(e.target.value)}
                placeholder="💬"
                maxLength={6}
                className="h-10 px-3 rounded-xl bg-[#0B0918] border border-white/10 text-center text-sm text-white"
              />
            </div>

            <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
              {['💬', '🔥', '👑', '🎧', '🎮', '✨', '💎', '🖤', '🚀', '🌸'].map((em) => (
                <button
                  key={`new-em-${em}`}
                  type="button"
                  onClick={() => setNewGroupEmoji(em)}
                  className={`min-w-[32px] h-8 px-2 rounded-lg text-sm border transition-colors ${
                    newGroupEmoji === em
                      ? 'bg-pink-500/25 border-pink-400'
                      : 'bg-[#0B0918] border-white/10 hover:bg-white/10'
                  }`}
                >
                  {em}
                </button>
              ))}
            </div>

            <input
              type="text"
              value={newGroupDesc}
              onChange={(e) => setNewGroupDesc(e.target.value)}
              placeholder="Short description..."
              className="w-full h-10 px-3 rounded-xl bg-[#0B0918] border border-white/10 text-xs text-white"
            />
            <div>
              <label htmlFor="new-group-theme" className="block text-xs text-slate-300 mb-1">
                Initial Group Theme ({isPremium ? `All ${GROUP_THEMES.length} Premium themes unlocked` : `${GROUP_THEMES.length} themes`})
              </label>
              <select
                id="new-group-theme"
                value={newGroupThemeId}
                onChange={(e) => setNewGroupThemeId(e.target.value)}
                className="w-full h-10 px-3 rounded-xl bg-[#0B0918] border border-white/10 text-xs text-white"
              >
                {GROUP_THEMES.map((gt) => (
                  <option key={gt.id} value={gt.id} disabled={gt.tier === 'premium' && !isPremium}>
                    {gt.badgeEmoji} {gt.name} {gt.tier === 'premium' && !isPremium ? '(Premium)' : ''}
                  </option>
                ))}
              </select>
            </div>
            {groupFriendCandidates.length > 0 && (
              <div className="space-y-1.5">
                <p className="text-xs text-slate-300">
                  Add Members ({newGroupMemberIds.length} selected)
                </p>
                <div className="max-h-32 overflow-y-auto grid grid-cols-2 gap-1.5 p-2 rounded-xl bg-[#0B0918] border border-white/10">
                  {groupFriendCandidates.map((u) => {
                    const checked = newGroupMemberIds.includes(u.id);
                    return (
                      <button
                        key={u.id}
                        type="button"
                        onClick={() =>
                          setNewGroupMemberIds((prev) =>
                            prev.includes(u.id) ? prev.filter((x) => x !== u.id) : [...prev, u.id]
                          )
                        }
                        className={`px-2 py-1.5 rounded-lg text-left text-[11px] flex items-center justify-between gap-1 border transition-colors ${
                          checked
                            ? 'bg-violet-500/25 border-violet-400 text-white'
                            : 'bg-white/5 border-white/5 text-slate-300 hover:bg-white/10'
                        }`}
                      >
                        <span className="truncate">@{u.username}</span>
                        {checked && <Check className="w-3 h-3 text-pink-300 shrink-0" />}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
            <button
              type="submit"
              disabled={creatingGroup}
              className="w-full h-11 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-xs font-semibold text-white"
            >
              {creatingGroup ? 'Creating Group...' : 'Create Group Chat'}
            </button>
          </form>
        </div>
      )}

      {/* Share Location Modal */}
      {locationTarget && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Share Location in Chat"
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <form
            onSubmit={handleSendLocation}
            className="w-full max-w-sm rounded-3xl bg-[#141028] border border-emerald-400/35 p-5 text-white space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-bold flex items-center gap-2">
                <MapPin className="w-4 h-4 text-emerald-300" />
                Share Location
              </h3>
              <button
                type="button"
                onClick={() => setLocationTarget(null)}
                aria-label="Close location picker"
                className="p-1.5 text-slate-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3 rounded-2xl bg-[#0B0918] border border-white/10 text-xs space-y-1">
              {detectingLocation ? (
                <p className="text-violet-300">Detecting your GPS location...</p>
              ) : locationCoords ? (
                <>
                  <p className="font-semibold text-emerald-300">GPS Coordinates Detected</p>
                  <p className="font-mono text-slate-300">
                    {locationCoords.lat.toFixed(5)}, {locationCoords.lng.toFixed(5)}
                  </p>
                </>
              ) : (
                <p className="text-slate-400">
                  Browser GPS unavailable or denied — enter your place, landmark, or city below.
                </p>
              )}
            </div>

            <div>
              <label htmlFor="chat-location-place" className="block text-xs text-slate-300 mb-1">
                Place / Landmark / Address
              </label>
              <input
                id="chat-location-place"
                type="text"
                value={locationPlace}
                onChange={(e) => setLocationPlace(e.target.value)}
                placeholder={locationCoords ? 'Optional label (e.g. Marine Drive)' : 'e.g. Kolkata Park Street'}
                className="w-full h-10 px-3 rounded-xl bg-[#0B0918] border border-white/10 text-xs text-white"
              />
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => openLocationPicker(locationTarget)}
                className="h-10 px-3 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-medium text-slate-200"
              >
                Refresh GPS
              </button>
              <button
                type="submit"
                disabled={sendingLocation || (!locationCoords && !locationPlace.trim())}
                className="flex-1 h-10 px-4 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-xs font-semibold text-white disabled:opacity-40"
              >
                {sendingLocation ? 'Sending...' : 'Send Location'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Long-Press Message Action Sheet: React, Reply, Delete */}
      {actionMenuMsg && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Message actions"
          onClick={() => setActionMenuMsg(null)}
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-end sm:items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-3xl bg-[#15112B] border border-white/15 p-4 text-white space-y-3 shadow-2xl"
          >
            <div className="px-2 py-1.5 rounded-2xl bg-[#0B0918] border border-white/10">
              <p className="text-[11px] font-semibold text-pink-200 truncate">
                {actionMenuMsg.senderName}
              </p>
              <p className="text-xs text-slate-300 truncate">{actionMenuMsg.previewText}</p>
            </div>

            <div className="flex items-center justify-between gap-1.5 px-1">
              {QUICK_CHAT_REACTIONS.map((emoji) => {
                const active = (actionMenuMsg.reactions[emoji] || []).includes(currentUser.id);
                return (
                  <button
                    key={emoji}
                    type="button"
                    onClick={() => handleReactMessage(actionMenuMsg.scope, actionMenuMsg.id, emoji)}
                    aria-label={`React with ${emoji}`}
                    className={`min-h-[42px] min-w-[42px] rounded-2xl text-xl flex items-center justify-center border transition-transform active:scale-95 ${
                      active
                        ? 'bg-pink-500/30 border-pink-400'
                        : 'bg-white/5 border-white/10 hover:bg-white/15'
                    }`}
                  >
                    {emoji}
                  </button>
                );
              })}
            </div>

            <div className="space-y-1.5 pt-1 border-t border-white/10">
              <button
                type="button"
                onClick={() => handleStartReply(actionMenuMsg)}
                className="w-full h-11 px-4 rounded-2xl bg-white/5 hover:bg-white/10 text-sm font-medium text-white flex items-center gap-3"
              >
                <Reply className="w-4 h-4 text-violet-300" />
                <span>Reply</span>
              </button>

              {actionMenuMsg.isMine && (
                <button
                  type="button"
                  disabled={deletingMsgId === actionMenuMsg.id}
                  onClick={() => handleDeleteMessage(actionMenuMsg.scope, actionMenuMsg.id)}
                  className="w-full h-11 px-4 rounded-2xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-400/25 text-sm font-semibold text-rose-200 flex items-center gap-3 disabled:opacity-50"
                >
                  <Trash2 className="w-4 h-4 text-rose-300" />
                  <span>{deletingMsgId === actionMenuMsg.id ? 'Deleting...' : 'Delete Message'}</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => setActionMenuMsg(null)}
                className="w-full h-10 rounded-2xl bg-transparent hover:bg-white/5 text-xs font-medium text-slate-400"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      <MediaLibraryPicker
        open={Boolean(mediaPickerTarget)}
        initialTab={mediaPickerTarget?.tab || 'emojis'}
        isPremium={isPremium}
        onClose={() => setMediaPickerTarget(null)}
        onOpenStore={onUnlockClick}
        onSelectToken={(token) => {
          if (!token.startsWith('[VIBE_MEDIA:')) {
            if (mediaPickerTarget?.scope === 'group') {
              setGroupText((prev) => `${prev}${token}`);
            } else {
              setText((prev) => `${prev}${token}`);
            }
            setMediaPickerTarget(null);
            return;
          }
          if (mediaPickerTarget?.scope === 'group') {
            handleSendGroupText(token);
          } else {
            sendDirectText(token);
          }
          setMediaPickerTarget(null);
        }}
        onNotify={onNotify}
        currentUserLoggedIn={Boolean(currentUser)}
        onRequireAuth={onRequireAuth}
      />

      <ChatMediaLightbox
        media={lightboxMedia}
        onClose={() => setLightboxMedia(null)}
        onNotify={onNotify}
      />

      <GroupShareLinkModal
        open={Boolean(createdShareGroup)}
        groupName={createdShareGroup?.name || ''}
        inviteCode={createdShareGroup?.inviteCode || ''}
        onClose={() => setCreatedShareGroup(null)}
        onNotify={onNotify}
      />

      <GroupInviteJoinModal
        group={invitePreview}
        joining={joiningByCode}
        onJoin={handleJoinGroupByCode}
        onClose={() => setInvitePreview(null)}
      />

      <ViewOnceModal
        item={activeViewOnce}
        onClose={() => setActiveViewOnce(null)}
      />

      <ReportUserModal
        target={reportTarget}
        reporterUsername={currentUser?.username}
        onClose={() => setReportTarget(null)}
        onNotify={onNotify}
      />
    </div>
  );
}
