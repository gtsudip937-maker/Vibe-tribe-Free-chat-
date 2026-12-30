import React, { useEffect, useState } from 'react';
import { BarChart3, Plus } from 'lucide-react';
import { apiFetch } from '../utils/api';

interface StoryPollData {
  storyId: string;
  question: string;
  optionA: string;
  optionB: string;
  votesA: number;
  votesB: number;
  totalVotes: number;
  pctA: number;
  pctB: number;
  myVote: 'A' | 'B' | null;
}

interface StoryPollWidgetProps {
  storyId: string;
  isOwner: boolean;
  onNotify: (msg: string) => void;
}

export function StoryPollWidget({ storyId, isOwner, onNotify }: StoryPollWidgetProps) {
  const [poll, setPoll] = useState<StoryPollData | null>(null);
  const [showCreate, setShowCreate] = useState(false);
  const [question, setQuestion] = useState('');
  const [optionA, setOptionA] = useState('');
  const [optionB, setOptionB] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setShowCreate(false);
    apiFetch<{ poll: StoryPollData | null }>(`/api/vibe/story-poll/${storyId}`)
      .then((r) => setPoll(r.poll || null))
      .catch(() => setPoll(null));
  }, [storyId]);

  async function handleVote(choice: 'A' | 'B') {
    setBusy(true);
    try {
      const r = await apiFetch<{ poll: StoryPollData }>(`/api/vibe/story-poll/${storyId}/vote`, {
        method: 'POST',
        body: JSON.stringify({ choice }),
      });
      setPoll(r.poll);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Sign in to vote in polls');
    } finally {
      setBusy(false);
    }
  }

  async function handleCreatePoll(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const r = await apiFetch<{ poll: StoryPollData }>(`/api/vibe/story-poll/${storyId}`, {
        method: 'POST',
        body: JSON.stringify({ question, optionA, optionB }),
      });
      setPoll(r.poll);
      setShowCreate(false);
      setQuestion('');
      setOptionA('');
      setOptionB('');
      onNotify('Poll added to your story!');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to create poll');
    } finally {
      setBusy(false);
    }
  }

  if (!poll) {
    if (!isOwner) return null;
    if (!showCreate) {
      return (
        <button
          type="button"
          onClick={() => setShowCreate(true)}
          className="w-full py-2 px-3 rounded-xl bg-white/5 hover:bg-white/10 border border-dashed border-white/20 text-xs font-medium text-violet-200 flex items-center justify-center gap-1.5"
        >
          <Plus className="w-3.5 h-3.5" /> Add Poll Sticker
        </button>
      );
    }
    return (
      <form onSubmit={handleCreatePoll} className="p-3 rounded-2xl bg-[#0B0819]/90 border border-white/15 space-y-2">
        <input
          type="text"
          maxLength={90}
          required
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder="Ask a question..."
          className="w-full h-8 px-2.5 rounded-lg bg-black/50 border border-white/15 text-xs text-white placeholder:text-slate-400"
        />
        <div className="grid grid-cols-2 gap-2">
          <input
            type="text"
            maxLength={32}
            required
            value={optionA}
            onChange={(e) => setOptionA(e.target.value)}
            placeholder="Option A"
            className="h-8 px-2.5 rounded-lg bg-black/50 border border-white/15 text-xs text-white placeholder:text-slate-400"
          />
          <input
            type="text"
            maxLength={32}
            required
            value={optionB}
            onChange={(e) => setOptionB(e.target.value)}
            placeholder="Option B"
            className="h-8 px-2.5 rounded-lg bg-black/50 border border-white/15 text-xs text-white placeholder:text-slate-400"
          />
        </div>
        <div className="flex gap-2">
          <button
            type="submit"
            disabled={busy}
            className="flex-1 h-8 rounded-lg bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-xs font-semibold text-white"
          >
            Add Poll
          </button>
          <button
            type="button"
            onClick={() => setShowCreate(false)}
            className="h-8 px-3 rounded-lg bg-white/10 text-xs text-slate-300"
          >
            Cancel
          </button>
        </div>
      </form>
    );
  }

  return (
    <div className="p-3 rounded-2xl bg-[#0B0819]/85 backdrop-blur-md border border-white/15 space-y-2">
      <p className="text-xs font-semibold text-white flex items-center gap-1.5">
        <BarChart3 className="w-3.5 h-3.5 text-pink-400" />
        {poll.question}
      </p>
      <div className="grid grid-cols-2 gap-2">
        {([
          { key: 'A' as const, label: poll.optionA, pct: poll.pctA },
          { key: 'B' as const, label: poll.optionB, pct: poll.pctB },
        ]).map((opt) => (
          <button
            key={opt.key}
            type="button"
            disabled={busy}
            onClick={() => handleVote(opt.key)}
            className={`relative overflow-hidden h-9 px-2.5 rounded-xl border text-xs font-semibold text-left transition-all ${
              poll.myVote === opt.key
                ? 'border-pink-400 text-white'
                : 'border-white/15 text-slate-200 hover:border-white/30'
            }`}
          >
            {poll.myVote && (
              <span
                className="absolute inset-y-0 left-0 bg-gradient-to-r from-[#8B5CF6]/45 to-[#EC4899]/45 transition-all duration-300"
                style={{ width: `${opt.pct}%` }}
              />
            )}
            <span className="relative z-10 flex items-center justify-between gap-1">
              <span className="truncate">{opt.label}</span>
              {poll.myVote && <span className="tabular-nums text-[10px]">{opt.pct}%</span>}
            </span>
          </button>
        ))}
      </div>
      {poll.totalVotes > 0 && (
        <p className="text-[10px] text-slate-400 text-right tabular-nums">
          {poll.totalVotes} vote{poll.totalVotes === 1 ? '' : 's'}
        </p>
      )}
    </div>
  );
}
