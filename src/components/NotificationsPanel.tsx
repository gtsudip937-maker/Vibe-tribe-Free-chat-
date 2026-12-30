import { useState } from 'react';
import {
  AtSign,
  Bell,
  Heart,
  MessageCircle,
  Phone,
  Send,
  Share2,
  ShieldAlert,
  Sparkles,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import type { AppNotification } from '../types/vibe';
import {
  filterNotificationsByCategory,
  formatNotificationActorHandle,
  getNotificationVisualKind,
  isNotificationNavigable,
  type NotificationCategoryFilter,
  type NotificationVisualKind,
} from '../lib/notifications';
import { formatRelativeTime } from '../utils/api';
import { Avatar } from './Avatar';
import { VerifiedBlueBadge } from './VerifiedBlueBadge';

interface NotificationsPanelProps {
  open: boolean;
  title: string;
  notifications: AppNotification[];
  notifPermission: string;
  onEnableAlerts: () => void;
  onTestAlerts?: () => void;
  onClose: () => void;
  onOpenNotification: (n: AppNotification) => void;
  onOpenUserProfile: (userId: string) => void;
}

const FILTER_TABS: Array<{ id: NotificationCategoryFilter; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'follows', label: 'Follows' },
  { id: 'likes', label: 'Likes' },
  { id: 'comments', label: 'Comments' },
  { id: 'tags', label: '@Tags' },
];

export function NotificationCategoryBadge({ type }: { type: string }) {
  const kind: NotificationVisualKind = getNotificationVisualKind(type);
  if (kind === 'like') {
    return (
      <span
        title="Like"
        className="w-5 h-5 rounded-full bg-rose-500 border-2 border-[#15112B] text-white flex items-center justify-center shadow"
      >
        <Heart className="w-2.5 h-2.5 fill-white" />
      </span>
    );
  }
  if (kind === 'comment') {
    return (
      <span
        title="Comment"
        className="w-5 h-5 rounded-full bg-sky-500 border-2 border-[#15112B] text-white flex items-center justify-center shadow"
      >
        <MessageCircle className="w-2.5 h-2.5 fill-white" />
      </span>
    );
  }
  if (kind === 'follow') {
    return (
      <span
        title="Follow"
        className="w-5 h-5 rounded-full bg-gradient-to-tr from-[#8B5CF6] to-[#EC4899] border-2 border-[#15112B] text-white flex items-center justify-center shadow"
      >
        <UserPlus className="w-2.5 h-2.5" />
      </span>
    );
  }
  if (kind === 'tag') {
    return (
      <span
        title="Mention / Tag"
        className="w-5 h-5 rounded-full bg-pink-500 border-2 border-[#15112B] text-white flex items-center justify-center shadow"
      >
        <AtSign className="w-2.5 h-2.5" />
      </span>
    );
  }
  if (kind === 'story') {
    return (
      <span
        title="Story Activity"
        className="w-5 h-5 rounded-full bg-amber-500 border-2 border-[#15112B] text-white flex items-center justify-center shadow"
      >
        <Sparkles className="w-2.5 h-2.5" />
      </span>
    );
  }
  if (kind === 'share') {
    return (
      <span
        title="Share"
        className="w-5 h-5 rounded-full bg-emerald-500 border-2 border-[#15112B] text-white flex items-center justify-center shadow"
      >
        <Share2 className="w-2.5 h-2.5" />
      </span>
    );
  }
  if (kind === 'message') {
    return (
      <span
        title="Message"
        className="w-5 h-5 rounded-full bg-violet-500 border-2 border-[#15112B] text-white flex items-center justify-center shadow"
      >
        <Send className="w-2.5 h-2.5" />
      </span>
    );
  }
  if (kind === 'call') {
    return (
      <span
        title="Call"
        className="w-5 h-5 rounded-full bg-emerald-600 border-2 border-[#15112B] text-white flex items-center justify-center shadow"
      >
        <Phone className="w-2.5 h-2.5" />
      </span>
    );
  }
  if (kind === 'group') {
    return (
      <span
        title="Group"
        className="w-5 h-5 rounded-full bg-indigo-500 border-2 border-[#15112B] text-white flex items-center justify-center shadow"
      >
        <Users className="w-2.5 h-2.5" />
      </span>
    );
  }
  if (kind === 'report') {
    return (
      <span
        title="Safety Report"
        className="w-5 h-5 rounded-full bg-rose-600 border-2 border-[#15112B] text-white flex items-center justify-center shadow"
      >
        <ShieldAlert className="w-2.5 h-2.5" />
      </span>
    );
  }
  return (
    <span
      title="Notification"
      className="w-5 h-5 rounded-full bg-slate-600 border-2 border-[#15112B] text-white flex items-center justify-center shadow"
    >
      <Bell className="w-2.5 h-2.5" />
    </span>
  );
}

