import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Sparkles,
  Lock,
  Crown,
  ShieldCheck,
  AlertCircle,
  Clock,
  X,
  Eye,
  Calendar,
  CreditCard,
  RefreshCw,
  ArrowUpRight,
  Wand2,
  Copy,
  Check,
  Upload,
  Maximize2,
  Image as ImageIcon,
} from 'lucide-react';
import type { TranslationKeys } from '../lib/i18n';
import type {
  ManualPaymentConfig,
  PaymentTransaction,
  ProfileVisitorItem,
  SubscriptionPlanItem,
  UserProfile,
  UserSubscriptionRecord,
} from '../types/vibe';
import { apiFetch, formatRelativeTime, uploadFilesToCloud } from '../utils/api';
import { ALL_CATALOG_FILTERS } from '../lib/filters';
import {
  DEFAULT_SUBSCRIPTION_PLANS,
  FREE_VS_PREMIUM_MATRIX,
  PREMIUM_BENEFITS,
  ULTIMATE_FEATURE_STATS,
  formatSubscriptionDate,
  getRemainingDays,
} from '../lib/subscriptions';
import { VerifiedBlueBadge } from './VerifiedBlueBadge';
import { Avatar } from './Avatar';
import { NicknameCreatorModal } from './NicknameCreatorModal';
import { buildUpiAppDeepLinks, detectUpiProviderBrand } from '../lib/paymentVerification';

interface PremiumStoreProps {
  t: TranslationKeys;
  currentUser: UserProfile | null;
  onUserUpdated: (user: UserProfile) => void;
  onNotify: (msg: string) => void;
  onRequireAuth: () => void;
  onCreateGroup?: () => void;
}

interface CatalogItem {
  id: string;
  category: string;
  name: string;
  description: string;
  price_inr: number;
  preview_token: string;
}

interface SubscriptionStatusResponse {
  user: UserProfile;
  isPremium: boolean;
  blueBadgeActive: boolean;
  membershipStatus: 'active' | 'expired' | 'cancelled' | 'suspended';
  activeSubscription: UserSubscriptionRecord | null;
  latestSubscription: UserSubscriptionRecord | null;
  remainingDays: number;
  history: UserSubscriptionRecord[];
  subscriptionPlans: SubscriptionPlanItem[];
  gatewayConfigured: boolean;
  manualPayment?: ManualPaymentConfig;
}

const OFFICIAL_PAYTM_QR_SQUARE = '/assets/payments/paytm_qr_square.jpg';
const OFFICIAL_PAYTM_QR_SLIP = '/assets/payments/paytm_qr_full.jpg';

declare global {
  interface Window {
    Razorpay?: new (opts: Record<string, unknown>) => { open: () => void };
  }
}

async function loadRazorpayScript(): Promise<boolean> {
  if (window.Razorpay) return true;
  return new Promise((resolve) => {
    const script = document.createElement('script');
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    script.onload = () => resolve(true);
    script.onerror = () => resolve(false);
    document.body.appendChild(script);
  });
}

