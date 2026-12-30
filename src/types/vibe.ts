export interface BioSocialLink {
  label: string;
  url: string;
}

export interface SocialBindings {
  instagram?: string;
  whatsapp?: string;
  whatsappBound?: boolean;
  facebook?: string;
}

export interface UserProfile {
  id: string;
  username: string;
  displayName: string;
  phoneMasked: string | null;
  phoneE164?: string | null;
  hasPhone?: boolean;
  e2eeReady?: boolean;
  email?: string | null;
  usernameChangedAt?: number;
  role: 'user' | 'owner';
  bio: string;
  bioLinks?: BioSocialLink[];
  socialBindings?: SocialBindings;
  interests: string[];
  avatarUrl: string;
  coverUrl: string;
  profileFrame: string;
  profileTheme: string;
  nameFont: string;
  nameEffect: string;
  customNickname?: string;
  profileBackground?: string;
  vipBadge: string;
  language: string;
  isPremium: boolean;
  premiumPlanId?: string;
  premiumPlanName?: string;
  premiumStartedAt?: number | null;
  premiumExpiresAt?: number | null;
  chatCallUnlocked: boolean;
  onlineVisible: boolean;
  profilePrivacy: 'public' | 'friends' | 'private';
  allowMediaSave: boolean;
  status: 'active' | 'suspended' | 'temp_blocked' | 'banned';
  suspendedUntil?: number | null;
  lastActiveAt: number;
  followersCount: number;
  followingCount: number;
  createdAt: number;
  online?: boolean;
  isFollowing?: boolean;
  followsMe?: boolean;
  canMessage?: boolean;
  friendStatus?: 'none' | 'sent' | 'received' | 'friends';
}

export interface PostComment {
  id: string;
  postId: string;
  userId: string;
  text: string;
  isPinned: boolean;
  parentCommentId?: string;
  createdAt: number;
  author: {
    id: string;
    username: string;
    displayName: string;
    avatarUrl: string;
    vipBadge: string;
    profileFrame: string;
    customNickname?: string;
    isPremium?: boolean;
  };
}

export interface UserMentionTag {
  id: string;
  username: string;
  displayName: string;
  avatarUrl?: string;
  isPremium?: boolean;
}

export interface FeedPost {
  id: string;
  userId: string;
  caption: string;
  mediaUrl: string;
  mediaType: 'image' | 'video';
  filterName: string;
  likesCount: number;
  commentsCount: number;
  sharesCount: number;
  isReel?: boolean;
  isTrending: boolean;
  isPromotion?: boolean;
  promoUrl?: string;
  promoLabel?: string;
  songTitle?: string;
  songArtist?: string;
  songUrl?: string;
  taggedUsers?: UserMentionTag[];
  likedByMe: boolean;
  createdAt: number;
  pinnedComment?: PostComment | null;
  recentComments?: PostComment[];
  author: {
    id: string;
    username: string;
    displayName: string;
    avatarUrl: string;
    vipBadge: string;
    profileFrame: string;
    nameFont: string;
    customNickname?: string;
    isPremium?: boolean;
    isFollowing?: boolean;
  };
}

export interface CommunityItem {
  id: string;
  name: string;
  category: string;
  description: string;
  memberCount: number;
  accent: string;
  joined: boolean;
}

export interface StoryItem {
  id: string;
  userId: string;
  mediaUrl: string;
  mediaType: 'image' | 'video';
  caption: string;
  privacy: 'everyone' | 'friends' | 'selected';
  allowSave: boolean;
  songTitle?: string;
  songArtist?: string;
  songUrl?: string;
  mentions?: UserMentionTag[];
  sharedReelId?: string;
  sharedReelAuthorUsername?: string;
  sharedReelAuthorName?: string;
  sharedReelCaption?: string;
  connectionRelation?: 'you' | 'friend' | 'following' | 'follower' | 'public';
  expiresAt: number;
  createdAt: number;
  author: {
    id: string;
    username: string;
    displayName: string;
    avatarUrl: string;
    profileFrame: string;
    customNickname?: string;
    isPremium?: boolean;
  };
  viewers: Array<{
    id: string;
    display_name: string;
    username: string;
    avatar_url: string;
    viewed_at: number;
  }>;
  viewersCount: number;
  reactions: Array<{
    id: string;
    user_id: string;
    emoji: string;
    reply_text: string;
    display_name: string;
    created_at: number;
  }>;
}

export interface ChatConversation {
  peer: {
    id: string;
    username: string;
    displayName: string;
    avatarUrl: string;
    vipBadge: string;
    profileFrame: string;
    customNickname?: string;
    isPremium?: boolean;
    online: boolean;
    isFollowing?: boolean;
    followsMe?: boolean;
    canMessage?: boolean;
  };
  lastMessage: {
    id: string;
    text: string;
    senderId: string;
    status: 'sent' | 'delivered' | 'read';
    createdAt: number;
  } | null;
  unreadCount: number;
}

export interface MessageReplyRef {
  id: string;
  text: string;
  senderName: string;
}