export function NotificationsPanel({
  open,
  title,
  notifications,
  notifPermission,
  onEnableAlerts,
  onTestAlerts,
  onClose,
  onOpenNotification,
  onOpenUserProfile,
}: NotificationsPanelProps) {
  const [filter, setFilter] = useState<NotificationCategoryFilter>('all');

  if (!open) return null;

  const filtered = filterNotificationsByCategory(notifications, filter);

  return (
    <div
      role="dialog"
      aria-label="Notifications"
      data-testid="notifications-activity-panel"
      style={{ top: 'calc(4rem + var(--vt-safe-top))' }}
      className="fixed right-3 sm:right-4 z-40 w-[calc(100vw-1.5rem)] sm:w-96 rounded-2xl bg-[#15112B]/98 backdrop-blur-xl border border-white/15 shadow-2xl p-4 space-y-3"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className="w-7 h-7 rounded-xl bg-gradient-to-tr from-[#8B5CF6] to-[#EC4899] text-white flex items-center justify-center shrink-0">
            <Heart className="w-3.5 h-3.5 fill-white" />
          </span>
          <div className="min-w-0">
            <h3 className="text-sm font-semibold text-white leading-tight truncate">{title}</h3>
            <p className="text-[10px] text-slate-400 truncate">Calls · Messages · Likes · Follows</p>
          </div>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          {notifPermission === 'granted' ? (
            <>
              <span
                data-testid="notif-alerts-active-pill"
                className="px-2 py-0.5 rounded-lg bg-emerald-500/20 border border-emerald-400/30 text-[10px] font-semibold text-emerald-200 whitespace-nowrap shrink-0"
              >
                Alerts ON
              </span>
              {onTestAlerts && (
                <button
                  type="button"
                  data-testid="notif-test-btn"
                  onClick={onTestAlerts}
                  className="px-2 py-1 rounded-lg bg-white/10 hover:bg-white/15 text-[10px] font-semibold text-white whitespace-nowrap shrink-0"
                >
                  Test
                </button>
              )}
            </>
          ) : notifPermission === 'denied' ? (
            <span className="px-2 py-0.5 rounded-lg bg-amber-500/15 border border-amber-400/30 text-[10px] font-semibold text-amber-200 whitespace-nowrap shrink-0">
              Alerts Blocked
            </span>
          ) : notifPermission !== 'unsupported' ? (
            <button
              type="button"
              data-testid="notif-enable-btn"
              onClick={onEnableAlerts}
              className="px-2 py-1 rounded-lg bg-violet-500/25 hover:bg-violet-500/35 text-[10px] font-semibold text-violet-200 whitespace-nowrap shrink-0"
            >
              Enable Alerts
            </button>
          ) : null}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close notifications"
            className="p-1 text-slate-400 hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Category Filter Tabs */}
      <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
        {FILTER_TABS.map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setFilter(tab.id)}
            className={`h-7 px-2.5 rounded-lg text-[11px] font-semibold whitespace-nowrap shrink-0 transition-colors ${
              filter === tab.id
                ? 'bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-white'
                : 'bg-[#0B0918] border border-white/10 text-slate-300 hover:text-white'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {filtered.length === 0 ? (
        <p className="text-xs text-slate-400 py-6 text-center">
          {filter === 'all'
            ? 'No notifications yet.'
            : `No ${filter} notifications yet.`}
        </p>
      ) : (
        <div className="space-y-2 max-h-80 overflow-y-auto pr-0.5">
          {filtered.map((n) => {
            const actorHandle = formatNotificationActorHandle(n);
            const actorId = n.actor?.id || n.actorId || (n.meta?.userId ? String(n.meta.userId) : '');
            const clickable = isNotificationNavigable(n);

            return (
              <div
                key={n.id}
                className={`p-2.5 rounded-xl bg-[#0B0918] border transition-colors flex items-start gap-2.5 ${
                  n.isRead ? 'border-white/5' : 'border-pink-400/35 bg-[#120D24]'
                }`}
              >
                {/* Avatar + Instagram-style Category Symbol Overlay */}
                <button
                  type="button"
                  onClick={() => {
                    if (actorId) onOpenUserProfile(actorId);
                    else if (clickable) onOpenNotification(n);
                  }}
                  aria-label={actorHandle ? `View ${actorHandle} profile` : n.title}
                  className="relative shrink-0 mt-0.5"
                >
                  <Avatar
                    src={n.actor?.avatarUrl}
                    name={n.actor?.displayName || actorHandle || n.title}
                    size="sm"
                  />
                  <span className="absolute -bottom-1 -right-1">
                    <NotificationCategoryBadge type={n.type} />
                  </span>
                </button>

                {/* Main Notification Content + Clickable Actor ID */}
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1 min-w-0">
                      {actorHandle && actorId ? (
                        <button
                          type="button"
                          onClick={() => onOpenUserProfile(actorId)}
                          className="text-xs font-bold text-pink-200 hover:text-white inline-flex items-center gap-1 truncate max-w-[155px]"
                        >
                          <span className="truncate">{actorHandle}</span>
                          {n.actor?.isPremium && <VerifiedBlueBadge size="xs" />}
                        </button>
                      ) : (
                        <span className="text-xs font-semibold text-white truncate">{n.title}</span>
                      )}
                      {actorHandle && (
                        <span className="text-[10px] font-medium text-violet-300/90 truncate">
                          · {n.title}
                        </span>
                      )}
                    </div>
                    {clickable && (
                      <button
                        type="button"
                        onClick={() => onOpenNotification(n)}
                        className="text-[10px] text-pink-300 hover:text-white font-semibold shrink-0 px-2 py-0.5 rounded-md bg-white/5 hover:bg-white/10"
                      >
                        Open
                      </button>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => clickable && onOpenNotification(n)}
                    className={`w-full text-left mt-0.5 ${
                      clickable ? 'cursor-pointer hover:text-white' : 'cursor-default'
                    }`}
                  >
                    <p className="text-xs text-slate-200 leading-snug break-words">{n.body}</p>
                    <p className="text-[10px] text-slate-500 mt-1">{formatRelativeTime(n.createdAt)}</p>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
