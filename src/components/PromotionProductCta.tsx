import { ExternalLink, Megaphone, ShoppingBag } from 'lucide-react';
import { sanitizePromoLabel, validatePromotionLink } from '../lib/promoReels';

interface PromotionProductCtaProps {
  promoUrl?: string;
  promoLabel?: string;
  variant?: 'overlay' | 'card' | 'compact';
}

export function PromotionReelBadge() {
  return (
    <span
      data-testid="promo-reel-badge"
      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-500/20 border border-amber-400/45 text-[10px] font-bold uppercase tracking-wide text-amber-200 shrink-0"
    >
      <Megaphone className="w-3 h-3 text-amber-300" />
      Promotion
    </span>
  );
}

export function PromotionProductCta({
  promoUrl,
  promoLabel,
  variant = 'card',
}: PromotionProductCtaProps) {
  const check = validatePromotionLink(promoUrl);
  if (!check.valid) return null;

  const ctaText = sanitizePromoLabel(promoLabel);

  if (variant === 'overlay') {
    return (
      <a
        href={check.normalizedUrl}
        target="_blank"
        rel="noopener noreferrer nofollow ugc"
        onClick={(e) => e.stopPropagation()}
        data-testid="promo-product-cta"
        className="w-full max-w-[340px] flex items-center justify-between gap-2.5 px-3 py-2 rounded-xl bg-gradient-to-r from-amber-500/95 via-pink-500/95 to-violet-600/95 hover:brightness-110 text-white shadow-lg border border-white/25 transition-all"
      >
        <span className="flex items-center gap-2 min-w-0">
          <span className="w-7 h-7 rounded-lg bg-black/25 flex items-center justify-center shrink-0">
            <ShoppingBag className="w-3.5 h-3.5 text-white" />
          </span>
          <span className="min-w-0 leading-tight">
            <span className="block text-xs font-bold truncate">{ctaText}</span>
            <span className="block text-[10px] text-white/85 truncate">{check.hostname}</span>
          </span>
        </span>
        <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-black/30 text-[10px] font-bold shrink-0">
          Open <ExternalLink className="w-3 h-3" />
        </span>
      </a>
    );
  }

  if (variant === 'compact') {
    return (
      <a
        href={check.normalizedUrl}
        target="_blank"
        rel="noopener noreferrer nofollow ugc"
        onClick={(e) => e.stopPropagation()}
        data-testid="promo-product-cta"
        className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-gradient-to-r from-amber-500/20 to-pink-500/20 hover:from-amber-500/30 hover:to-pink-500/30 border border-amber-400/40 text-xs text-white transition-colors"
      >
        <span className="flex items-center gap-2 min-w-0">
          <ShoppingBag className="w-3.5 h-3.5 text-amber-300 shrink-0" />
          <span className="font-bold truncate">{ctaText}</span>
          <span className="text-[11px] text-amber-200/80 truncate">· {check.hostname}</span>
        </span>
        <ExternalLink className="w-3.5 h-3.5 text-amber-200 shrink-0" />
      </a>
    );
  }

  return (
    <a
      href={check.normalizedUrl}
      target="_blank"
      rel="noopener noreferrer nofollow ugc"
      onClick={(e) => e.stopPropagation()}
      data-testid="promo-product-cta"
      className="w-full flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-2xl bg-gradient-to-r from-amber-500/15 via-pink-500/15 to-violet-500/15 hover:from-amber-500/25 hover:to-pink-500/25 border border-amber-400/35 text-white transition-colors"
    >
      <span className="flex items-center gap-2.5 min-w-0">
        <span className="w-8 h-8 rounded-xl bg-amber-500/20 border border-amber-400/35 flex items-center justify-center shrink-0">
          <ShoppingBag className="w-4 h-4 text-amber-300" />
        </span>
        <span className="min-w-0">
          <span className="block text-xs font-bold text-white truncate">{ctaText}</span>
          <span className="block text-[11px] text-amber-200/85 truncate">{check.hostname}</span>
        </span>
      </span>
      <span className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-gradient-to-r from-amber-500 to-pink-500 text-[11px] font-bold text-white shrink-0 shadow">
        Visit Link
        <ExternalLink className="w-3 h-3" />
      </span>
    </a>
  );
}