export interface ChatMessage {
  id: string;
  senderId: string;
  receiverId: string;
  text: string;
  mediaUrl: string;
  mediaType: string;
  fileName: string;
  status: 'sent' | 'delivered' | 'read';
  replyTo?: MessageReplyRef | null;
  reactions?: Record<string, string[]>;
  viewLimit?: 0 | 1 | 2;
  viewsUsed?: number;
  viewOnceExpired?: boolean;
  viewOnceKind?: 'image' | 'video' | 'audio' | 'file' | 'message';
  createdAt: number;
}

export interface CallRecord {
  id: string;
  caller_id: string;
  callee_id: string;
  call_type: 'voice' | 'video';
  status: string;
  duration_sec: number;
  started_at: number;
  caller_name: string;
  callee_name: string;
}

export interface AppNotification {
  id: string;
  type: string;
  title: string;
  body: string;
  isRead: boolean;
  actorId?: string | null;
  actor?: {
    id: string;
    username: string;
    displayName: string;
    avatarUrl?: string;
    isPremium?: boolean;
  } | null;
  meta?: Record<string, string | number | boolean>;
  createdAt: number;
}

export interface MediaAsset {
  id: string;
  url: string;
  mediaType: 'image' | 'video' | 'file';
  source: string;
  privacy: 'public' | 'friends' | 'private';
  originalName: string;
  sizeBytes: number;
  createdAt: number;
}

export interface PaymentTransaction {
  id: string;
  order_id: string;
  payment_id: string;
  purpose: string;
  plan_id?: string;
  duration_days?: number;
  amount_paise: number;
  submitted_amount_inr?: number;
  currency: string;
  status: string;
  gateway: string;
  payment_method?: string;
  utr_reference?: string;
  payer_upi_id?: string;
  screenshot_url?: string;
  owner_note?: string;
  created_at: number;
  verified_at: number | null;
}

export interface SubscriptionPlanItem {
  id: string;
  name: string;
  subtitle: string;
  durationDays: number;
  priceInr: number;
  highlight: 'POPULAR' | 'BEST DEAL' | null;
  sortOrder: number;
  active?: boolean;
}

export interface UserSubscriptionRecord {
  id: string;
  userId: string;
  planId: string;
  planName: string;
  priceInr: number;
  durationDays: number;
  status: 'active' | 'expired' | 'cancelled' | 'suspended';
  startedAt: number;
  expiresAt: number;
  renewedCount: number;
  orderId: string;
  paymentId: string;
  cancelledBy?: string | null;
  cancelReason?: string;
  createdAt: number;
  updatedAt: number;
}

export interface ProfileVisitorItem {
  visitorId: string;
  username: string;
  displayName: string;
  avatarUrl: string;
  profileFrame: string;
  isPremium: boolean;
  visitedAt: number;
}

export interface ManualPaymentConfig {
  upiId: string;
  payeeName: string;
  qrImageUrl: string;
  qrAlternateUrl?: string;
  instructions: string;
  configured: boolean;
}

export interface ShareTargetUser extends UserProfile {
  relation: 'mutual' | 'friend' | 'following' | 'follower' | 'suggested';
}

export interface SupportSettings {
  whatsappUrl: string;
  instagramUrl: string;
  telegramUrl: string;
  supportEmail: string;
  supportNote: string;
  configured: boolean;
}

export interface GroupNotificationPrefs {
  muteCalls: boolean;
  muteMessages: boolean;
  muteMentions: boolean;
  dndEnabled: boolean;
}

export interface GroupMember {
  userId: string;
  username: string;
  displayName: string;
  customNickname?: string;
  avatarUrl: string;
  profileFrame: string;
  isPremium: boolean;
  role: 'owner' | 'admin' | 'member';
  joinedAt: number;
}

export interface GroupMessage {
  id: string;
  groupId: string;
  senderId: string;
  text: string;
  mediaUrl: string;
  mediaType: string;
  fileName: string;
  replyTo?: MessageReplyRef | null;
  reactions?: Record<string, string[]>;
  createdAt: number;
  sender?: {
    id: string;
    username: string;
    displayName: string;
    customNickname?: string;
    avatarUrl: string;
    isPremium: boolean;
  };
}

export interface GroupChat {
  id: string;
  name: string;
  description: string;
  iconUrl: string;
  coverUrl: string;
  wallpaperUrl: string;
  themeId: string;
  bgColor: string;
  emoji: string;
  announcement: string;
  inviteCode?: string;
  createdBy: string;
  createdAt: number;
  updatedAt: number;
  membersCount: number;
  adminsCount?: number;
  maxAdmins?: number;
  myRole: 'owner' | 'admin' | 'member' | null;
  notifications?: GroupNotificationPrefs;
  lastMessage?: {
    id: string;
    text: string;
    senderName: string;
    createdAt: number;
  } | null;
}

export interface UserMemeItem {
  id: string;
  userId: string;
  authorUsername?: string;
  authorDisplayName?: string;
  title: string;
  category: string;
  topText: string;
  bottomText: string;
  mediaUrl: string;
  status: 'pending' | 'approved' | 'rejected';
  createdAt: number;
}

