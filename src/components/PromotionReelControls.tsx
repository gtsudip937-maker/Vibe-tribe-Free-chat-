import { ExternalLink, Lock, Megaphone, ShieldCheck, ShoppingBag } from 'lucide-react';
import type { UserProfile } from '../types/vibe';
import {
  PROMO_CTA_PRESETS,
  getPromoReelEligibility,
  sanitizePromoLabel,
  validatePromotionLink,
} from '../lib/promoReels';

interface PromotionReelControlsProps {
  currentUser: UserProfile | null;
  isPromotion: boolean;
  promoUrl: string;
  promoLabel: string;
  onTogglePromotion: (enabled: boolean) => void;
  onChangePromoUrl: (url: string) => void;
  onChangePromoLabel: (label: string) => void;
  idPrefix?: string;
}

export function PromotionReelControls({
  currentUser,
  isPromotion,
  promoUrl,
  promoLabel,
  onTogglePromotion,
  onChangePromoUrl,
  onChangePromoLabel,
  idPrefix = 'reel-promo',
}: PromotionReelControlsProps) {
  const eligibility = getPromoReelEligibility(currentUser);
  const trimmedUrl = promoUrl.trim();
  const linkCheck = trimmedUrl ? validatePromotionLink(trimmedUrl) : null;

  return (
    <div
      data-testid={`${idPrefix}-controls`}
      className={`rounded-2xl border p-3.5 space-y-3 transition-colors ${
        isPromotion && eligibility.eligible
          ? 'bg-gradient-to-br from-amber-500/10 via-[#120F24] to-pink-500/10 border-amber-400/40'
          : 'bg-[#0B0918] border-white/10'
      }`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs font-bold text-white flex items-center gap-1.5">
              <Megaphone className="w-3.5 h-3.5 text-amber-300 shrink-0" />
              Promotion Reel (Product Link)
            </span>
            {eligibility.isAdmin ? (
              <span
                data-testid={`${idPrefix}-admin-badge`}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-500/15 border border-emerald-400/35 text-[10px] font-semibold text-emerald-200"
              >
                <ShieldCheck className="w-3 h-3" />
                Admin Always Active
              </span>
            ) : eligibility.eligible ? (
              <span
                data-testid={`${idPrefix}-unlocked-badge`}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-500/15 border border-emerald-400/35 text-[10px] font-semibold text-emerald-200"
              >
                Unlocked ({eligibility.followersCount.toLocaleString()}+ Followers)
              </span>
            ) : (
              <span
                data-testid={`${idPrefix}-locked-badge`}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-500/15 border border-amber-400/35 text-[10px] font-semibold text-amber-200"
              >
                <Lock className="w-3 h-3" />
                Needs {eligibility.requiredFollowers.toLocaleString()} Followers
              </span>
            )}
          </div>
          <p className="text-[11px] text-slate-400 leading-snug">
            {eligibility.eligible
              ? 'Attach any product, store, or affiliate link directly on your Reel with a clickable Shop button.'
              : `Unlock Promotion Reels at ${eligibility.requiredFollowers.toLocaleString()} followers (always active for Admin).`}
          </p>
        </div>

        <button
          type="button"
          role="switch"
          aria-checked={eligibility.eligible && isPromotion}
          aria-label="Enable Promotion Reel"
          data-testid={`${idPrefix}-toggle`}
          disabled={!eligibility.eligible}
          onClick={() => {
            if (!eligibility.eligible) return;
            onTogglePromotion(!isPromotion);
          }}
          className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full border transition-colors ${
            !eligibility.eligible
              ? 'bg-white/5 border-white/10 opacity-45 cursor-not-allowed'
              : isPromotion
                ? 'bg-gradient-to-r from-amber-500 to-pink-500 border-amber-300/60'
                : 'bg-white/10 border-white/15 hover:bg-white/15'
          }`}
        >
          <span
            className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${
              eligibility.eligible && isPromotion ? 'translate-x-6' : 'translate-x-1'
            }`}
          />
        </button>
      </div>

      {!eligibility.eligible && (
        <div
          data-testid={`${idPrefix}-progress`}
          className="rounded-xl bg-[#141028] border border-white/10 p-2.5 space-y-1.5"
        >
          <div className="flex items-center justify-between text-[11px]">
            <span className="text-slate-300 font-medium">
              Followers Progress
            </span>
            <span className="font-bold text-amber-200 tabular-nums">
              {eligibility.followersCount.toLocaleString()} /{' '}
              {eligibility.requiredFollowers.toLocaleString()}
            </span>
          </div>
          <div className="h-1.5 w-full rounded-full bg-white/10 overflow-hidden">
            <div
              className="h-full rounded-full bg-gradient-to-r from-amber-400 to-pink-500 transition-all"
              style={{ width: `${Math.max(4, eligibility.progressPct)}%` }}
            />
          </div>
          <p className="text-[10px] text-slate-400">
            {eligibility.remainingFollowers.toLocaleString()} more follower
            {eligibility.remainingFollowers === 1 ? '' : 's'} required to unlock Promotion Reels.
          </p>
        </div>
      )}

      {eligibility.eligible && isPromotion && (
        <div className="space-y-3 pt-1 border-t border-white/10">
          <div>
            <label
              htmlFor={`${idPrefix}-url`}
              className="block text-[11px] font-semibold text-slate-200 mb-1"
            >
              Product or Store Link *
            </label>
            <input
              id={`${idPrefix}-url`}
              data-testid={`${idPrefix}-url-input`}
              type="url"
              value={promoUrl}
              onChange={(e) => onChangePromoUrl(e.target.value)}
              placeholder="https://amazon.in/dp/... or https://yourshop.in/product"
              maxLength={500}
              className="w-full h-10 px-3 rounded-xl bg-[#131026] border border-white/15 focus:border-amber-400/60 focus:outline-none text-xs text-white placeholder:text-slate-500"
            />
            {linkCheck && !linkCheck.valid ? (
              <p className="text-[11px] text-rose-300 mt-1">{linkCheck.error}</p>
            ) : linkCheck?.valid ? (
              <p className="text-[11px] text-emerald-300 mt-1 flex items-center gap-1">
                <ExternalLink className="w-3 h-3 shrink-0" />
                <span className="truncate">
                  Verified link preview: {linkCheck.hostname}
                </span>
              </p>
            ) : (
              <p className="text-[10px] text-slate-400 mt-1">
                Starts with https:// or domain name — viewers can tap to open the product page.
              </p>
            )}
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor={`${idPrefix}-label`}
              className="block text-[11px] font-semibold text-slate-200"
            >
              Button Text
            </label>
            <div className="flex flex-wrap gap-1.5">
              {PROMO_CTA_PRESETS.map((preset) => {
                const active = sanitizePromoLabel(promoLabel) === preset;
                return (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => onChangePromoLabel(preset)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors ${
                      active
                        ? 'bg-gradient-to-r from-amber-500 to-pink-500 text-white'
                        : 'bg-[#131026] border border-white/10 text-slate-300 hover:text-white'
                    }`}
                  >
                    {preset}
                  </button>
                );
              })}
            </div>
            <div className="relative flex items-center">
              <ShoppingBag className="w-3.5 h-3.5 text-amber-300 absolute left-3 pointer-events-none" />
              <input
                id={`${idPrefix}-label`}
                data-testid={`${idPrefix}-label-input`}
                type="text"
                value={promoLabel}
                onChange={(e) => onChangePromoLabel(e.target.value)}
                placeholder="Custom CTA label (e.g., Buy Headphones)"
                maxLength={36}
                className="w-full h-9 pl-8 pr-3 rounded-xl bg-[#131026] border border-white/15 focus:border-amber-400/60 focus:outline-none text-xs text-white placeholder:text-slate-500"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
