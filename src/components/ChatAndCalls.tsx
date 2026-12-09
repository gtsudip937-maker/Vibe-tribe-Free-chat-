import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Phone,
  Video,
  Send,
  Paperclip,
  Download,
  Check,
  CheckCheck,
  Mic,
  MicOff,
  VideoOff,
  Volume2,
  PhoneOff,
  SwitchCamera,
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
} from 'lucide-react';
import type { TranslationKeys } from '../lib/i18n';
import type {
  CallRecord,
  ChatConversation,
  ChatMessage,
  GroupChat,
  GroupMember,
  GroupMessage,
  UserProfile,
} from '../types/vibe';
import { apiFetch, formatRelativeTime, triggerDeviceDownload, uploadFilesToCloud } from '../utils/api';
import { Avatar } from './Avatar';
import { VerifiedBlueBadge } from './VerifiedBlueBadge';
import { MediaLibraryPicker, RichMediaTextRenderer } from './MediaLibraryPicker';
import {
  buildRtcIceServers,
  clearPendingIceCandidates,
  drainPendingIceCandidates,
  enqueuePendingIceCandidate,
  formatCallMediaErrorMessage,
} from '../lib/callSignaling';
import {
  GROUP_THEMES,
  canEditGroupSettings,
  canUseGroupTheme,
} from '../lib/groupThemes';
import { QUICK_CHAT_REACTIONS, buildReplyPreview } from '../lib/chatHelpers';
import { registerChildBackHandler } from '../lib/backNavigation';

interface ChatAndCallsProps {
  t: TranslationKeys;
  currentUser: UserProfile | null;
  ws: WebSocket | null;
  initialPeerId: string | null;
  initialGroupId?: string | null;
  initialTab?: 'direct' | 'groups';
  openCreateGroupOnMount?: boolean;
  onConsumeGroupShortcut?: () => void;
  incomingCall: {
    callId: string;
    callType: 'voice' | 'video';
    fromUserId: string;
    fromName: string;
    fromAvatar: string;
    sdp: RTCSessionDescriptionInit;
  } | null;
  onClearIncomingCall: () => void;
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
  initialTab,
  openCreateGroupOnMount,
  onConsumeGroupShortcut,
  incomingCall,
  onClearIncomingCall,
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
  const [newGroupThemeId, setNewGroupThemeId] = useState('dark-premium');
  const [newGroupMemberIds, setNewGroupMemberIds] = useState<string[]>([]);
  const [groupFriendCandidates, setGroupFriendCandidates] = useState<UserProfile[]>([]);
  const [creatingGroup, setCreatingGroup] = useState(false);

  // Group Settings & 30-Theme Preview Drawer state
  const [groupSettingsOpen, setGroupSettingsOpen] = useState(false);
  const [editGroupName, setEditGroupName] = useState('');
  const [editGroupDesc, setEditGroupDesc] = useState('');
  const [editGroupEmoji, setEditGroupEmoji] = useState('💬');
  const [editGroupAnnouncement, setEditGroupAnnouncement] = useState('');
  const [editGroupThemeId, setEditGroupThemeId] = useState('dark-premium');
  const [editGroupWallpaper, setEditGroupWallpaper] = useState('');
  const [editGroupBgColor, setEditGroupBgColor] = useState('#0B0F1E');
  const [addMemberHandle, setAddMemberHandle] = useState('');
  const [savingGroup, setSavingGroup] = useState(false);

