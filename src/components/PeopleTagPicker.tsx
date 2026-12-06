import { useEffect, useState } from 'react';
import { AtSign, Check, Search, X } from 'lucide-react';
import type { ShareTargetUser, UserMentionTag } from '../types/vibe';
import { apiFetch } from '../utils/api';
import { Avatar } from './Avatar';
import { VerifiedBlueBadge } from './VerifiedBlueBadge';

interface PeopleTagPickerProps {
  label: string;
  selected: UserMentionTag[];
  onChange: (next: UserMentionTag[]) => void;
  placeholder?: string;
  maxCount?: number;
}

export function PeopleTagPicker({
  label,
  selected,
  onChange,
  placeholder = 'Search @username or name...',
  maxCount = 10,
}: PeopleTagPickerProps) {
  const [expanded, setExpanded] = useState(false);
  const [query, setQuery] = useState('');
  const [candidates, setCandidates] = useState<ShareTargetUser[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!expanded) return;
    let active = true;
    setLoading(true);
    const timer = window.setTimeout(() => {
      apiFetch<{ targets: ShareTargetUser[] }>(
        `/api/social/share-targets?q=${encodeURIComponent(query.trim())}`
      )
        .then((res) => {
          if (active) setCandidates(res.targets || []);
        })
        .catch(() => {
          if (active) setCandidates([]);
        })
        .finally(() => {
          if (active) setLoading(false);
        });
    }, 140);

    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [expanded, query]);

  function toggleUser(u: ShareTargetUser) {
    const exists = selected.some((s) => s.id === u.id);
    if (exists) {
      onChange(selected.filter((s) => s.id !== u.id));
      return;
    }
    if (selected.length >= maxCount) return;
    onChange([
      ...selected,
      {
        id: u.id,
        username: u.username,
        displayName: u.displayName,
        avatarUrl: u.avatarUrl,
        isPremium: u.isPremium,
      },
    ]);
  }

  return (
    <div className="space-y-2 rounded-2xl bg-[#0D0A1B] border border-white/10 p-3">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium text-slate-200 flex items-center gap-1.5">
          <AtSign className="w-3.5 h-3.5 text-pink-400" />
          {label}
          {selected.length > 0 && (
            <span className="text-[11px] text-violet-300 font-semibold tabular-nums">
              ({selected.length}/{maxCount})
            </span>
          )}
        </span>
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="text-[11px] font-semibold text-pink-300 hover:text-white px-2.5 py-1 rounded-lg bg-white/5 border border-white/10"
        >
          {expanded ? 'Done' : selected.length > 0 ? '+ Add More' : '+ Select People'}
        </button>
      </div>

      {selected.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {selected.map((user) => (
            <span
              key={user.id}
              className="inline-flex items-center gap-1.5 pl-1.5 pr-2 py-1 rounded-lg bg-violet-500/20 border border-violet-400/35 text-[11px] font-medium text-white"
            >
              <Avatar src={user.avatarUrl} name={user.displayName} size="xs" />
              <span className="truncate max-w-[120px]">@{user.username}</span>
              <button
                type="button"
                onClick={() => onChange(selected.filter((s) => s.id !== user.id))}
                aria-label={`Remove @${user.username}`}
                className="text-slate-300 hover:text-white"
              >
                <X className="w-3 h-3" />
              </button>
            </span>
          ))}
        </div>
      )}

      {expanded && (
        <div className="space-y-2 pt-1 border-t border-white/10">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={placeholder}
              className="w-full h-9 pl-8 pr-3 rounded-xl bg-[#070511] border border-white/10 text-xs text-white placeholder:text-slate-500"
            />
          </div>

          <div className="max-h-36 overflow-y-auto space-y-1 pr-0.5">
            {loading ? (
              <p className="text-[11px] text-slate-400 py-2 text-center">Finding friends...</p>
            ) : candidates.length === 0 ? (
              <p className="text-[11px] text-slate-400 py-2 text-center">No matching people found.</p>
            ) : (
              candidates.map((u) => {
                const isSelected = selected.some((s) => s.id === u.id);
                return (
                  <button
                    key={u.id}
                    type="button"
                    onClick={() => toggleUser(u)}
                    className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl text-left transition-colors ${
                      isSelected
                        ? 'bg-pink-500/20 border border-pink-400/40'
                        : 'bg-[#070511] border border-white/5 hover:bg-white/5'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <Avatar src={u.avatarUrl} name={u.displayName} size="xs" />
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-white truncate flex items-center gap-1">
                          <span className="truncate">{u.displayName}</span>
                          {u.isPremium && <VerifiedBlueBadge size="xs" />}
                        </p>
                        <p className="text-[10px] text-slate-400 truncate">@{u.username}</p>
                      </div>
                    </div>
                    <span
                      className={`w-5 h-5 rounded-md flex items-center justify-center shrink-0 ${
                        isSelected
                          ? 'bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-white'
                          : 'bg-white/5 border border-white/15 text-transparent'
                      }`}
                    >
                      <Check className="w-3 h-3" />
                    </span>
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}