export function PremiumStore({
  t,
  currentUser,
  onUserUpdated,
  onNotify,
  onRequireAuth,
  onCreateGroup,
}: PremiumStoreProps) {
  const [plans, setPlans] = useState<SubscriptionPlanItem[]>(() =>
    DEFAULT_SUBSCRIPTION_PLANS.map((p) => ({ ...p, highlight: p.highlight ?? null }))
  );
  const [catalog, setCatalog] = useState<CatalogItem[]>([]);
  const [gatewayConfigured, setGatewayConfigured] = useState<boolean>(false);
  const [manualConfig, setManualConfig] = useState<ManualPaymentConfig>({
    upiId: 'sudip0007@ptyes',
    payeeName: 'Sudip Dutta',
    qrImageUrl: OFFICIAL_PAYTM_QR_SQUARE,
    qrAlternateUrl: OFFICIAL_PAYTM_QR_SLIP,
    instructions:
      'Scan this Paytm QR code (or pay to sudip0007@ptyes), enter the exact plan amount, and submit your UTR number + optional screenshot for Owner bank verification.',
    configured: true,
  });
  const [supportedMethods, setSupportedMethods] = useState<string[]>([
    'Paytm QR (UPI)',
    'GPay / PhonePe',
    'UTR Verification',
  ]);

  const [subStatus, setSubStatus] = useState<SubscriptionStatusResponse | null>(null);
  const [transactions, setTransactions] = useState<PaymentTransaction[]>([]);
  const [visitors, setVisitors] = useState<ProfileVisitorItem[]>([]);
  const [visitorsLocked, setVisitorsLocked] = useState(true);

  const [selectedPlan, setSelectedPlan] = useState<SubscriptionPlanItem | null>(null);
  const [enteredAmountInr, setEnteredAmountInr] = useState('');
  const [utrInput, setUtrInput] = useState('');
  const [payerUpiInput, setPayerUpiInput] = useState('');
  const [screenshotUrl, setScreenshotUrl] = useState('');
  const [uploadingScreenshot, setUploadingScreenshot] = useState(false);
  const [copiedUpi, setCopiedUpi] = useState(false);
  const [qrViewMode, setQrViewMode] = useState<'primary' | 'alternate'>('primary');
  const [zoomedQrOpen, setZoomedQrOpen] = useState(false);
  const [launchedUpiApp, setLaunchedUpiApp] = useState<string | null>(null);
  const [showQrPanel, setShowQrPanel] = useState(true);

  const [processingCheckout, setProcessingCheckout] = useState(false);
  const [verifyingNow, setVerifyingNow] = useState(false);
  const [pendingVerification, setPendingVerification] = useState<{
    orderId: string;
    planName: string;
    priceInr: number;
    utr: string;
    startedAt: number;
  } | null>(null);
  const [paymentResult, setPaymentResult] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);
  const [previewMode, setPreviewMode] = useState<string>('neon-name');
  const [nicknameModalOpen, setNicknameModalOpen] = useState(false);

  async function loadData() {
    try {
      const cat = await apiFetch<{
        items: CatalogItem[];
        subscriptionPlans?: SubscriptionPlanItem[];
        gatewayConfigured: boolean;
        manualPayment?: ManualPaymentConfig;
        supportedMethods?: string[];
      }>('/api/payments/catalog');
      setCatalog(cat.items || []);
      if (cat.subscriptionPlans && cat.subscriptionPlans.length > 0) {
        setPlans(cat.subscriptionPlans.filter((p) => p.active !== false));
      }
      setGatewayConfigured(Boolean(cat.gatewayConfigured));
      if (cat.manualPayment) {
        setManualConfig({
          ...cat.manualPayment,
          qrImageUrl: cat.manualPayment.qrImageUrl || OFFICIAL_PAYTM_QR_SQUARE,
          qrAlternateUrl: cat.manualPayment.qrAlternateUrl || OFFICIAL_PAYTM_QR_SLIP,
          upiId: cat.manualPayment.upiId || 'sudip0007@ptyes',
          payeeName: cat.manualPayment.payeeName || 'Sudip Dutta',
        });
      }
      if (cat.supportedMethods?.length) {
        setSupportedMethods(cat.supportedMethods);
      }
    } catch {
      // Keep default plans visible
    }

    if (currentUser) {
      try {
        const [statusRes, histRes, visRes] = await Promise.all([
          apiFetch<SubscriptionStatusResponse>('/api/payments/subscription-status'),
          apiFetch<{ transactions: PaymentTransaction[] }>('/api/payments/history'),
          apiFetch<{ visitors: ProfileVisitorItem[]; locked: boolean }>(
            '/api/social/profile-visitors'
          ),
        ]);
        setSubStatus(statusRes);
        if (statusRes.subscriptionPlans?.length) {
          setPlans(statusRes.subscriptionPlans.filter((p) => p.active !== false));
        }
        if (statusRes.manualPayment) {
          setManualConfig({
            ...statusRes.manualPayment,
            qrImageUrl: statusRes.manualPayment.qrImageUrl || OFFICIAL_PAYTM_QR_SQUARE,
            qrAlternateUrl: statusRes.manualPayment.qrAlternateUrl || OFFICIAL_PAYTM_QR_SLIP,
            upiId: statusRes.manualPayment.upiId || 'sudip0007@ptyes',
            payeeName: statusRes.manualPayment.payeeName || 'Sudip Dutta',
          });
        }
        setGatewayConfigured(Boolean(statusRes.gatewayConfigured));
        setTransactions(histRes.transactions || []);
        setVisitors(visRes.visitors || []);
        setVisitorsLocked(Boolean(visRes.locked));
      } catch {
        // Ignore transient errors
      }
    } else {
      setSubStatus(null);
      setTransactions([]);
      setVisitors([]);
      setVisitorsLocked(true);
    }
  }

  useEffect(() => {
    loadData();
  }, [currentUser?.id, currentUser?.isPremium, currentUser?.premiumExpiresAt]);

  useEffect(() => {
    const onSync = () => {
      loadData();
    };
    const onVerified = () => {
      setPendingVerification((prev) => {
        if (!prev) return null;
        setPaymentResult({
          type: 'success',
          message: `Real payment detected & verified! Your ${prev.planName} (₹${prev.priceInr}) plan and Blue Badge are now active.`,
        });
        return null;
      });
      loadData();
    };
    window.addEventListener('vibe:payment-sync', onSync);
    window.addEventListener('vibe:payment-verified', onVerified);
    return () => {
      window.removeEventListener('vibe:payment-sync', onSync);
      window.removeEventListener('vibe:payment-verified', onVerified);
    };
  }, [currentUser?.id]);

  async function checkPendingVerification(orderId: string, silent = false) {
    if (!currentUser || !orderId) return;
    if (!silent) setVerifyingNow(true);
    try {
      const checkRes = await apiFetch<{
        orderId: string;
        status: string;
        verified: boolean;
        autoApproved: boolean;
        note?: string;
        user?: UserProfile;
      }>(`/api/payments/verify-status/${encodeURIComponent(orderId)}`, {
        method: 'POST',
      });

      if (checkRes.verified) {
        if (checkRes.user) {
          onUserUpdated(checkRes.user);
        }
        setPendingVerification((prev) => {
          const planTitle = prev?.planName || 'Premium';
          setPaymentResult({
            type: 'success',
            message: `Real payment detected & verified automatically! Your ${planTitle} subscription and Premium Blue Badge are now active.`,
          });
          return null;
        });
        onNotify('Payment verified & auto-approved! Your Premium plan is live.');
        loadData();
      } else if (checkRes.status === 'rejected' || checkRes.status === 'failed') {
        setPendingVerification(null);
        setPaymentResult({
          type: 'error',
          message: checkRes.note || 'Payment verification failed or was rejected.',
        });
        loadData();
      } else if (!silent) {
        onNotify('Still waiting for bank/UPI credit confirmation. Checking automatically...');
      }
    } catch {
      // Keep polling on transient network issue
    } finally {
      if (!silent) setVerifyingNow(false);
    }
  }

  useEffect(() => {
    if (!pendingVerification?.orderId || !currentUser) return;
    const timer = window.setInterval(() => {
      void checkPendingVerification(pendingVerification.orderId, true);
    }, 4000);
    return () => window.clearInterval(timer);
  }, [pendingVerification?.orderId, currentUser?.id]);

  function openPlanCheckout(plan: SubscriptionPlanItem) {
    if (!currentUser) {
      onRequireAuth();
      return;
    }
    setPaymentResult(null);
    setSelectedPlan(plan);
    setEnteredAmountInr(String(plan.priceInr));
    setUtrInput('');
    setPayerUpiInput('');
    setScreenshotUrl('');
    setQrViewMode('primary');
    setCopiedUpi(false);
  }

  async function handleCopyUpiId() {
    const upi = manualConfig.upiId || 'sudip0007@ptyes';
    try {
      await navigator.clipboard.writeText(upi);
      setCopiedUpi(true);
      onNotify(`UPI ID copied: ${upi}`);
      setTimeout(() => setCopiedUpi(false), 2500);
    } catch {
      onNotify(`UPI ID: ${upi}`);
    }
  }

  async function handleUploadPaymentScreenshot(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadingScreenshot(true);
    setPaymentResult(null);
    try {
      const uploaded = await uploadFilesToCloud([file], 'payment_proof', 'private');
      if (uploaded.items[0]?.url) {
        setScreenshotUrl(uploaded.items[0].url);
        onNotify('Payment screenshot attached (optional). Now submit with your UTR.');
      }
    } catch (err) {
      setPaymentResult({
        type: 'error',
        message: err instanceof Error ? err.message : 'Unable to upload payment screenshot.',
      });
    } finally {
      setUploadingScreenshot(false);
    }
  }

  async function handleSubmitManualPaytm(e: React.FormEvent) {
    e.preventDefault();
    if (!currentUser || !selectedPlan) return;

    const amtNum = Number(enteredAmountInr);
    if (!Number.isFinite(amtNum) || Math.round(amtNum) !== selectedPlan.priceInr) {
      setPaymentResult({
        type: 'error',
        message: `Please enter the exact plan amount ₹${selectedPlan.priceInr} before submitting.`,
      });
      return;
    }

    if (utrInput.trim().length < 8) {
      setPaymentResult({
        type: 'error',
        message: 'Enter your valid 12-digit Paytm / UPI UTR reference number.',
      });
      return;
    }

    setProcessingCheckout(true);
    setPaymentResult(null);
    try {
      const res = await apiFetch<{
        submitted: boolean;
        verified?: boolean;
        autoApproved?: boolean;
        status: string;
        orderId?: string;
        user?: UserProfile;
        message: string;
      }>('/api/payments/manual-submit', {
        method: 'POST',
        body: JSON.stringify({
          planId: selectedPlan.id,
          amountInr: amtNum,
          utr: utrInput.trim(),
          payerUpiId: payerUpiInput.trim(),
          screenshotUrl,
        }),
      });

      const planLabel = `${selectedPlan.name} (₹${selectedPlan.priceInr})`;
      const submittedPlanName = selectedPlan.name;
      const submittedPrice = selectedPlan.priceInr;
      const submittedUtr = utrInput.trim().toUpperCase();

      setSelectedPlan(null);
      setUtrInput('');
      setScreenshotUrl('');

      if (res.verified || res.autoApproved || res.status === 'verified') {
        if (res.user) {
          onUserUpdated(res.user);
        }
        setPendingVerification(null);
        setPaymentResult({
          type: 'success',
          message:
            res.message ||
            `Payment verified automatically! ${planLabel} is now active with your Blue Badge.`,
        });
        onNotify(`Payment verified! ${submittedPlanName} Premium is active now.`);
      } else {
        if (res.orderId) {
          setPendingVerification({
            orderId: res.orderId,
            planName: submittedPlanName,
            priceInr: submittedPrice,
            utr: submittedUtr,
            startedAt: Date.now(),
          });
        }
        setPaymentResult({
          type: 'success',
          message:
            res.message ||
            `Payment submitted for ${planLabel}. Auto-verification is scanning for real credit confirmation now.`,
        });
        onNotify('Live payment detection started! Plan unlocks automatically once verified.');
      }
      loadData();
    } catch (err) {
      setPaymentResult({
        type: 'error',
        message: err instanceof Error ? err.message : 'Could not submit Paytm payment request.',
      });
    } finally {
      setProcessingCheckout(false);
    }
  }

  async function handleProceedCheckout() {
    if (!currentUser || !selectedPlan) return;
    setProcessingCheckout(true);
    setPaymentResult(null);

    try {
      const order = await apiFetch<{
        orderId: string;
        amount: number;
        currency: string;
        keyId: string;
        planId: string;
        planName: string;
        durationDays: number;
      }>('/api/payments/create-order', {
        method: 'POST',
        body: JSON.stringify({ planId: selectedPlan.id }),
      });

      const loaded = await loadRazorpayScript();
      if (!loaded || !window.Razorpay) {
        throw new Error('Unable to load secure Razorpay checkout window.');
      }

      const planLabel = `${selectedPlan.name} (${selectedPlan.durationDays} Days)`;
      const rzp = new window.Razorpay({
        key: order.keyId,
        amount: order.amount,
        currency: order.currency,
        name: 'VIBE TRIBE Premium',
        description: `${planLabel} — Includes Premium Blue Badge`,
        order_id: order.orderId,
        prefill: {
          name: currentUser.displayName,
          email: currentUser.email || undefined,
        },
        theme: { color: '#7C3AED' },
        handler: async (response: {
          razorpay_order_id: string;
          razorpay_payment_id: string;
          razorpay_signature: string;
        }) => {
          try {
            const verified = await apiFetch<{
              verified: boolean;
              duplicate?: boolean;
              user: UserProfile;
            }>('/api/payments/verify', {
              method: 'POST',
              body: JSON.stringify(response),
            });
            if (verified.verified) {
              onUserUpdated(verified.user);
              setSelectedPlan(null);
              setPaymentResult({
                type: 'success',
                message: `Payment verified! Your ${planLabel} membership and Premium Blue Badge are now active.`,
              });
              onNotify(`VIBE TRIBE Premium (${selectedPlan.name}) activated!`);
              loadData();
            }
          } catch (err) {
            setPaymentResult({
              type: 'error',
              message:
                err instanceof Error
                  ? err.message
                  : 'Payment signature verification failed. Premium was not unlocked.',
            });
          }
        },
        modal: {
          ondismiss: () => {
            setProcessingCheckout(false);
          },
        },
      });
      rzp.open();
    } catch (err) {
      setPaymentResult({
        type: 'error',
        message:
          err instanceof Error
            ? err.message
            : 'Payment gateway could not start checkout right now.',
      });
    } finally {
      setProcessingCheckout(false);
    }
  }

  const isPremiumActive = Boolean(
    subStatus ? subStatus.isPremium : currentUser?.isPremium || currentUser?.role === 'owner'
  );
  const membershipStatus = subStatus?.membershipStatus || (isPremiumActive ? 'active' : 'expired');
  const activeSub = subStatus?.activeSubscription || null;
  const latestSub = subStatus?.latestSubscription || activeSub;
  const remainingDays =
    subStatus?.remainingDays ?? getRemainingDays(currentUser?.premiumExpiresAt);
  const currentPlanId = activeSub?.planId || currentUser?.premiumPlanId || '';
  const currentPlanObj =
    plans.find((p) => p.id === currentPlanId) ||
    plans.find((p) => p.id === 'monthly') ||
    plans[1] ||
    plans[0];

  const upgradeOptions = plans.filter((p) =>
    currentPlanObj ? p.sortOrder > currentPlanObj.sortOrder : true
  );

  return (
    <div className="space-y-7">
      {/* Luxurious VIBE TRIBE Premium Hero + Live Blue Badge Preview */}
      <section className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-[#23144A] via-[#151030] to-[#0E0B1E] border border-violet-400/25 p-6 sm:p-8 shadow-2xl">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-24 -right-24 w-72 h-72 rounded-full bg-pink-500/15 blur-3xl"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-24 -left-24 w-72 h-72 rounded-full bg-sky-500/15 blur-3xl"
        />

        <div className="relative z-10 grid grid-cols-1 lg:grid-cols-[1.35fr_1fr] gap-6 items-center">
          <div className="space-y-4">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/10 border border-white/15 text-xs font-semibold text-amber-200">
              <Crown className="w-3.5 h-3.5 text-amber-300" />
              <span>{t.premiumStore} · Members-Only Experience</span>
            </div>

            <h2 className="font-display text-3xl sm:text-4xl font-bold text-white tracking-tight leading-tight">
              Stand Out Across <span className="bg-gradient-to-r from-sky-300 via-violet-300 to-pink-300 bg-clip-text text-transparent">VIBE TRIBE</span>
            </h2>

            <p className="text-sm text-slate-200/85 max-w-xl leading-relaxed">
              Get the signature VIBE TRIBE Premium Blue Badge next to your name on profiles, posts,
              comments, reels, stories, search, and chats—plus profile visitor insights, custom
              themes, and 200+ creator filters, 22 studio effects &amp; templates, 500+ GIFs, 300+
              memes, 525+ nicknames &amp; 30 group themes starting at ₹19.
            </p>

            <div className="flex flex-wrap items-center gap-3 text-xs text-slate-300">
              <span className="inline-flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-emerald-400" />
                Live Payment Verification &amp; Auto-Approval
              </span>
              <span className="text-slate-500">·</span>
              <span>
                {detectUpiProviderBrand(manualConfig.upiId)} QR ({manualConfig.upiId}) · Instant Plan Activation
              </span>
            </div>
          </div>

          {/* Live Blue Badge Preview Card */}
          <div className="rounded-2xl bg-[#0B0918]/90 border border-sky-400/30 p-5 space-y-4 shadow-xl">
            <div className="flex items-center justify-between text-[11px] font-semibold text-sky-300">
              <span className="flex items-center gap-1.5">
                <VerifiedBlueBadge size="sm" />
                Premium Blue Badge Preview
              </span>
              <span className="px-2 py-0.5 rounded-full bg-gradient-to-r from-violet-500/25 to-pink-500/25 border border-violet-400/30 text-violet-100">
                Premium Member
              </span>
            </div>

            <div className="flex items-center gap-3.5 p-3 rounded-xl bg-white/[0.04] border border-white/10">
              <Avatar
                src={currentUser?.avatarUrl || ''}
                name={currentUser?.displayName || 'Your Name'}
                size="md"
                frame={currentUser?.profileFrame || 'violet-aura'}
                online
              />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <span className="font-display text-base font-bold text-white truncate">
                    {currentUser?.displayName || 'Sudip Creator'}
                  </span>
                  <VerifiedBlueBadge size="md" />
                </div>
                <p className="text-xs text-slate-400 truncate">
                  @{currentUser?.username || 'your.vibe'} · Premium Profile Appearance
                </p>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2 text-[11px] text-center">
              <div className="p-2 rounded-xl bg-white/[0.03] border border-white/5 text-slate-300">
                Feed &amp; Comments
              </div>
              <div className="p-2 rounded-xl bg-white/[0.03] border border-white/5 text-slate-300">
                Reels &amp; Stories
              </div>
              <div className="p-2 rounded-xl bg-white/[0.03] border border-white/5 text-slate-300">
                Chats &amp; Search
              </div>
            </div>

            <p className="text-[11px] text-slate-400 leading-relaxed">
              VIBE TRIBE Premium membership badge · Not official Instagram verification or identity
              verification. Included in all 5 plans.
            </p>
          </div>
        </div>

        {paymentResult && (
          <div
            role="status"
            data-testid="payment-result-banner"
            className={`relative z-10 mt-5 p-4 rounded-2xl border text-xs flex items-start gap-2.5 ${
              paymentResult.type === 'success'
                ? 'bg-emerald-500/15 border-emerald-400/35 text-emerald-100'
                : 'bg-rose-500/15 border-rose-400/35 text-rose-100'
            }`}
          >
            {paymentResult.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-300 shrink-0 mt-0.5" />
            ) : (
              <AlertCircle className="w-4 h-4 text-rose-300 shrink-0 mt-0.5" />
            )}
            <span className="leading-relaxed">{paymentResult.message}</span>
          </div>
        )}

        {pendingVerification && (
          <div
            data-testid="live-payment-verification-card"
            className="relative z-10 mt-4 p-4 rounded-2xl bg-[#0B0918]/95 border border-sky-400/40 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-xl"
          >
            <div className="flex items-start gap-3">
              <RefreshCw className="w-5 h-5 text-sky-300 animate-spin shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p className="text-xs font-bold text-white">
                  Live Payment Detection Active · {pendingVerification.planName} (₹{pendingVerification.priceInr})
                </p>
                <p className="text-[11px] text-slate-300">
                  Checking UTR <span className="font-mono text-sky-300">{pendingVerification.utr}</span> against verified bank/UPI credits. Your plan unlocks automatically the moment payment is confirmed.
                </p>
              </div>
            </div>
            <button
              type="button"
              data-testid="verify-payment-now-btn"
              disabled={verifyingNow}
              onClick={() => void checkPendingVerification(pendingVerification.orderId, false)}
              className="min-h-[38px] px-4 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-bold flex items-center justify-center gap-1.5 shrink-0 disabled:opacity-60"
            >
              <ShieldCheck className="w-4 h-4" />
              {verifyingNow ? 'Verifying...' : 'Verify Now'}
            </button>
          </div>
        )}
      </section>

      {/* User Premium Dashboard (Logged-In Accounts) */}
      {currentUser && (
        <section
          aria-label="User Premium Dashboard"
          className="rounded-3xl bg-[#131026] border border-white/10 p-6 space-y-6"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="font-display text-xl font-bold text-white flex items-center gap-2">
                <Crown className="w-5 h-5 text-amber-300" />
                Your Premium Dashboard
              </h3>
              <p className="text-xs text-slate-400 mt-0.5">
                Live membership validity, Blue Badge status, renewal options, and profile visitor
                insights
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`px-3 py-1 rounded-full text-xs font-semibold border ${
                  isPremiumActive
                    ? 'bg-emerald-500/15 border-emerald-400/35 text-emerald-200'
                    : membershipStatus === 'cancelled' || membershipStatus === 'suspended'
                      ? 'bg-rose-500/15 border-rose-400/35 text-rose-200'
                      : 'bg-slate-500/15 border-white/15 text-slate-300'
                }`}
              >
                {isPremiumActive
                  ? 'Premium Active'
                  : membershipStatus === 'cancelled'
                    ? 'Cancelled'
                    : membershipStatus === 'suspended'
                      ? 'Suspended'
                      : 'Expired / Free Tier'}
              </span>

              {onCreateGroup && (
                <button
                  type="button"
                  onClick={onCreateGroup}
                  className="min-h-[38px] px-3.5 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-xs font-semibold text-white flex items-center gap-1.5"
                >
                  Create Group (30+ Themes)
                </button>
              )}

              {currentPlanObj && (
                <button
                  type="button"
                  onClick={() => openPlanCheckout(currentPlanObj)}
                  className="min-h-[38px] px-4 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-xs font-semibold text-white flex items-center gap-1.5 hover:opacity-95"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  {isPremiumActive ? 'Renew Premium' : 'Activate Premium'}
                </button>
              )}
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
            <div className="p-4 rounded-2xl bg-[#0B0918] border border-white/10">
              <p className="text-[11px] text-slate-400">Current Plan</p>
              <p className="text-sm font-bold text-white mt-1">
                {activeSub?.planName ||
                  (currentUser.role === 'owner'
                    ? 'Owner VIP'
                    : latestSub?.planName || 'No Active Plan')}
              </p>
            </div>

            <div className="p-4 rounded-2xl bg-[#0B0918] border border-white/10">
              <p className="text-[11px] text-slate-400">Blue Badge Status</p>
              <p className="text-sm font-bold mt-1 flex items-center gap-1.5">
                {isPremiumActive ? (
                  <>
                    <VerifiedBlueBadge size="xs" />
                    <span className="text-sky-300">Active</span>
                  </>
                ) : (
                  <span className="text-slate-400">Inactive</span>
                )}
              </p>
            </div>

            <div className="p-4 rounded-2xl bg-[#0B0918] border border-white/10">
              <p className="text-[11px] text-slate-400">Purchase Date</p>
              <p className="text-sm font-semibold text-white mt-1">
                {formatSubscriptionDate(
                  activeSub?.startedAt || latestSub?.startedAt || currentUser.premiumStartedAt
                )}
              </p>
            </div>

            <div className="p-4 rounded-2xl bg-[#0B0918] border border-white/10">
              <p className="text-[11px] text-slate-400">Expiry Date</p>
              <p className="text-sm font-semibold text-white mt-1">
                {currentUser.role === 'owner' && !activeSub
                  ? 'Never'
                  : formatSubscriptionDate(
                      activeSub?.expiresAt || latestSub?.expiresAt || currentUser.premiumExpiresAt
                    )}
              </p>
            </div>

            <div className="p-4 rounded-2xl bg-[#0B0918] border border-white/10 col-span-2 sm:col-span-1">
              <p className="text-[11px] text-slate-400">Remaining Days</p>
              <p className="text-sm font-bold text-amber-300 mt-1 tabular-nums">
                {currentUser.role === 'owner' && !activeSub
                  ? 'Unlimited'
                  : isPremiumActive
                    ? `${remainingDays} ${remainingDays === 1 ? 'Day' : 'Days'} left`
                    : '0 Days'}
              </p>
            </div>
          </div>

          {/* Upgrade Options when active */}
          {isPremiumActive && upgradeOptions.length > 0 && (
            <div className="p-4 rounded-2xl bg-[#0B0918] border border-violet-400/20 flex flex-wrap items-center justify-between gap-3">
              <div className="text-xs text-slate-300">
                <strong className="text-white">Upgrade or Extend Early:</strong> Extra days stack
                automatically onto your current expiry date.
              </div>
              <div className="flex flex-wrap gap-2">
                {upgradeOptions.map((up) => (
                  <button
                    key={up.id}
                    type="button"
                    onClick={() => openPlanCheckout(up)}
                    className="px-3 py-1.5 rounded-xl bg-violet-500/20 hover:bg-violet-500/30 border border-violet-400/30 text-xs font-semibold text-violet-100 flex items-center gap-1"
                  >
                    {up.name} · ₹{up.priceInr}
                    <ArrowUpRight className="w-3.5 h-3.5" />
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Profile Visitor Insights */}
          <div className="p-4 rounded-2xl bg-[#0B0918] border border-white/10 space-y-3">
            <div className="flex items-center justify-between">
              <h4 className="text-xs font-semibold text-white flex items-center gap-1.5">
                <Eye className="w-4 h-4 text-sky-400" />
                Profile Visitor Insights
              </h4>
              {visitorsLocked && (
                <span className="text-[11px] text-amber-300 flex items-center gap-1">
                  <Lock className="w-3 h-3" /> Premium Exclusive
                </span>
              )}
            </div>

            {visitorsLocked ? (
              <p className="text-xs text-slate-400 leading-relaxed">
                Activate any VIBE TRIBE Premium plan to unlock recent profile visitor insights and
                see who checked out your profile.
              </p>
            ) : visitors.length === 0 ? (
              <p className="text-xs text-slate-400">
                No recent profile visits recorded yet. As members view your profile, they appear
                here.
              </p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {visitors.slice(0, 9).map((v) => (
                  <div
                    key={v.visitorId}
                    className="p-2.5 rounded-xl bg-[#131026] border border-white/5 flex items-center gap-2.5"
                  >
                    <Avatar
                      src={v.avatarUrl}
                      name={v.displayName}
                      size="sm"
                      frame={v.profileFrame}
                    />
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-semibold text-white truncate flex items-center gap-1">
                        <span className="truncate">{v.displayName}</span>
                        {v.isPremium && <VerifiedBlueBadge size="xs" />}
                      </p>
                      <p className="text-[11px] text-slate-400 truncate">
                        @{v.username} · {formatRelativeTime(v.visitedAt)}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      )}

      {/* 5 Subscription Plan Cards */}
      <section aria-label="VIBE TRIBE Premium Plans" className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h3 className="font-display text-2xl font-bold text-white">
              Choose Your Premium Plan
            </h3>
            <p className="text-xs text-slate-400 mt-1">
              All 5 affordable plans include the VIBE TRIBE Premium Blue Badge and all 10 member
              benefits.
            </p>
          </div>
          <span className="text-[11px] text-sky-200 bg-sky-500/10 border border-sky-400/25 px-3 py-1.5 rounded-xl">
            Live Payment Verification · Instant Auto-Activation on Real Credit
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
          {plans.map((plan) => {
            const isPopular = plan.highlight === 'POPULAR';
            const isBestDeal = plan.highlight === 'BEST DEAL';
            const isCurrentActivePlan = isPremiumActive && activeSub?.planId === plan.id;

            return (
              <article
                key={plan.id}
                className={`relative rounded-3xl p-5 flex flex-col justify-between space-y-5 transition-transform hover:-translate-y-0.5 ${
                  isBestDeal
                    ? 'bg-gradient-to-b from-[#2A1659] via-[#171133] to-[#110D22] border-2 border-amber-400/60 shadow-xl shadow-amber-500/10'
                    : isPopular
                      ? 'bg-gradient-to-b from-[#251552] via-[#161030] to-[#110D22] border-2 border-pink-400/60 shadow-xl shadow-pink-500/10'
                      : 'bg-[#131026] border border-white/10 hover:border-violet-400/40'
                }`}
              >
                {(isPopular || isBestDeal) && (
                  <span
                    className={`absolute -top-3 left-5 px-3 py-0.5 rounded-full text-[10px] font-bold tracking-wider uppercase shadow-md ${
                      isPopular
                        ? 'bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-white'
                        : 'bg-gradient-to-r from-amber-400 to-orange-500 text-slate-950'
                    }`}
                  >
                    {plan.highlight}
                  </span>
                )}

                <div className="space-y-3 pt-1">
                  <div>
                    <h4 className="font-display text-lg font-bold text-white">{plan.name}</h4>
                    <p className="text-xs font-medium text-violet-300">{plan.subtitle}</p>
                  </div>

                  <div className="flex items-baseline gap-1.5">
                    <span className="font-display text-3xl font-extrabold text-white tabular-nums">
                      ₹{plan.priceInr}
                    </span>
                    <span className="text-xs text-slate-400">/ {plan.durationDays} Days</span>
                  </div>

                  <ul className="space-y-2 text-[11px] text-slate-200 pt-2 border-t border-white/10">
                    <li className="flex items-center gap-1.5 font-medium text-sky-200">
                      <VerifiedBlueBadge size="xs" />
                      Premium Blue Badge
                    </li>
                    <li className="flex items-center gap-1.5">
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                      All 10 Premium Benefits
                    </li>
                    <li className="flex items-center gap-1.5">
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                      {plan.durationDays} Days Instant Validity
                    </li>
                    <li className="flex items-center gap-1.5">
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                      Ad-Free &amp; Visitor Insights
                    </li>
                  </ul>
                </div>

                <button
                  type="button"
                  onClick={() => openPlanCheckout(plan)}
                  className={`w-full min-h-[42px] rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-opacity hover:opacity-95 ${
                    isBestDeal
                      ? 'bg-gradient-to-r from-amber-400 to-orange-500 text-slate-950 font-bold'
                      : isPopular
                        ? 'bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-white'
                        : 'bg-white/10 hover:bg-white/15 text-white border border-white/15'
                  }`}
                >
                  <Crown className="w-3.5 h-3.5" />
                  {isCurrentActivePlan
                    ? 'Renew Plan'
                    : isPremiumActive
                      ? 'Switch / Extend'
                      : 'Get Premium'}
                </button>
              </article>
            );
          })}
        </div>
      </section>

      {/* 10 Premium Membership Benefits Grid */}
      <section className="rounded-3xl bg-[#131026] border border-white/10 p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-display text-lg font-bold text-white">
              Ultimate VIBE TRIBE Premium Suite
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              200+ Filters, 22 Effects &amp; Templates, 500+ GIFs, 300+ Memes, 100+ Emojis, 525+ Nicknames &amp; 30 Group Themes
            </p>
          </div>
          <button
            type="button"
            onClick={() => setNicknameModalOpen(true)}
            className="min-h-[38px] px-4 rounded-xl bg-violet-500/20 hover:bg-violet-500/30 border border-violet-400/35 text-xs font-semibold text-violet-100 flex items-center gap-1.5"
          >
            <Wand2 className="w-3.5 h-3.5 text-pink-300" />
            Open Nickname Creator (525+ Styles)
          </button>
        </div>

        {/* Ultimate Feature Stats Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {ULTIMATE_FEATURE_STATS.map((st) => (
            <div
              key={st.key}
              className="p-3.5 rounded-2xl bg-gradient-to-br from-[#191435] to-[#0E0B1D] border border-violet-400/20"
            >
              <p className="font-display text-xl font-extrabold text-transparent bg-clip-text bg-gradient-to-r from-sky-300 to-pink-300">
                {st.count}
              </p>
              <p className="text-xs font-semibold text-white mt-0.5">{st.label}</p>
              <p className="text-[11px] text-slate-400 mt-0.5">{st.detail}</p>
            </div>
          ))}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          {PREMIUM_BENEFITS.map((b) => (
            <div
              key={b.id}
              className="p-3.5 rounded-2xl bg-[#0B0918] border border-white/5 space-y-1.5"
            >
              <div className="flex items-center gap-1.5 text-xs font-semibold text-white">
                {b.id === 1 ? (
                  <VerifiedBlueBadge size="xs" />
                ) : (
                  <Sparkles className="w-3.5 h-3.5 text-pink-400 shrink-0" />
                )}
                <span>{b.title}</span>
              </div>
              <p className="text-[11px] text-slate-400 leading-relaxed">{b.detail}</p>
            </div>
          ))}
        </div>

        {/* Free vs Premium Comparison Matrix */}
        <div className="pt-2 space-y-2.5">
          <h4 className="font-display text-sm font-bold text-white">Free vs VIBE TRIBE Premium</h4>
          <div className="overflow-x-auto rounded-2xl border border-white/10 bg-[#0B0918]">
            <table className="w-full text-left text-xs">
              <thead className="bg-white/5 text-slate-300 border-b border-white/10">
                <tr>
                  <th className="py-2.5 px-4">Feature</th>
                  <th className="py-2.5 px-4">Free Account</th>
                  <th className="py-2.5 px-4 text-sky-300">VIBE TRIBE Premium</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {FREE_VS_PREMIUM_MATRIX.map((row) => (
                  <tr key={row.feature} className="text-slate-200">
                    <td className="py-2.5 px-4 font-medium text-white">{row.feature}</td>
                    <td className="py-2.5 px-4 text-slate-400">{row.free}</td>
                    <td className="py-2.5 px-4 text-emerald-300 font-medium">{row.premium}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      {/* Interactive Catalog Previews (100+ Filters, Themes, Styles) */}
      <section className="rounded-3xl bg-[#131026] border border-white/10 p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-display text-lg font-bold text-white">
              Included Creator Studio &amp; Profile Collection
            </h3>
            <p className="text-xs text-slate-400">
              {ALL_CATALOG_FILTERS.filter((f) => f.tier === 'premium').length}+ filters, animated
              frames &amp; themes included in every active Premium plan
            </p>
          </div>
          <span className="text-xs text-slate-400">Tap an item to preview</span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {catalog.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setPreviewMode(item.preview_token)}
              className={`p-4 rounded-2xl text-left border transition-colors ${
                previewMode === item.preview_token
                  ? 'bg-violet-500/15 border-violet-400 text-white'
                  : 'bg-[#0B0918] border-white/5 text-slate-300 hover:border-white/20'
              }`}
            >
              <div className="flex items-center justify-between text-xs mb-1">
                <span className="text-violet-300 font-medium">{item.category}</span>
                {isPremiumActive ? (
                  <span className="text-emerald-300">Unlocked</span>
                ) : (
                  <span className="text-slate-400 flex items-center gap-1">
                    <Lock className="w-3 h-3" /> Included in Premium
                  </span>
                )}
              </div>
              <p className="text-sm font-semibold text-white">{item.name}</p>
              <p className="text-xs text-slate-400 mt-1 leading-relaxed">{item.description}</p>
            </button>
          ))}
        </div>

        <div className="p-5 rounded-2xl bg-[#0B0918] border border-white/10 flex flex-col sm:flex-row items-center justify-between gap-4">
          <div>
            <p className="text-xs text-violet-300 font-medium">Live Marketplace Preview</p>
            <p className="font-display text-xl font-bold text-white mt-1 flex items-center gap-2">
              {previewMode === 'neon-name' ? (
                <span className="bg-gradient-to-r from-violet-300 via-pink-300 to-indigo-300 bg-clip-text text-transparent">
                  {currentUser?.displayName || 'Your Name'} · Stylish Font &amp; Glow
                </span>
              ) : (
                <>
                  <span>
                    {currentUser?.displayName || 'Your Name'} · {previewMode.replace(/-/g, ' ')}
                  </span>
                  <VerifiedBlueBadge size="md" />
                </>
              )}
            </p>
          </div>
          {!isPremiumActive && currentPlanObj && (
            <button
              type="button"
              onClick={() => openPlanCheckout(currentPlanObj)}
              className="min-h-[40px] px-4 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-xs font-semibold text-white shrink-0"
            >
              Get Premium · From ₹19
            </button>
          )}
        </div>
      </section>

      {/* Subscription & Payment History */}
      {currentUser && (
        <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="rounded-3xl bg-[#131026] border border-white/10 p-6 space-y-4">
            <h3 className="font-display text-lg font-bold text-white flex items-center gap-2">
              <Calendar className="w-4 h-4 text-violet-400" />
              Subscription History
            </h3>
            {!subStatus?.history || subStatus.history.length === 0 ? (
              <p className="text-xs text-slate-400">
                No subscription periods recorded yet. Choose a plan above to start.
              </p>
            ) : (
              <div className="space-y-2.5 max-h-72 overflow-y-auto pr-1">
                {subStatus.history.map((sub) => (
                  <div
                    key={sub.id}
                    className="p-3.5 rounded-2xl bg-[#0B0918] border border-white/5 flex items-center justify-between gap-3 text-xs"
                  >
                    <div>
                      <p className="font-semibold text-white">
                        {sub.planName} ({sub.durationDays} Days) · ₹{sub.priceInr}
                      </p>
                      <p className="text-[11px] text-slate-400 mt-0.5">
                        {formatSubscriptionDate(sub.startedAt)} →{' '}
                        {formatSubscriptionDate(sub.expiresAt)}
                      </p>
                      {sub.cancelReason && (
                        <p className="text-[11px] text-slate-400 mt-0.5">{sub.cancelReason}</p>
                      )}
                    </div>
                    <span
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold capitalize ${
                        sub.status === 'active'
                          ? 'bg-emerald-500/20 text-emerald-300'
                          : sub.status === 'expired'
                            ? 'bg-white/10 text-slate-300'
                            : 'bg-rose-500/20 text-rose-300'
                      }`}
                    >
                      {sub.status}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="rounded-3xl bg-[#131026] border border-white/10 p-6 space-y-4">
            <h3 className="font-display text-lg font-bold text-white flex items-center gap-2">
              <CreditCard className="w-4 h-4 text-pink-400" />
              Payment Transaction History
            </h3>
            {transactions.length === 0 ? (
              <p className="text-xs text-slate-400">No payment transactions recorded yet.</p>
            ) : (
              <div className="overflow-x-auto max-h-72">
                <table className="w-full text-left text-xs">
                  <thead className="text-slate-400 border-b border-white/10">
                    <tr>
                      <th className="py-2 pr-3">Order / Payment</th>
                      <th className="py-2 pr-3">Plan</th>
                      <th className="py-2 pr-3">Amount</th>
                      <th className="py-2 pr-3">Status</th>
                      <th className="py-2">Date</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/5">
                    {transactions.map((txn) => (
                      <tr key={txn.id} className="text-slate-200">
                        <td className="py-2.5 pr-3 font-mono text-[11px]">
                          <p className="text-white">{txn.utr_reference || txn.payment_id || txn.order_id}</p>
                          {txn.owner_note && (
                            <p className="text-[10px] font-sans text-slate-400 mt-0.5 max-w-[180px] truncate" title={txn.owner_note}>
                              {txn.owner_note}
                            </p>
                          )}
                        </td>
                        <td className="py-2.5 pr-3">{txn.plan_id || txn.purpose}</td>
                        <td className="py-2.5 pr-3 font-mono tabular-nums">
                          ₹{txn.submitted_amount_inr || (txn.amount_paise / 100).toFixed(0)}
                        </td>
                        <td className="py-2.5 pr-3">
                          <span
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold ${
                              txn.status === 'verified'
                                ? 'bg-emerald-500/15 text-emerald-300'
                                : txn.status === 'failed' || txn.status === 'rejected'
                                  ? 'bg-rose-500/15 text-rose-300'
                                  : 'bg-amber-500/15 text-amber-300'
                            }`}
                          >
                            {txn.status === 'pending' || txn.status === 'pending_approval'
                              ? 'Pending Admin Check'
                              : txn.status === 'verified'
                                ? 'Verified'
                                : txn.status}
                          </span>
                        </td>
                        <td className="py-2.5 text-slate-400">
                          {formatRelativeTime(txn.created_at)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </section>
      )}

      {/* Direct UPI App & Verified Checkout Dialog */}
      {selectedPlan && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="VIBE TRIBE Payment Checkout"
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/80 backdrop-blur-sm p-0 sm:p-4 overflow-y-auto"
        >
          <form
            onSubmit={handleSubmitManualPaytm}
            className="w-full max-w-md rounded-t-3xl sm:rounded-3xl bg-[#100D1E] border border-white/10 text-white my-auto shadow-2xl max-h-[94vh] overflow-y-auto"
          >
            {/* Mobile Drag Handle */}
            <div className="sm:hidden flex justify-center pt-2.5 pb-1">
              <div className="w-10 h-1 rounded-full bg-white/20" />
            </div>

            {/* Clean Order Summary Header */}
            <div className="px-5 pt-4 pb-4 border-b border-white/[0.08] flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[11px] font-medium text-emerald-300 flex items-center gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                  Secure UPI Checkout · Instant Activation
                </p>
                <div className="flex items-baseline gap-2.5 mt-1.5">
                  <h3 className="font-display text-2xl font-bold text-white tabular-nums tracking-tight">
                    ₹{selectedPlan.priceInr}
                  </h3>
                  <span className="text-xs text-slate-400 truncate">
                    {selectedPlan.name} · {selectedPlan.durationDays} days
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setSelectedPlan(null);
                  setLaunchedUpiApp(null);
                }}
                aria-label="Close checkout dialog"
                className="min-h-[40px] min-w-[40px] rounded-xl bg-white/[0.06] hover:bg-white/10 flex items-center justify-center text-slate-300 hover:text-white shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-5">
              {gatewayConfigured && (
                <div className="space-y-2.5 pb-4 border-b border-white/[0.08]">
                  <p className="text-xs font-semibold text-white">Instant Auto-Verify (Recommended)</p>
                  <p className="text-[11px] text-slate-400">
                    Pay with GPay, PhonePe, Paytm, UPI, or Card — unlocks automatically in seconds.
                  </p>
                  <button
                    type="button"
                    disabled={processingCheckout}
                    onClick={handleProceedCheckout}
                    className="w-full min-h-[48px] px-4 rounded-xl bg-emerald-400 hover:bg-emerald-300 text-slate-950 text-sm font-bold flex items-center justify-center gap-2 transition-colors active:scale-[0.98] disabled:opacity-60"
                  >
                    <ShieldCheck className="w-4 h-4" />
                    Pay ₹{selectedPlan.priceInr} Now
                  </button>
                </div>
              )}

              {/* Direct UPI App Launcher Section */}
              {(() => {
                const upiId = manualConfig.upiId || 'sudip0007@ptyes';
                const providerBrand = detectUpiProviderBrand(upiId);
                const payableAmount =
                  Number(enteredAmountInr) > 0 ? Number(enteredAmountInr) : selectedPlan.priceInr;
                const isDefaultPaytmQr =
                  !manualConfig.qrImageUrl ||
                  manualConfig.qrImageUrl === OFFICIAL_PAYTM_QR_SQUARE ||
                  manualConfig.qrImageUrl === OFFICIAL_PAYTM_QR_SLIP;
                const upiLinks = buildUpiAppDeepLinks({
                  upiId,
                  payeeName: manualConfig.payeeName || 'Sudip Dutta',
                  amountInr: payableAmount,
                  note: `VIBE TRIBE ${selectedPlan.name}`,
                });

                const appButtons = upiLinks
                  ? [
                      {
                        id: 'gpay',
                        label: 'GPay',
                        href: upiLinks.gpay,
                        monogram: 'G',
                        accent: 'bg-sky-500/15 text-sky-200 border-sky-400/25',
                      },
                      {
                        id: 'phonepe',
                        label: 'PhonePe',
                        href: upiLinks.phonepe,
                        monogram: 'Pe',
                        accent: 'bg-violet-500/15 text-violet-200 border-violet-400/25',
                      },
                      {
                        id: 'paytm',
                        label: 'Paytm',
                        href: upiLinks.paytm,
                        monogram: 'Py',
                        accent: 'bg-cyan-500/15 text-cyan-200 border-cyan-400/25',
                      },
                      {
                        id: 'bhim',
                        label: 'BHIM',
                        href: upiLinks.bhim,
                        monogram: 'B',
                        accent: 'bg-amber-500/15 text-amber-200 border-amber-400/25',
                      },
                    ]
                  : [];

                return (
                  <div className="space-y-3.5">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <p className="text-sm font-semibold text-white">1. Pay directly in your UPI app</p>
                        <p className="text-[11px] text-slate-400 mt-0.5">
                          To <span className="text-slate-200 font-medium">{manualConfig.payeeName}</span> · Amount pre-filled
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setShowQrPanel((s) => !s)}
                        className="text-xs font-medium text-violet-300 hover:text-white whitespace-nowrap shrink-0"
                      >
                        {showQrPanel ? 'Hide QR' : 'Show QR'}
                      </button>
                    </div>

                    {upiLinks && (
                      <>
                        <a
                          href={upiLinks.any}
                          data-testid="direct-upi-intent-btn"
                          onClick={() => setLaunchedUpiApp('your UPI app')}
                          className="w-full min-h-[48px] px-4 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-white text-sm font-semibold flex items-center justify-center gap-2 hover:opacity-95 active:scale-[0.98] transition-all shadow-lg shadow-violet-950/50"
                        >
                          Open UPI App &amp; Pay ₹{payableAmount}
                          <ArrowUpRight className="w-4 h-4" />
                        </a>

                        <div className="grid grid-cols-4 gap-2">
                          {appButtons.map((app) => (
                            <a
                              key={app.id}
                              href={app.href}
                              data-testid={`direct-upi-${app.id}-btn`}
                              onClick={() => setLaunchedUpiApp(app.label)}
                              className="min-h-[60px] px-1.5 py-2 rounded-xl bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.08] flex flex-col items-center justify-center gap-1 transition-colors active:scale-[0.97]"
                            >
                              <span
                                className={`w-7 h-7 rounded-lg border text-[11px] font-bold flex items-center justify-center ${app.accent}`}
                              >
                                {app.monogram}
                              </span>
                              <span className="text-[11px] font-medium text-slate-200 whitespace-nowrap">
                                {app.label}
                              </span>
                            </a>
                          ))}
                        </div>
                      </>
                    )}

                    {launchedUpiApp && (
                      <div
                        role="status"
                        className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-400/25 text-xs text-emerald-100 leading-relaxed"
                      >
                        Opening <strong>{launchedUpiApp}</strong> for <strong>₹{payableAmount}</strong>. Complete the payment, then come back and paste your <strong>12-digit UTR number</strong> below to activate {selectedPlan.name}.
                      </div>
                    )}

                    {/* Compact Copy UPI ID row */}
                    <div className="flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl bg-white/[0.03] border border-white/[0.08]">
                      <div className="min-w-0">
                        <p className="text-[10px] text-slate-400">{providerBrand} UPI ID</p>
                        <p className="font-mono text-xs font-semibold text-white truncate">{upiId}</p>
                      </div>
                      <button
                        type="button"
                        onClick={handleCopyUpiId}
                        className="min-h-[36px] px-3 rounded-lg bg-white/[0.08] hover:bg-white/[0.14] text-[11px] font-semibold text-white flex items-center gap-1.5 shrink-0 whitespace-nowrap"
                      >
                        {copiedUpi ? <Check className="w-3.5 h-3.5 text-emerald-300" /> : <Copy className="w-3.5 h-3.5" />}
                        {copiedUpi ? 'Copied' : 'Copy ID'}
                      </button>
                    </div>

                    {showQrPanel && (
                      <div className="pt-1 space-y-2.5">
                        {isDefaultPaytmQr && (manualConfig.qrAlternateUrl || OFFICIAL_PAYTM_QR_SLIP) && (
                          <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-white/[0.04]">
                            <button
                              type="button"
                              onClick={() => setQrViewMode('primary')}
                              className={`h-8 rounded-lg text-[11px] font-semibold transition-colors ${
                                qrViewMode === 'primary'
                                  ? 'bg-white text-slate-950'
                                  : 'text-slate-300 hover:text-white'
                              }`}
                            >
                              Square QR
                            </button>
                            <button
                              type="button"
                              onClick={() => setQrViewMode('alternate')}
                              className={`h-8 rounded-lg text-[11px] font-semibold transition-colors ${
                                qrViewMode === 'alternate'
                                  ? 'bg-white text-slate-950'
                                  : 'text-slate-300 hover:text-white'
                              }`}
                            >
                              Full Paytm Card
                            </button>
                          </div>
                        )}

                        <div className="relative mx-auto w-full max-w-[220px] rounded-2xl overflow-hidden bg-white p-2 shadow-lg">
                          <img
                            src={
                              isDefaultPaytmQr && qrViewMode === 'alternate'
                                ? manualConfig.qrAlternateUrl || OFFICIAL_PAYTM_QR_SLIP
                                : manualConfig.qrImageUrl || OFFICIAL_PAYTM_QR_SQUARE
                            }
                            alt={`Official VIBE TRIBE ${providerBrand} QR Code - ${manualConfig.payeeName}`}
                            className="w-full max-h-56 object-contain mx-auto rounded-lg"
                          />
                        </div>

                        <div className="flex items-center justify-center">
                          <button
                            type="button"
                            onClick={() => setZoomedQrOpen(true)}
                            className="text-[11px] font-medium text-slate-300 hover:text-white flex items-center gap-1"
                          >
                            <Maximize2 className="w-3 h-3" /> Enlarge QR to scan
                          </button>
                        </div>
                      </div>
                    )}

                    {/* Supported methods as quiet text metadata */}
                    <p className="text-[11px] text-slate-500 text-center">
                      {supportedMethods.join(' · ')}
                    </p>
                  </div>
                );
              })()}

              {/* Hidden/Editable Exact Amount confirmation */}
              <div className="pt-4 border-t border-white/[0.08] space-y-3">
                <p className="text-sm font-semibold text-white">2. Confirm your payment details</p>

                <div className="flex items-center justify-between gap-2 text-xs">
                  <label htmlFor="paytm-amount-inr" className="text-slate-300">
                    Paid Amount (₹)
                  </label>
                  <div className="flex items-center gap-1.5 w-32">
                    <span className="text-slate-400 font-semibold">₹</span>
                    <input
                      id="paytm-amount-inr"
                      type="number"
                      min={1}
                      required
                      value={enteredAmountInr}
                      onChange={(e) => setEnteredAmountInr(e.target.value)}
                      placeholder={String(selectedPlan.priceInr)}
                      className="w-full h-10 px-3 rounded-xl bg-white/[0.04] border border-white/10 text-sm font-bold text-white tabular-nums text-right focus:outline-none focus:border-violet-400/60"
                    />
                  </div>
                </div>
                {Number(enteredAmountInr) !== selectedPlan.priceInr && enteredAmountInr !== '' && (
                  <p className="text-[11px] text-amber-300">
                    Amount must match the selected {selectedPlan.name} plan price (₹{selectedPlan.priceInr}).
                  </p>
                )}

              <div>
                <label htmlFor="paytm-utr-input" className="block text-[11px] text-slate-300 mb-1">
                  UTR / UPI Reference Number <span className="text-rose-400">*</span>
                </label>
                <input
                  id="paytm-utr-input"
                  type="text"
                  required
                  minLength={8}
                  maxLength={36}
                  value={utrInput}
                  onChange={(e) => setUtrInput(e.target.value)}
                  placeholder="e.g. 432198765432 (12-digit UTR)"
                  className="w-full h-11 px-3.5 rounded-xl bg-[#141028] border border-white/15 text-sm font-mono text-white placeholder:text-slate-500"
                />
              </div>

              <div>
                <label htmlFor="paytm-payer-upi" className="block text-[11px] text-slate-300 mb-1">
                  Your UPI ID (Optional)
                </label>
                <input
                  id="paytm-payer-upi"
                  type="text"
                  value={payerUpiInput}
                  onChange={(e) => setPayerUpiInput(e.target.value)}
                  placeholder="yourname@paytm"
                  className="w-full h-10 px-3.5 rounded-xl bg-[#141028] border border-white/10 text-xs text-white placeholder:text-slate-500"
                />
              </div>

              <div className="space-y-2">
                <span className="block text-[11px] text-slate-300">
                  Payment Screenshot (Optional)
                </span>
                {screenshotUrl ? (
                  <div className="flex items-center justify-between gap-3 p-2.5 rounded-xl bg-[#141028] border border-emerald-400/30">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <img
                        src={screenshotUrl}
                        alt="Uploaded payment screenshot"
                        className="w-12 h-12 rounded-lg object-cover border border-white/10 shrink-0"
                      />
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-emerald-300 flex items-center gap-1">
                          <ImageIcon className="w-3.5 h-3.5" /> Screenshot Attached
                        </p>
                        <p className="text-[10px] text-slate-400 truncate">Ready for Admin review</p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setScreenshotUrl('')}
                      className="px-2.5 py-1 rounded-lg bg-rose-500/20 text-[11px] text-rose-200 hover:bg-rose-500/30 shrink-0"
                    >
                      Remove
                    </button>
                  </div>
                ) : (
                  <label className="w-full min-h-[40px] px-3 rounded-xl bg-white/5 hover:bg-white/10 border border-dashed border-white/20 text-xs font-medium text-slate-200 flex items-center justify-center gap-2 cursor-pointer">
                    <Upload className="w-3.5 h-3.5 text-sky-300" />
                    {uploadingScreenshot ? 'Uploading Screenshot...' : 'Attach Payment Screenshot (Optional)'}
                    <input
                      type="file"
                      accept="image/*"
                      disabled={uploadingScreenshot}
                      onChange={handleUploadPaymentScreenshot}
                      className="sr-only"
                    />
                  </label>
                )}
              </div>

              <p className="text-[11px] text-slate-400 leading-relaxed">
                Real payments are verified automatically against incoming bank/UPI credits or payment gateway settlement and activate your exact purchased plan immediately.
              </p>
            </div>

            {paymentResult?.type === 'error' && (
              <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-400/30 text-xs text-rose-100 flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{paymentResult.message}</span>
              </div>
            )}

            <div className="flex gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => {
                  setSelectedPlan(null);
                  setLaunchedUpiApp(null);
                }}
                className="min-h-[48px] px-4 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] text-xs font-semibold text-slate-200 transition-colors"
              >
                Cancel
              </button>
              <button
                type="submit"
                data-testid="submit-payment-proof-btn"
                disabled={processingCheckout || uploadingScreenshot}
                className="flex-1 min-h-[48px] px-4 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-sm font-semibold text-white flex items-center justify-center gap-2 shadow-lg shadow-violet-950/50 hover:opacity-95 active:scale-[0.98] transition-all disabled:opacity-60"
              >
                {processingCheckout ? (
                  <>
                    <Clock className="w-4 h-4 animate-spin" /> Verifying...
                  </>
                ) : (
                  <>
                    <ShieldCheck className="w-4 h-4" /> Verify ₹{selectedPlan.priceInr} &amp; Activate
                  </>
                )}
              </button>
            </div>
            </div>
          </form>
        </div>
      )}

      {/* Full-size Paytm QR Modal */}
      {zoomedQrOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Full Paytm QR Code"
          className="fixed inset-0 z-[60] flex items-center justify-center bg-black/90 p-4"
          onClick={() => setZoomedQrOpen(false)}
        >
          <div
            className="relative max-w-sm w-full rounded-3xl bg-[#141028] border border-white/15 p-3 space-y-2"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-1">
              <span className="text-xs font-semibold text-white">
                {manualConfig.payeeName} · {manualConfig.upiId}
              </span>
              <button
                type="button"
                onClick={() => setZoomedQrOpen(false)}
                aria-label="Close full QR"
                className="p-1.5 rounded-lg bg-white/10 text-slate-200 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <img
              src={
                qrViewMode === 'alternate'
                  ? manualConfig.qrAlternateUrl || OFFICIAL_PAYTM_QR_SLIP
                  : manualConfig.qrImageUrl || OFFICIAL_PAYTM_QR_SQUARE
              }
              alt="Full Paytm QR Screenshot"
              className="w-full max-h-[80vh] object-contain rounded-2xl bg-white p-2"
            />
          </div>
        </div>
      )}

      <NicknameCreatorModal
        open={nicknameModalOpen}
        currentUser={currentUser}
        onClose={() => setNicknameModalOpen(false)}
        onUserUpdated={onUserUpdated}
        onNotify={onNotify}
      />
    </div>
  );
}