  // GIF, Meme & Emoji Picker + Location Share state
  const [mediaPickerTarget, setMediaPickerTarget] = useState<{
    scope: 'dm' | 'group';
    tab: 'gifs' | 'memes' | 'emojis';
  } | null>(null);
  const [locationTarget, setLocationTarget] = useState<'dm' | 'group' | null>(null);
  const [locationPlace, setLocationPlace] = useState('');
  const [locationCoords, setLocationCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [detectingLocation, setDetectingLocation] = useState(false);
  const [sendingLocation, setSendingLocation] = useState(false);

  // Instagram DM inbox & global user search
  const [inboxQuery, setInboxQuery] = useState('');
  const [directoryMatches, setDirectoryMatches] = useState<UserProfile[]>([]);

  // Active WebRTC Call State
  const [activeCall, setActiveCall] = useState<{
    callId: string;
    peerId: string;
    peerName: string;
    peerAvatar?: string;
    callType: 'voice' | 'video';
    status: 'calling' | 'connected';
    startedAt: number;
  } | null>(null);
  const [callSec, setCallSec] = useState(0);
  const [micMuted, setMicMuted] = useState(false);
  const [camOff, setCamOff] = useState(false);
  const [speakerOn, setSpeakerOn] = useState(true);
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');

  const pcRef = useRef<RTCPeerConnection | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const remoteStreamRef = useRef<MediaStream | null>(null);
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteAudioRef = useRef<HTMLAudioElement | null>(null);
  const typingTimeoutRef = useRef<number | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const dmInputRef = useRef<HTMLInputElement | null>(null);
  const groupInputRef = useRef<HTMLInputElement | null>(null);
  const longPressTimerRef = useRef<number | null>(null);
  const pointerStartRef = useRef<{ x: number; y: number } | null>(null);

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
      const data = await apiFetch<{ messages: ChatMessage[] }>(`/api/chat/messages/${peerId}`);
      setMessages(data.messages);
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
      setGroupMessages(res.messages || []);
      setEditGroupName(res.group.name);
      setEditGroupDesc(res.group.description || '');
      setEditGroupEmoji(res.group.emoji || '💬');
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
              });
            }
          })
          .catch(() => {});
      } else {
        setFallbackPeer(null);
      }
    }
  }, [activePeerId, currentUser?.id]);

  // Auto-scroll to latest message
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, groupMessages.length, activePeerId, activeGroupId, chatTab]);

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

  // Call duration timer
  useEffect(() => {
    if (!activeCall || activeCall.status !== 'connected') {
      setCallSec(0);
      return;
    }
    const i = window.setInterval(() => setCallSec((s) => s + 1), 1000);
    return () => window.clearInterval(i);
  }, [activeCall?.status, activeCall?.callId]);

  // Bind local and remote MediaStreams AFTER the call overlay mounts <video>/<audio> elements
  useEffect(() => {
    if (!activeCall) return;
    if (localVideoRef.current && localStreamRef.current) {
      if (localVideoRef.current.srcObject !== localStreamRef.current) {
        localVideoRef.current.srcObject = localStreamRef.current;
      }
      localVideoRef.current.play().catch(() => {});
    }
    if (activeCall.callType === 'video' && remoteVideoRef.current && remoteStreamRef.current) {
      if (remoteVideoRef.current.srcObject !== remoteStreamRef.current) {
        remoteVideoRef.current.srcObject = remoteStreamRef.current;
      }
      remoteVideoRef.current.muted = !speakerOn;
      remoteVideoRef.current.play().catch(() => {});
    }
    if (activeCall.callType === 'voice' && remoteAudioRef.current && remoteStreamRef.current) {
      if (remoteAudioRef.current.srcObject !== remoteStreamRef.current) {
        remoteAudioRef.current.srcObject = remoteStreamRef.current;
      }
      remoteAudioRef.current.muted = !speakerOn;
      remoteAudioRef.current.play().catch(() => {});
    }
  }, [activeCall?.callId, activeCall?.status, activeCall?.callType, speakerOn]);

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
            setMessages((prev) => (prev.some((x) => x.id === m.id) ? prev : [...prev, m]));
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
        } else if (event === 'call:answer' && pcRef.current) {
          const pc = pcRef.current;
          const answerCallId = String(payload.callId || activeCall?.callId || '');
          pc.setRemoteDescription(
            new RTCSessionDescription(payload.sdp as RTCSessionDescriptionInit)
          )
            .then(async () => {
              const queued = drainPendingIceCandidates(answerCallId);
              for (const cand of queued) {
                await pc.addIceCandidate(new RTCIceCandidate(cand)).catch(() => {});
              }
            })
            .catch(() => {});
          setActiveCall((c) => (c ? { ...c, status: 'connected', startedAt: Date.now() } : c));
        } else if (event === 'call:ice' && payload.candidate) {
          const cid = String(payload.callId || '');
          const candidate = payload.candidate as RTCIceCandidateInit;
          if (pcRef.current && pcRef.current.remoteDescription) {
            pcRef.current.addIceCandidate(new RTCIceCandidate(candidate)).catch(() => {});
          } else if (cid) {
            enqueuePendingIceCandidate(cid, candidate);
          }
        } else if (event === 'call:error') {
          cleanupCall();
          onNotify(String(payload.error || 'Call could not be connected.'));
        } else if (event === 'call:reject' || event === 'call:end') {
          cleanupCall();
          onNotify(event === 'call:reject' ? 'Call declined.' : 'Call ended.');
          loadCalls();
        } else if (event === 'group:message') {
          const gm = payload as unknown as GroupMessage;
          if (gm.groupId === activeGroupId) {
            setGroupMessages((prev) => (prev.some((x) => x.id === gm.id) ? prev : [...prev, gm]));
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
        }
      } catch {
        // Ignore
      }
    }
    ws.addEventListener('message', onMsg);
    return () => ws.removeEventListener('message', onMsg);
  }, [ws, activePeerId, activeGroupId]);

  function attachRemoteStream(stream: MediaStream, callType: 'voice' | 'video') {
    remoteStreamRef.current = stream;
    if (callType === 'video' && remoteVideoRef.current) {
      remoteVideoRef.current.srcObject = stream;
      remoteVideoRef.current.muted = !speakerOn;
      remoteVideoRef.current.play().catch(() => {});
    }
    if (callType === 'voice' && remoteAudioRef.current) {
      remoteAudioRef.current.srcObject = stream;
      remoteAudioRef.current.muted = !speakerOn;
      remoteAudioRef.current.play().catch(() => {});
    }
  }

  function cleanupCall() {
    if (activeCall?.callId) {
      clearPendingIceCandidates(activeCall.callId);
    }
    if (pcRef.current) {
      pcRef.current.close();
      pcRef.current = null;
    }
    if (localStreamRef.current) {
      for (const tr of localStreamRef.current.getTracks()) tr.stop();
      localStreamRef.current = null;
    }
    remoteStreamRef.current = null;
    if (localVideoRef.current) localVideoRef.current.srcObject = null;
    if (remoteVideoRef.current) remoteVideoRef.current.srcObject = null;
    if (remoteAudioRef.current) remoteAudioRef.current.srcObject = null;
    setActiveCall(null);
    setMicMuted(false);
    setCamOff(false);
  }

  async function startWebRtcCall(callType: 'voice' | 'video') {
    if (!currentUser) {
      onRequireAuth();
      return;
    }
    if (!isUnlocked) {
      onUnlockClick();
      return;
    }
    if (!activePeerId) {
      onNotify('Select a chat to start a call.');
      return;
    }
    if (!ws || ws.readyState !== WebSocket.OPEN) {
      onNotify('Connecting to call server... please tap Call again in a moment.');
      return;
    }
    if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
      onNotify('Voice and video calling requires HTTPS or an updated Android/Chrome browser.');
      return;
    }

    const peer =
      conversations.find((c) => c.peer.id === activePeerId)?.peer ||
      (fallbackPeer?.id === activePeerId ? fallbackPeer : undefined);
    const callId = `call_${Date.now()}`;
    clearPendingIceCandidates(callId);

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: true,
        video: callType === 'video' ? { facingMode } : false,
      });
      localStreamRef.current = stream;

      const pc = new RTCPeerConnection({
        iceServers: buildRtcIceServers(),
      });
      pcRef.current = pc;
      for (const track of stream.getTracks()) pc.addTrack(track, stream);

      pc.ontrack = (ev) => {
        const remoteStream = ev.streams?.[0] || new MediaStream([ev.track]);
        attachRemoteStream(remoteStream, callType);
      };

      pc.onicecandidate = (ev) => {
        if (ev.candidate && ws.readyState === WebSocket.OPEN) {
          ws.send(
            JSON.stringify({
              event: 'call:ice',
              payload: { callId, peerId: activePeerId, candidate: ev.candidate },
            })
          );
        }
      };

      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);

      setActiveCall({
        callId,
        peerId: activePeerId,
        peerName: peer?.displayName || 'Peer',
        peerAvatar: peer?.avatarUrl,
        callType,
        status: 'calling',
        startedAt: Date.now(),
      });

      ws.send(
        JSON.stringify({
          event: 'call:offer',
          payload: { callId, peerId: activePeerId, callType, sdp: offer },
        })
      );
    } catch (err) {
      onNotify(formatCallMediaErrorMessage(err, callType));
      cleanupCall();
    }
  }

  async function handleAcceptIncomingCall() {
    if (!incomingCall) return;
    if (!ws || ws.readyState !== WebSocket.OPEN) {
      onNotify('Reconnecting call server... please try accepting again.');
      return;
    }
    if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
      onNotify('Voice and video calling requires HTTPS or an updated Android/Chrome browser.');
      return;
    }

    const callToAccept = incomingCall;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: true,
        video: callToAccept.callType === 'video' ? { facingMode } : false,
      });
      localStreamRef.current = stream;

      const pc = new RTCPeerConnection({
        iceServers: buildRtcIceServers(),
      });
      pcRef.current = pc;
      for (const track of stream.getTracks()) pc.addTrack(track, stream);

      pc.ontrack = (ev) => {
        const remoteStream = ev.streams?.[0] || new MediaStream([ev.track]);
        attachRemoteStream(remoteStream, callToAccept.callType);
      };

      pc.onicecandidate = (ev) => {
        if (ev.candidate && ws.readyState === WebSocket.OPEN) {
          ws.send(
            JSON.stringify({
              event: 'call:ice',
              payload: { callId: callToAccept.callId, peerId: callToAccept.fromUserId, candidate: ev.candidate },
            })
          );
        }
      };

      await pc.setRemoteDescription(new RTCSessionDescription(callToAccept.sdp));
      const queuedIce = drainPendingIceCandidates(callToAccept.callId);
      for (const cand of queuedIce) {
        await pc.addIceCandidate(new RTCIceCandidate(cand)).catch(() => {});
      }

      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);

      ws.send(
        JSON.stringify({
          event: 'call:answer',
          payload: { callId: callToAccept.callId, peerId: callToAccept.fromUserId, sdp: answer },
        })
      );

      setActiveCall({
        callId: callToAccept.callId,
        peerId: callToAccept.fromUserId,
        peerName: callToAccept.fromName,
        peerAvatar: callToAccept.fromAvatar,
        callType: callToAccept.callType,
        status: 'connected',
        startedAt: Date.now(),
      });
      onClearIncomingCall();
    } catch (err) {
      onNotify(formatCallMediaErrorMessage(err, callToAccept.callType));
      cleanupCall();
    }
  }

  async function handleSwitchCamera() {
    if (!activeCall || activeCall.callType !== 'video' || !localStreamRef.current) return;
    const nextFacing = facingMode === 'user' ? 'environment' : 'user';
    try {
      const nextCamStream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: nextFacing },
      });
      const newVideoTrack = nextCamStream.getVideoTracks()[0];
      if (!newVideoTrack) return;

      const oldTracks = localStreamRef.current.getVideoTracks();
      for (const old of oldTracks) {
        localStreamRef.current.removeTrack(old);
        old.stop();
      }
      localStreamRef.current.addTrack(newVideoTrack);
      newVideoTrack.enabled = !camOff;

      const sender = pcRef.current?.getSenders().find((s) => s.track?.kind === 'video');
      if (sender) {
        await sender.replaceTrack(newVideoTrack);
      }
      if (localVideoRef.current) {
        localVideoRef.current.srcObject = localStreamRef.current;
        localVideoRef.current.play().catch(() => {});
      }
      setFacingMode(nextFacing);
    } catch {
      onNotify('Camera switch is not supported on this device.');
    }
  }

  function handleRejectIncomingCall() {
    if (!incomingCall || !ws) return;
    ws.send(
      JSON.stringify({
        event: 'call:reject',
        payload: { callId: incomingCall.callId, peerId: incomingCall.fromUserId },
      })
    );
    onClearIncomingCall();
  }

  function handleEndCall() {
    if (activeCall && ws) {
      ws.send(
        JSON.stringify({
          event: 'call:end',
          payload: {
            callId: activeCall.callId,
            peerId: activeCall.peerId,
            durationSec: callSec,
            missed: activeCall.status !== 'connected',
          },
        })
      );
    }
    cleanupCall();
    loadCalls();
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

    const replyToId = replyingTo?.scope === 'dm' ? replyingTo.id : undefined;
    try {
      const data = await apiFetch<{ message: ChatMessage }>(`/api/chat/messages/${activePeerId}`, {
        method: 'POST',
        body: JSON.stringify({ text: outgoingText, replyToId }),
      });
      setMessages((prev) => [...prev, data.message]);
      setText('');
      if (replyingTo?.scope === 'dm') setReplyingTo(null);
      loadConversations();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to send message');
    }
  }

  async function handleSendText(e: React.FormEvent) {
    e.preventDefault();
    await sendDirectText(text);
  }

  async function handleAttachFile(e: React.ChangeEvent<HTMLInputElement>) {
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
          }),
        });
        setMessages((prev) => [...prev, res.message]);
      }
      if (replyingTo?.scope === 'dm') setReplyingTo(null);
      loadConversations();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'File upload failed');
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
    msgId: string
  ) {
    if (mediaType === 'location') {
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

    if (mediaType === 'video') {
      return (
        <div className="space-y-1.5">
          <video src={mediaUrl} controls className="rounded-2xl max-h-72 w-full object-cover" />
          <button
            type="button"
            onClick={() =>
              triggerDeviceDownload(mediaUrl, fileName || `vibetribe-video-${msgId}`)
                .then(() => onNotify(t.savedNotice))
                .catch((e) => onNotify(e.message))
            }
            className="text-[11px] opacity-85 hover:opacity-100 inline-flex items-center gap-1"
          >
            <Download className="w-3 h-3" /> Save
          </button>
        </div>
      );
    }

    if (mediaType === 'image') {
      return (
        <div className="space-y-1.5">
          <img
            src={mediaUrl}
            alt={fileName || 'Shared media'}
            referrerPolicy="no-referrer"
            className="rounded-2xl max-h-72 w-full object-cover"
          />
          <button
            type="button"
            onClick={() =>
              triggerDeviceDownload(mediaUrl, fileName || `vibetribe-image-${msgId}`)
                .then(() => onNotify(t.savedNotice))
                .catch((e) => onNotify(e.message))
            }
            className="text-[11px] opacity-85 hover:opacity-100 inline-flex items-center gap-1"
          >
            <Download className="w-3 h-3" /> Save
          </button>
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
    return directoryMatches.filter((u) => !existingIds.has(u.id));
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
      const res = await apiFetch<{ id: string }>('/api/groups', {
        method: 'POST',
        body: JSON.stringify({
          name: newGroupName.trim(),
          description: newGroupDesc.trim(),
          emoji: newGroupEmoji.trim() || '💬',
          themeId: newGroupThemeId,
          memberIds: newGroupMemberIds,
        }),
      });
      setCreateGroupOpen(false);
      setNewGroupName('');
      setNewGroupDesc('');
      setNewGroupMemberIds([]);
      await loadGroups();
      setChatTab('groups');
      setActiveGroupId(res.id);
      setMobileThreadOpen(true);
      onNotify('Group chat created!');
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
    try {
      const res = await apiFetch<{ message: GroupMessage }>(`/api/groups/${activeGroupId}/messages`, {
        method: 'POST',
        body: JSON.stringify({ text: outgoing.trim(), replyToId }),
      });
      setGroupMessages((prev) =>
        prev.some((x) => x.id === res.message.id) ? prev : [...prev, res.message]
      );
      setGroupText('');
      if (replyingTo?.scope === 'group') setReplyingTo(null);
      loadGroups();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to send group message');
    }
  }

  async function handleAttachGroupFile(e: React.ChangeEvent<HTMLInputElement>) {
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
          announcement: editGroupAnnouncement.trim(),
          themeId: editGroupThemeId,
          wallpaperUrl: editGroupWallpaper.trim(),
          bgColor: editGroupBgColor.trim(),
        }),
      });
      await loadGroupDetail(activeGroupId);
      await loadGroups();
      setGroupSettingsOpen(false);
      onNotify('Group settings & live theme synced for all members!');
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
      {/* Incoming Call Full-Width Banner */}
      {incomingCall && (
        <div className="px-4 sm:px-6 py-3 bg-[#1F143A] border-b border-pink-400/40 flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <Avatar src={incomingCall.fromAvatar} name={incomingCall.fromName} size="md" frame="violet-aura" />
            <div className="min-w-0">
              <p className="text-sm font-semibold text-white truncate">
                Incoming {incomingCall.callType} call · {incomingCall.fromName}
              </p>
              <p className="text-xs text-violet-200">End-to-end WebRTC audio &amp; video</p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleAcceptIncomingCall}
              className="min-h-[40px] px-4 rounded-full bg-emerald-500 text-slate-950 text-xs font-bold"
            >
              Accept
            </button>
            <button
              type="button"
              onClick={handleRejectIncomingCall}
              className="min-h-[40px] px-4 rounded-full bg-rose-600 text-white text-xs font-bold"
            >
              Decline
            </button>
          </div>
        </div>
      )}

      {/* Full-Screen Active WebRTC Call Stage */}
      {activeCall && (
        <div
          style={{
            paddingTop: 'calc(1.5rem + var(--vt-safe-top))',
            paddingBottom: 'calc(1.5rem + var(--vt-safe-bottom))',
          }}
          className="fixed inset-0 z-40 bg-[#080614] flex flex-col justify-between px-6"
        >
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <Avatar src={activeCall.peerAvatar || ''} name={activeCall.peerName} size="md" />
              <div>
                <p className="text-lg font-display font-bold text-white">{activeCall.peerName}</p>
                <p className="text-xs text-violet-300 font-mono tabular-nums">
                  {activeCall.status === 'calling'
                    ? 'Ringing...'
                    : `${Math.floor(callSec / 60)}:${String(callSec % 60).padStart(2, '0')}`}
                </p>
              </div>
            </div>
            <span className="text-xs text-emerald-300 font-medium">Encrypted Call</span>
          </div>

          {activeCall.callType === 'video' ? (
            <div className="flex-1 my-6 grid grid-cols-1 md:grid-cols-2 gap-4 min-h-0">
              <video ref={remoteVideoRef} autoPlay playsInline className="w-full h-full rounded-3xl bg-black object-cover" />
              <video ref={localVideoRef} autoPlay muted playsInline className="w-full h-full rounded-3xl bg-[#131026] object-cover" />
            </div>
          ) : (
            <div className="flex-1 flex flex-col items-center justify-center gap-4">
              <audio ref={remoteAudioRef} autoPlay playsInline className="hidden" />
              <Avatar src={activeCall.peerAvatar || ''} name={activeCall.peerName} size="xl" frame="violet-aura" />
              <p className="text-base font-semibold text-white">{activeCall.peerName}</p>
              <p className="text-sm text-violet-300">
                {activeCall.status === 'calling' ? 'Calling...' : 'Voice call connected'}
              </p>
            </div>
          )}

          <div className="flex items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => {
                const next = !micMuted;
                setMicMuted(next);
                localStreamRef.current?.getAudioTracks().forEach((tr) => (tr.enabled = !next));
              }}
              aria-label="Toggle microphone"
              className={`min-h-[52px] min-w-[52px] rounded-full flex items-center justify-center ${
                micMuted ? 'bg-rose-500/30 text-rose-200' : 'bg-white/15 text-white'
              }`}
            >
              {micMuted ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
            </button>
            {activeCall.callType === 'video' && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    const next = !camOff;
                    setCamOff(next);
                    localStreamRef.current?.getVideoTracks().forEach((tr) => (tr.enabled = !next));
                  }}
                  aria-label="Toggle camera"
                  className={`min-h-[52px] min-w-[52px] rounded-full flex items-center justify-center ${
                    camOff ? 'bg-rose-500/30 text-rose-200' : 'bg-white/15 text-white'
                  }`}
                >
                  <VideoOff className="w-5 h-5" />
                </button>
                <button
                  type="button"
                  onClick={handleSwitchCamera}
                  aria-label="Switch camera"
                  className="min-h-[52px] min-w-[52px] rounded-full bg-white/15 text-white flex items-center justify-center"
                >
                  <SwitchCamera className="w-5 h-5" />
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => setSpeakerOn((s) => !s)}
              aria-label="Toggle speaker"
              className={`min-h-[52px] min-w-[52px] rounded-full flex items-center justify-center ${
                speakerOn ? 'bg-violet-500/40 text-violet-100' : 'bg-white/15 text-white'
              }`}
            >
              <Volume2 className="w-5 h-5" />
            </button>
            <button
              type="button"
              onClick={handleEndCall}
              aria-label="End call"
              className="min-h-[52px] px-6 rounded-full bg-rose-600 text-white text-sm font-semibold flex items-center gap-2"
            >
              <PhoneOff className="w-5 h-5" /> End
            </button>
          </div>
        </div>
      )}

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
                        <span
                          style={{ background: themeObj.ownBubbleBg }}
                          className="w-11 h-11 rounded-full flex items-center justify-center text-lg shrink-0 shadow"
                        >
                          {g.emoji || themeObj.badgeEmoji}
                        </span>
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-white truncate flex items-center gap-1.5">
                            <span className="truncate">{g.name}</span>
                            {g.myRole === 'admin' && (
                              <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-400/20 text-amber-200">
                                Admin
                              </span>
                            )}
                          </p>
                          <p className="text-xs text-slate-400 truncate mt-0.5">
                            {g.lastMessage
                              ? `${g.lastMessage.senderName}: ${g.lastMessage.text}`
                              : `${g.membersCount} members · ${themeObj.name}`}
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
                    Search any friend by name or @username above to start messaging.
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
            <div
              className="flex-1 h-full flex flex-col min-h-0"
              style={{
                background: activeGroup.wallpaperUrl
                  ? `linear-gradient(rgba(8,6,18,0.72), rgba(8,6,18,0.82)), url(${activeGroup.wallpaperUrl}) center/cover`
                  : activeGroupTheme.bgGradient,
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
                  <span
                    style={{ background: activeGroupTheme.ownBubbleBg }}
                    className="w-10 h-10 rounded-full flex items-center justify-center text-lg shrink-0"
                  >
                    {activeGroup.emoji || activeGroupTheme.badgeEmoji}
                  </span>
                  <div className="min-w-0">
                    <p className="text-sm sm:text-base font-semibold text-white truncate">
                      {activeGroup.name}
                    </p>
                    <p className="text-[11px] text-slate-300 truncate">
                      {activeGroup.membersCount} members · {activeGroupTheme.name} Theme
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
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
                      onClick={() => setGroupSettingsOpen((o) => !o)}
                      className="min-h-[38px] px-3.5 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-xs font-semibold text-white flex items-center gap-1.5"
                    >
                      <Palette className="w-4 h-4" />
                      <span className="hidden sm:inline">Themes &amp; Info</span>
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

              {/* Group Settings & 30-Theme Drawer */}
              {groupSettingsOpen && (
                <div className="p-4 sm:p-5 bg-[#120E24]/95 border-b border-white/15 max-h-[60vh] overflow-y-auto space-y-4">
                  <div className="flex items-center justify-between">
                    <h3 className="font-display text-sm font-bold text-white flex items-center gap-2">
                      <Palette className="w-4 h-4 text-pink-300" />
                      30 Group Chat Themes &amp; Members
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

                  {/* Group Members with Blue Badge & Custom Nickname */}
                  <div className="space-y-2">
                    <p className="text-xs font-semibold text-slate-300">
                      Members ({groupMembers.length})
                    </p>
                    <div className="flex flex-wrap gap-2">
                      {groupMembers.map((gm) => (
                        <div
                          key={gm.userId}
                          className="px-2.5 py-1.5 rounded-xl bg-white/5 border border-white/10 flex items-center gap-2 text-xs"
                        >
                          <Avatar src={gm.avatarUrl} name={gm.displayName} size="xs" />
                          <span className="font-medium text-white">
                            {gm.customNickname || gm.displayName}
                          </span>
                          {gm.isPremium && <VerifiedBlueBadge size="xs" />}
                          {gm.role === 'admin' && (
                            <Shield className="w-3 h-3 text-amber-300" />
                          )}
                        </div>
                      ))}
                    </div>
                  </div>

                  {canEditGroupSettings(activeGroup.myRole) && (
                    <>
                      <form onSubmit={handleAddMemberByHandle} className="flex gap-2">
                        <input
                          type="text"
                          value={addMemberHandle}
                          onChange={(e) => setAddMemberHandle(e.target.value)}
                          placeholder="Add member by @username..."
                          className="flex-1 h-9 px-3 rounded-xl bg-[#0B0918] border border-white/10 text-xs text-white"
                        />
                        <button
                          type="submit"
                          className="h-9 px-3 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-semibold text-white flex items-center gap-1"
                        >
                          <UserPlus className="w-3.5 h-3.5" /> Add
                        </button>
                      </form>

                      <form onSubmit={handleSaveGroupSettings} className="space-y-3">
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
                            className="h-9 px-3 rounded-xl bg-[#0B0918] border border-white/10 text-xs text-white"
                          />
                        </div>
                        <input
                          type="text"
                          value={editGroupAnnouncement}
                          onChange={(e) => setEditGroupAnnouncement(e.target.value)}
                          placeholder="Pinned announcement message..."
                          className="w-full h-9 px-3 rounded-xl bg-[#0B0918] border border-white/10 text-xs text-white"
                        />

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
                          {savingGroup ? 'Syncing Theme...' : 'Save & Sync Group Theme'}
                        </button>
                      </form>
                    </>
                  )}
                </div>
              )}

              {/* Group Messages Stream */}
              <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-4 space-y-2.5">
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
                              {gm.mediaUrl && renderAttachmentContent(gm.mediaUrl, gm.mediaType, gm.fileName, gm.id)}
                              {displayCleanText && gm.mediaType !== 'location' && (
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

              {/* Group Message Composer + 1-Tap Photo, Video, PDF/Doc, Location, Emoji, GIF Bar */}
              {activeGroup.myRole && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    handleSendGroupText(groupText);
                  }}
                  className="px-3 sm:px-5 pt-2 pb-3 border-t border-white/10 bg-black/45 backdrop-blur-md space-y-2 shrink-0"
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

                  <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
                    <label className="px-2.5 h-8 rounded-full bg-violet-500/20 hover:bg-violet-500/35 border border-violet-400/30 text-[11px] font-semibold text-violet-100 flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0">
                      <ImageIcon className="w-3.5 h-3.5 text-violet-300" />
                      <span>Photo</span>
                      <input
                        type="file"
                        accept="image/*"
                        multiple
                        onChange={handleAttachGroupFile}
                        className="sr-only"
                      />
                    </label>
                    <label className="px-2.5 h-8 rounded-full bg-pink-500/20 hover:bg-pink-500/35 border border-pink-400/30 text-[11px] font-semibold text-pink-100 flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0">
                      <Film className="w-3.5 h-3.5 text-pink-300" />
                      <span>Video</span>
                      <input
                        type="file"
                        accept="video/*"
                        multiple
                        onChange={handleAttachGroupFile}
                        className="sr-only"
                      />
                    </label>
                    <label className="px-2.5 h-8 rounded-full bg-sky-500/20 hover:bg-sky-500/35 border border-sky-400/30 text-[11px] font-semibold text-sky-100 flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0">
                      <FileText className="w-3.5 h-3.5 text-sky-300" />
                      <span>PDF / Doc</span>
                      <input
                        type="file"
                        accept=".pdf,application/pdf,.doc,.docx,.txt,.csv,.xls,.xlsx,.ppt,.pptx,.zip"
                        multiple
                        onChange={handleAttachGroupFile}
                        className="sr-only"
                      />
                    </label>
                    <button
                      type="button"
                      onClick={() => openLocationPicker('group')}
                      className="px-2.5 h-8 rounded-full bg-emerald-500/20 hover:bg-emerald-500/35 border border-emerald-400/30 text-[11px] font-semibold text-emerald-100 flex items-center gap-1.5 whitespace-nowrap shrink-0"
                    >
                      <MapPin className="w-3.5 h-3.5 text-emerald-300" />
                      <span>Location</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setMediaPickerTarget({ scope: 'group', tab: 'emojis' })}
                      className="px-2.5 h-8 rounded-full bg-amber-500/20 hover:bg-amber-500/35 border border-amber-400/30 text-[11px] font-semibold text-amber-100 flex items-center gap-1.5 whitespace-nowrap shrink-0"
                    >
                      <Smile className="w-3.5 h-3.5 text-amber-300" />
                      <span>Emoji</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setMediaPickerTarget({ scope: 'group', tab: 'gifs' })}
                      className="px-2.5 h-8 rounded-full bg-fuchsia-500/20 hover:bg-fuchsia-500/35 border border-fuchsia-400/30 text-[11px] font-semibold text-fuchsia-100 flex items-center gap-1.5 whitespace-nowrap shrink-0"
                    >
                      <Sparkles className="w-3.5 h-3.5 text-fuchsia-300" />
                      <span>GIF</span>
                    </button>
                  </div>

                  <div className="flex items-center gap-2 rounded-full bg-[#16122B]/90 border border-white/15 px-2 py-1.5">
                    <label
                      aria-label="Attach all files to group"
                      className="min-h-[38px] min-w-[38px] rounded-full bg-violet-500/20 hover:bg-violet-500/30 text-violet-200 flex items-center justify-center cursor-pointer shrink-0"
                    >
                      <Paperclip className="w-4 h-4" />
                      <input
                        type="file"
                        accept="image/*,video/*,.pdf,.txt,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.zip"
                        multiple
                        onChange={handleAttachGroupFile}
                        className="sr-only"
                      />
                    </label>
                    <button
                      type="button"
                      onClick={() => setMediaPickerTarget({ scope: 'group', tab: 'emojis' })}
                      aria-label="Open Emoji Library"
                      className="min-h-[38px] min-w-[38px] rounded-full bg-white/10 hover:bg-white/20 text-amber-300 flex items-center justify-center shrink-0"
                    >
                      <Smile className="w-4 h-4" />
                    </button>
                    <input
                      ref={groupInputRef}
                      type="text"
                      value={groupText}
                      onChange={(e) => setGroupText(e.target.value)}
                      placeholder={`Message ${activeGroup.name}...`}
                      className="flex-1 h-9 bg-transparent text-sm text-white placeholder:text-slate-400 outline-none px-1.5 min-w-0"
                    />
                    <button
                      type="submit"
                      disabled={!groupText.trim()}
                      className="min-h-[38px] px-4 rounded-full bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-white text-xs font-semibold flex items-center gap-1.5 disabled:opacity-40 shrink-0"
                    >
                      <Send className="w-3.5 h-3.5" />
                      Send
                    </button>
                  </div>
                </form>
              )}
            </div>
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
                      <p className="text-xs text-slate-400 truncate">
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
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => startWebRtcCall('voice')}
                    aria-label={t.voiceCall}
                    title="Free Voice Call"
                    className="min-h-[42px] min-w-[42px] rounded-full bg-white/5 hover:bg-white/15 text-white flex items-center justify-center transition-colors"
                  >
                    <Phone className="w-5 h-5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => startWebRtcCall('video')}
                    aria-label={t.videoCall}
                    title="Free Video Call"
                    className="min-h-[42px] min-w-[42px] rounded-full bg-white/5 hover:bg-white/15 text-pink-300 flex items-center justify-center transition-colors"
                  >
                    <Video className="w-5 h-5" />
                  </button>
                </div>
              </header>

              {/* Full-Height Scrollable Message Canvas */}
              <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-5 space-y-2.5">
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
                              {m.fileName?.startsWith('shared-post:') && (
                                <div className="px-2.5 py-1.5 rounded-xl bg-black/25 border border-white/15 flex items-center justify-between gap-2 text-[11px]">
                                  <span className="font-semibold text-pink-200 truncate">
                                    Shared Vibe · @{m.fileName.split(':')[2] || 'creator'}
                                  </span>
                                </div>
                              )}
                              {m.mediaUrl && renderAttachmentContent(m.mediaUrl, m.mediaType, m.fileName, m.id)}
                              {displayCleanText && m.mediaType !== 'location' && (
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

              {/* Instagram-style Floating Pill Message Composer + 1-Tap Photo, Video, PDF/Doc, Location, Emoji, GIF Bar */}
              <form
                onSubmit={handleSendText}
                className="px-3 sm:px-5 pt-2 pb-3 border-t border-white/10 bg-[#0B0A1A] space-y-2 shrink-0"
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

                <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
                  <label className="px-2.5 h-8 rounded-full bg-violet-500/20 hover:bg-violet-500/35 border border-violet-400/30 text-[11px] font-semibold text-violet-100 flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0">
                    <ImageIcon className="w-3.5 h-3.5 text-violet-300" />
                    <span>Photo</span>
                    <input
                      type="file"
                      accept="image/*"
                      multiple
                      onChange={handleAttachFile}
                      className="sr-only"
                    />
                  </label>
                  <label className="px-2.5 h-8 rounded-full bg-pink-500/20 hover:bg-pink-500/35 border border-pink-400/30 text-[11px] font-semibold text-pink-100 flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0">
                    <Film className="w-3.5 h-3.5 text-pink-300" />
                    <span>Video</span>
                    <input
                      type="file"
                      accept="video/*"
                      multiple
                      onChange={handleAttachFile}
                      className="sr-only"
                    />
                  </label>
                  <label className="px-2.5 h-8 rounded-full bg-sky-500/20 hover:bg-sky-500/35 border border-sky-400/30 text-[11px] font-semibold text-sky-100 flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0">
                    <FileText className="w-3.5 h-3.5 text-sky-300" />
                    <span>PDF / Doc</span>
                    <input
                      type="file"
                      accept=".pdf,application/pdf,.doc,.docx,.txt,.csv,.xls,.xlsx,.ppt,.pptx,.zip"
                      multiple
                      onChange={handleAttachFile}
                      className="sr-only"
                    />
                  </label>
                  <button
                    type="button"
                    onClick={() => openLocationPicker('dm')}
                    className="px-2.5 h-8 rounded-full bg-emerald-500/20 hover:bg-emerald-500/35 border border-emerald-400/30 text-[11px] font-semibold text-emerald-100 flex items-center gap-1.5 whitespace-nowrap shrink-0"
                  >
                    <MapPin className="w-3.5 h-3.5 text-emerald-300" />
                    <span>Location</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setMediaPickerTarget({ scope: 'dm', tab: 'emojis' })}
                    className="px-2.5 h-8 rounded-full bg-amber-500/20 hover:bg-amber-500/35 border border-amber-400/30 text-[11px] font-semibold text-amber-100 flex items-center gap-1.5 whitespace-nowrap shrink-0"
                  >
                    <Smile className="w-3.5 h-3.5 text-amber-300" />
                    <span>Emoji</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setMediaPickerTarget({ scope: 'dm', tab: 'gifs' })}
                    className="px-2.5 h-8 rounded-full bg-fuchsia-500/20 hover:bg-fuchsia-500/35 border border-fuchsia-400/30 text-[11px] font-semibold text-fuchsia-100 flex items-center gap-1.5 whitespace-nowrap shrink-0"
                  >
                    <Sparkles className="w-3.5 h-3.5 text-fuchsia-300" />
                    <span>GIF</span>
                  </button>
                </div>

                <div className="flex items-center gap-2 rounded-full bg-[#16122B] border border-white/15 focus-within:border-violet-400 px-2 py-1.5">
                  <label
                    aria-label="Attach photo, video, or document"
                    className="min-h-[38px] min-w-[38px] rounded-full bg-violet-500/20 hover:bg-violet-500/30 text-violet-200 flex items-center justify-center cursor-pointer shrink-0 transition-colors"
                  >
                    <Paperclip className="w-4 h-4" />
                    <input
                      type="file"
                      accept="image/*,video/*,.pdf,.txt,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.zip"
                      multiple
                      onChange={handleAttachFile}
                      className="sr-only"
                    />
                  </label>

                  <button
                    type="button"
                    onClick={() => setMediaPickerTarget({ scope: 'dm', tab: 'emojis' })}
                    aria-label="Open Emoji Library"
                    className="min-h-[38px] min-w-[38px] rounded-full bg-white/5 hover:bg-white/15 text-amber-300 flex items-center justify-center shrink-0 transition-colors"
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
                    placeholder="Message..."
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
                      onClick={() => sendDirectText('❤️')}
                      aria-label="Send heart reaction"
                      title="Send ❤️"
                      className="min-h-[38px] min-w-[38px] rounded-full hover:bg-white/10 text-pink-400 flex items-center justify-center shrink-0"
                    >
                      <Heart className="w-5 h-5" />
                    </button>
                  )}
                </div>
              </form>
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
            className="w-full max-w-md rounded-3xl bg-[#141028] border border-violet-400/30 p-6 text-white space-y-4"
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
    </div>
  );
}
