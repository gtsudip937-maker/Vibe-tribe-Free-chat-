import { useEffect, useState } from 'react';
import {
  Shield,
  Users,
  Flag,
  IndianRupee,
  Activity,
  Trash2,
  Plus,
  ArrowLeft,
  QrCode,
  Upload,
  CheckCircle2,
  XCircle,
  Headphones,
  Mail,
  Eye,
  EyeOff,
  Crown,
  Search,
  Server,
  Smartphone,
  Copy,
  Check,
  AlertTriangle,
  Film,
  Phone,
  Download,
  Megaphone,
  ShieldCheck,
  ExternalLink,
  RefreshCw,
  Database,
} from 'lucide-react';
import { apiFetch, formatRelativeTime, getAuthToken, uploadFilesToCloud } from '../utils/api';
import type {
  ManualPaymentConfig,
  SubscriptionPlanItem,
  SupportSettings,
  UserMemeItem,
  UserProfile,
} from '../types/vibe';
import { VerifiedBlueBadge } from './VerifiedBlueBadge';
import { formatSubscriptionDate, getRemainingDays } from '../lib/subscriptions';
import { GITHUB_DEFAULT_APK_RELEASE_URL } from '../lib/apkDistribution';
import {
  filterOwnerUsers,
  getOwnerUserStatusMeta,
  type OwnerUserStatusFilter,
} from '../lib/ownerUsers';
import {
  PROMO_CTA_PRESETS,
  sanitizePromoLabel,
  validatePromotionLink,
} from '../lib/promoReels';
import {
  REPEAT_OFFENDER_THRESHOLD,
  getReportReasonLabel,
  getReportSeverity,
} from '../lib/reporting';
import { OwnerSmsSettingsCard } from './OwnerSmsSettingsCard';

type OwnerSectionId =
  | 'users'
  | 'premium'
  | 'reports'
  | 'payments'
  | 'email'
  | 'support'
  | 'deploy'
  | 'content'
  | 'logs';

interface OwnerDashboardProps {
  currentUser: UserProfile | null;
  initialSection?: OwnerSectionId;
  onBack: () => void;
  onNotify: (msg: string) => void;
  onEmailConfigChange?: (configured: boolean) => void;
  onApkConfigChange?: (ready: boolean) => void;
  onOpenPromoVideo?: () => void;
}

interface OwnerSubscriptionRow {
  id: string;
  user_id: string;
  username: string;
  display_name: string;
  email: string;
  is_premium: number;
  plan_id: string;
  plan_name: string;
  price_inr: number;
  duration_days: number;
  status: 'active' | 'expired' | 'cancelled' | 'suspended';
  started_at: number;
  expires_at: number;
  renewed_count: number;
  order_id: string;
  payment_id: string;
  cancel_reason?: string;
  created_at: number;
}

interface OwnerOverviewData {
  analytics: {
    totalRegistrations: number;
    onlineUsers: number;
    premiumMembers: number;
    chatUnlockedUsers: number;
    totalPosts: number;
    totalStories: number;
    openReports: number;
    verifiedRevenueInr: number;
    premiumRevenueInr?: number;
  };
  users: Array<UserProfile & { online: boolean }>;
  subscriptionPlans?: SubscriptionPlanItem[];
  subscriptions?: OwnerSubscriptionRow[];
  reports: Array<{
    id: string;
    reporter_id?: string;
    reporter_username?: string;
    reporter_name: string;
    reporter_avatar_url?: string;
    target_user_id?: string;
    target_name: string;
    target_username: string;
    target_avatar_url?: string;
    target_status?: string;
    target_suspended_until?: number | null;
    target_role?: string;
    target_total_reports?: number;
    target_open_reports?: number;
    reason: string;
    details: string;
    status: string;
    resolution_action?: string;
    admin_note?: string;
    reviewed_at?: number | null;
    created_at: number;
  }>;
  transactions: Array<{
    id: string;
    order_id: string;
    payment_id?: string;
    username: string;
    display_name: string;
    email?: string;
    purpose: string;
    plan_id?: string;
    amount_paise: number;
    submitted_amount_inr?: number;
    status: string;
    gateway?: string;
    utr_reference?: string;
    payer_upi_id?: string;
    screenshot_url?: string;
    owner_note?: string;
    payment_method?: string;
    created_at: number;
  }>;
  paymentSettings: ManualPaymentConfig;
  autoVerifyStatus?: {
    autoVerifyEnabled: boolean;
    gatewayConfigured: boolean;
    razorpayKeyId: string;
    hasRazorpaySecret: boolean;
    hasRazorpayWebhookSecret: boolean;
    webhookPath: string;
    razorpayWebhookPath: string;
    maskedBankWebhookSecret: string;
    gmailPaymentVerifyEnabled?: boolean;
    trustedPaymentSenders?: string;
    gmailScanner?: {
      configured: boolean;
      enabled: boolean;
      gmailUser: string;
      trustedSenders: string;
      lastScanAt: number;
      lastScanStatus: 'idle' | 'ok' | 'not_configured' | 'disabled' | 'error';
      lastScanMessage: string;
      lastScannedCount: number;
      lastMatchedCount: number;
      scanning: boolean;
    };
    recentBankCredits: Array<{
      id: string;
      utr_reference: string;
      amount_inr: number;
      payer_upi_id: string;
      source: string;
      matched_order_id: string;
      matched_user_id: string;
      received_at: number;
      redeemed_at: number | null;
    }>;
  };
  supportSettings?: SupportSettings;
  emailSettings?: {
    configured: boolean;
    externalOtpReady?: boolean;
    sandboxOnly?: boolean;
    provider: string | null;
    source: string | null;
    savedInOwnerPanel?: boolean;
    savedBrevoInOwnerPanel?: boolean;
    savedWebhookInOwnerPanel?: boolean;
    savedAppPasswordInOwnerPanel?: boolean;
    savedSmtpInOwnerPanel?: boolean;
    hasBrevoApiKey?: boolean;
    brevoSenderEmail?: string;
    webhookUrl?: string;
    hasWebhookSecret?: boolean;
    resendFrom?: string;
    smtpHost?: string;
    smtpPort?: number;
    smtpUser?: string;
    hasSmtpPass?: boolean;
    gmailUser: string;
    hasGmailAppPassword: boolean;
    maskedAppPassword?: string;
    savedAt?: number | null;
    hasResendApiKey: boolean;
  };
  posts: Array<{
    id: string;
    username?: string;
    display_name: string;
    caption: string;
    media_type?: string;
    is_reel?: number;
    is_promotion?: number;
    promo_url?: string;
    promo_label?: string;
    likes_count: number;
    created_at: number;
  }>;
  userMemes?: UserMemeItem[];
  logs: Array<{
    id: string;
    action: string;
    target_type: string;
    target_id: string;
    details: string;
    created_at: number;
  }>;
  serverConfig?: {
    customDomain: string;
    publicUrl: string;
    androidPackageName: string;
    androidSha256: string;
    apkDownloadUrl?: string;
    nodeEnv: string;
    distBuilt: boolean;
    dataDir: string;
    updatedAt: number;
    persistence?: {
      mode: 'postgresql-cloud' | 'local-sqlite';
      connected: boolean;
      host: string | null;
      lastRestoredAt: number | null;
      lastSyncedAt: number | null;
      lastError: string | null;
    };
  };
}

export function OwnerDashboard({
  currentUser,
  initialSection,
  onBack,
  onNotify,
  onEmailConfigChange,
  onApkConfigChange,
  onOpenPromoVideo,
}: OwnerDashboardProps) {
  const [data, setData] = useState<OwnerOverviewData | null>(null);
  const [section, setSection] = useState<OwnerSectionId>(initialSection || 'users');
  const [autoPickedSection, setAutoPickedSection] = useState(Boolean(initialSection));
  const [reportFilter, setReportFilter] = useState<'all' | 'open' | 'high' | 'resolved'>('all');
  const [reportActionBusyId, setReportActionBusyId] = useState<string | null>(null);
  const [commName, setCommName] = useState('');
  const [commCat, setCommCat] = useState('Photography');
  const [premName, setPremName] = useState('');
  const [premCat, setPremCat] = useState('Filters');
  const [error, setError] = useState<string | null>(null);

  // Users Search & Moderation State
  const [userSearchInput, setUserSearchInput] = useState('');
  const [userStatusFilter, setUserStatusFilter] = useState<OwnerUserStatusFilter>('all');
  const [copiedUserId, setCopiedUserId] = useState<string | null>(null);

  // Premium Admin Management State
  const [premSearch, setPremSearch] = useState('');
  const [premFilter, setPremFilter] = useState<'all' | 'active' | 'expired' | 'cancelled' | 'suspended'>('all');
  const [planDrafts, setPlanDrafts] = useState<Record<string, { priceInr: string; durationDays: string }>>({});
  const [savingPlanId, setSavingPlanId] = useState<string | null>(null);
  const [adjPlanByUser, setAdjPlanByUser] = useState<Record<string, string>>({});
  const [adjDaysByUser, setAdjDaysByUser] = useState<Record<string, string>>({});
  const [adjReasonByUser, setAdjReasonByUser] = useState<Record<string, string>>({});
  const [managingUserId, setManagingUserId] = useState<string | null>(null);

  // Owner QR & UPI configuration state
  const [upiId, setUpiId] = useState('');
  const [payeeName, setPayeeName] = useState('Sudip Dutta');
  const [qrImageUrl, setQrImageUrl] = useState('');
  const [qrInstructions, setQrInstructions] = useState('');
  const [savingQr, setSavingQr] = useState(false);

  // Automatic Payment Verification & Bank SMS Credit Matcher State
  const [autoVerifyEnabled, setAutoVerifyEnabled] = useState(true);
  const [razorpayKeyIdInput, setRazorpayKeyIdInput] = useState('');
  const [razorpayKeySecretInput, setRazorpayKeySecretInput] = useState('');
  const [razorpayWebhookSecretInput, setRazorpayWebhookSecretInput] = useState('');
  const [savingAutoVerify, setSavingAutoVerify] = useState(false);
  const [revealedBankSecret, setRevealedBankSecret] = useState<string | null>(null);
  const [bankSmsInput, setBankSmsInput] = useState('');
  const [bankUtrInput, setBankUtrInput] = useState('');
  const [bankAmountInput, setBankAmountInput] = useState('');
  const [submittingBankCredit, setSubmittingBankCredit] = useState(false);
  const [gmailPaymentVerifyEnabled, setGmailPaymentVerifyEnabled] = useState(true);
  const [trustedPaymentSenders, setTrustedPaymentSenders] = useState('');
  const [scanningGmailPayments, setScanningGmailPayments] = useState(false);
  const [showAppsScriptHelper, setShowAppsScriptHelper] = useState(false);

  // Manual Paytm QR verification queue state
  const [bankVerifiedByTx, setBankVerifiedByTx] = useState<Record<string, boolean>>({});
  const [decisionNoteByTx, setDecisionNoteByTx] = useState<Record<string, string>>({});
  const [decisionErrorByTx, setDecisionErrorByTx] = useState<Record<string, string>>({});
  const [processingTxnId, setProcessingTxnId] = useState<string | null>(null);
  const [previewScreenshotUrl, setPreviewScreenshotUrl] = useState<string | null>(null);

  // Owner Standalone Email & Cloud-Safe HTTPS Email Delivery state
  const [brevoApiKey, setBrevoApiKey] = useState('');
  const [brevoSenderEmail, setBrevoSenderEmail] = useState('gtsudip937@gmail.com');
  const [webhookUrl, setWebhookUrl] = useState('');
  const [webhookSecret, setWebhookSecret] = useState('');
  const [showWebhookSnippet, setShowWebhookSnippet] = useState(false);
  const [copiedWebhookSnippet, setCopiedWebhookSnippet] = useState(false);
  const [smtpHost, setSmtpHost] = useState('');
  const [smtpPort, setSmtpPort] = useState('465');
  const [smtpUser, setSmtpUser] = useState('');
  const [smtpPass, setSmtpPass] = useState('');
  const [showSmtpPass, setShowSmtpPass] = useState(false);
  const [gmailUser, setGmailUser] = useState('gtsudip937@gmail.com');
  const [gmailAppPassword, setGmailAppPassword] = useState('');
  const [showGmailAppPass, setShowGmailAppPass] = useState(false);
  const [showLegacyAppPass, setShowLegacyAppPass] = useState(false);
  const [showOtherEmailMethods, setShowOtherEmailMethods] = useState(false);
  const [resendApiKey, setResendApiKey] = useState('');
  const [resendFrom, setResendFrom] = useState('');
  const [testOtpEmail, setTestOtpEmail] = useState('gtsudip937@gmail.com');
  const [savingEmailCfg, setSavingEmailCfg] = useState(false);
  const [clearingEmailCfg, setClearingEmailCfg] = useState(false);
  const [testingEmailOtp, setTestingEmailOtp] = useState(false);
  const [emailSaveFeedback, setEmailSaveFeedback] = useState<{ type: 'error' | 'success'; text: string } | null>(null);
  const [emailTestFeedback, setEmailTestFeedback] = useState<{ type: 'error' | 'success'; text: string } | null>(null);

  // Owner Support links state
  const [whatsappUrl, setWhatsappUrl] = useState('');
  const [instagramUrl, setInstagramUrl] = useState('');
  const [telegramUrl, setTelegramUrl] = useState('');
  const [supportEmail, setSupportEmail] = useState('gtsudip937@gmail.com');
  const [supportNote, setSupportNote] = useState('');
  const [savingSupport, setSavingSupport] = useState(false);

  // Standalone Server & Android APK config state
  const [customDomainInput, setCustomDomainInput] = useState('');
  const [publicUrlInput, setPublicUrlInput] = useState('');
  const [androidPackageInput, setAndroidPackageInput] = useState('com.VibeTribeOfficial.app');
  const [androidSha256Input, setAndroidSha256Input] = useState('');
  const [apkDownloadUrlInput, setApkDownloadUrlInput] = useState('');
  const [savingServerCfg, setSavingServerCfg] = useState(false);
  const [exportingBackup, setExportingBackup] = useState(false);
  const [importingBackup, setImportingBackup] = useState(false);
  const [migratePgUrl, setMigratePgUrl] = useState('');
  const [migratingPg, setMigratingPg] = useState(false);
  const [syncingCloudDb, setSyncingCloudDb] = useState(false);
  const [migrationBanner, setMigrationBanner] = useState<{ type: 'ok' | 'error'; text: string } | null>(null);

  // Admin Promotion Reels Manager state (Admin always active)
  const [editingPromoPostId, setEditingPromoPostId] = useState<string | null>(null);
  const [ownerPromoUrl, setOwnerPromoUrl] = useState('');
  const [ownerPromoLabel, setOwnerPromoLabel] = useState('Shop Product');
  const [savingOwnerPromo, setSavingOwnerPromo] = useState(false);

  async function loadOverview() {
    try {
      const res = await apiFetch<OwnerOverviewData>('/api/owner/overview');
      setData(res);
      if (res.paymentSettings) {
        setUpiId(res.paymentSettings.upiId || '');
        setPayeeName(res.paymentSettings.payeeName || 'Sudip Dutta');
        setQrImageUrl(res.paymentSettings.qrImageUrl || '');
        setQrInstructions(res.paymentSettings.instructions || '');
      }
      if (res.supportSettings) {
        setWhatsappUrl(res.supportSettings.whatsappUrl || '');
        setInstagramUrl(res.supportSettings.instagramUrl || '');
        setTelegramUrl(res.supportSettings.telegramUrl || '');
        setSupportEmail(res.supportSettings.supportEmail || 'gtsudip937@gmail.com');
        setSupportNote(res.supportSettings.supportNote || '');
      }
      if (res.subscriptionPlans) {
        const nextDrafts: Record<string, { priceInr: string; durationDays: string }> = {};
        for (const pl of res.subscriptionPlans) {
          nextDrafts[pl.id] = {
            priceInr: String(pl.priceInr),
            durationDays: String(pl.durationDays),
          };
        }
        setPlanDrafts(nextDrafts);
      }
      if (res.emailSettings) {
        setBrevoSenderEmail(res.emailSettings.brevoSenderEmail || res.emailSettings.gmailUser || 'gtsudip937@gmail.com');
        setWebhookUrl(res.emailSettings.webhookUrl || '');
        setResendFrom(res.emailSettings.resendFrom || '');
        setSmtpHost(res.emailSettings.smtpHost || '');
        setSmtpPort(String(res.emailSettings.smtpPort || 465));
        setSmtpUser(res.emailSettings.smtpUser || '');
        setGmailUser(res.emailSettings.gmailUser || 'gtsudip937@gmail.com');
        onEmailConfigChange?.(res.emailSettings.externalOtpReady ?? res.emailSettings.configured);
      }
      if (res.autoVerifyStatus) {
        setAutoVerifyEnabled(res.autoVerifyStatus.autoVerifyEnabled);
        setRazorpayKeyIdInput(res.autoVerifyStatus.razorpayKeyId || '');
        setGmailPaymentVerifyEnabled(res.autoVerifyStatus.gmailPaymentVerifyEnabled ?? true);
        setTrustedPaymentSenders(res.autoVerifyStatus.trustedPaymentSenders || '');
      }
      if (res.serverConfig) {
        setCustomDomainInput(res.serverConfig.customDomain || '');
        setPublicUrlInput(res.serverConfig.publicUrl || '');
        setAndroidPackageInput(res.serverConfig.androidPackageName || 'com.VibeTribeOfficial.app');
        setAndroidSha256Input(res.serverConfig.androidSha256 || '');
        setApkDownloadUrlInput(res.serverConfig.apkDownloadUrl || '');
        onApkConfigChange?.(Boolean(res.serverConfig.apkDownloadUrl));
      }
      const pendingManualCount = (res.transactions || []).filter(
        (tx) =>
          (tx.status === 'pending' || tx.status === 'pending_approval') &&
          (tx.gateway === 'manual_paytm_qr' ||
            tx.gateway === 'manual_upi' ||
            tx.gateway === 'paytm_qr' ||
            Boolean(tx.utr_reference))
      ).length;
      if (!autoPickedSection && pendingManualCount > 0) {
        setSection('payments');
        setAutoPickedSection(true);
      }
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load Owner console');
    }
  }

  useEffect(() => {
    if (currentUser?.role === 'owner') {
      loadOverview();
      const onSync = () => loadOverview();
      window.addEventListener('vibe:payment-sync', onSync);
      return () => window.removeEventListener('vibe:payment-sync', onSync);
    }
  }, [currentUser?.role]);

  if (!currentUser || currentUser.role !== 'owner') {
    return (
      <div className="rounded-3xl bg-[#131026] border border-white/10 p-8 text-center space-y-3">
        <Shield className="w-8 h-8 text-rose-400 mx-auto" />
        <h2 className="font-display text-xl font-bold text-white">Authorized Owner Access Only</h2>
        <p className="text-xs text-slate-400">
          Server-side role-based permissions block unauthorized access to the Owner Dashboard.
        </p>
        <button
          type="button"
          onClick={onBack}
          className="min-h-[40px] px-4 rounded-xl bg-white/10 text-xs font-medium text-white"
        >
          Back to App
        </button>
      </div>
    );
  }

  async function handleUserAction(
    userId: string,
    action: 'suspend' | 'temp_block' | 'ban' | 'unblock' | 'delete'
  ) {
    try {
      await apiFetch(`/api/owner/users/${userId}/action`, {
        method: 'POST',
        body: JSON.stringify({ action, hours: 24 }),
      });
      onNotify(`Action "${action}" executed and logged.`);
      loadOverview();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Action failed');
    }
  }

  async function handleResolveReport(
    reportId: string,
    opts?: {
      status?: 'reviewed' | 'resolved' | 'dismissed';
      action?: 'none' | 'warn' | 'temp_block' | 'suspend' | 'ban' | 'unblock';
      hours?: number;
      label?: string;
    }
  ) {
    if (reportActionBusyId) return;
    setReportActionBusyId(reportId);
    try {
      await apiFetch(`/api/owner/reports/${reportId}/resolve`, {
        method: 'POST',
        body: JSON.stringify({
          status: opts?.status || 'resolved',
          action: opts?.action || 'none',
          hours: opts?.hours,
        }),
      });
      onNotify(opts?.label || 'Report updated.');
      loadOverview();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to update report');
    } finally {
      setReportActionBusyId(null);
    }
  }

  async function handleQrImageUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const up = await uploadFilesToCloud([file], 'owner_qr', 'public');
      setQrImageUrl(up.items[0].url);
      onNotify('QR code image uploaded! Click "Save My Payment QR" to publish it.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'QR upload failed');
    }
  }

  async function handleSavePaymentSettings(e: React.FormEvent) {
    e.preventDefault();
    setSavingQr(true);
    try {
      await apiFetch('/api/owner/payment-settings', {
        method: 'PUT',
        body: JSON.stringify({
          upiId,
          payeeName,
          qrImageUrl,
          instructions: qrInstructions,
        }),
      });
      onNotify('Your Payment QR & UPI settings are live in the Store!');
      loadOverview();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to save payment settings');
    } finally {
      setSavingQr(false);
    }
  }

  async function handleSaveAutoVerifyConfig(e: React.FormEvent) {
    e.preventDefault();
    setSavingAutoVerify(true);
    try {
      await apiFetch('/api/owner/payment-settings', {
        method: 'PUT',
        body: JSON.stringify({
          autoVerifyEnabled,
          gmailPaymentVerifyEnabled,
          trustedPaymentSenders,
          razorpayKeyId: razorpayKeyIdInput,
          razorpayKeySecret: razorpayKeySecretInput || undefined,
          razorpayWebhookSecret: razorpayWebhookSecretInput || undefined,
        }),
      });
      setRazorpayKeySecretInput('');
      setRazorpayWebhookSecretInput('');
      onNotify('Automatic payment verification settings saved!');
      loadOverview();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to save auto-verify settings');
    } finally {
      setSavingAutoVerify(false);
    }
  }

  async function handleScanPaymentEmailsNow() {
    setScanningGmailPayments(true);
    try {
      const res = await apiFetch<{
        scanResult: {
          ok: boolean;
          reason?: string;
          scannedCount: number;
          acceptedCreditsCount: number;
          matchedOrdersCount: number;
        };
      }>('/api/owner/scan-payment-emails', { method: 'POST' });

      if (res.scanResult.ok) {
        onNotify(
          res.scanResult.matchedOrdersCount > 0
            ? `Matched & auto-activated ${res.scanResult.matchedOrdersCount} payment(s) from Gmail!`
            : `Scanned ${res.scanResult.scannedCount} inbox email(s). No new pending matches right now.`
        );
      } else {
        onNotify(res.scanResult.reason || 'Could not scan Gmail inbox yet.');
      }
      loadOverview();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to scan Gmail inbox');
    } finally {
      setScanningGmailPayments(false);
    }
  }

  async function handleRevealWebhookSecret(regenerate = false) {
    try {
      const res = await apiFetch<{ secret: string }>('/api/owner/auto-verify-secret/reveal', {
        method: 'POST',
        body: JSON.stringify({ regenerate }),
      });
      setRevealedBankSecret(res.secret);
      onNotify(regenerate ? 'Generated new Webhook Bearer token!' : 'Webhook Bearer token revealed.');
      loadOverview();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to load webhook secret');
    }
  }

  async function handleRecordBankCredit(e: React.FormEvent) {
    e.preventDefault();
    setSubmittingBankCredit(true);
    try {
      const res = await apiFetch<{
        ok: boolean;
        utr?: string;
        amountInr?: number;
        autoApproved?: boolean;
        matchedOrderId?: string;
      }>('/api/owner/bank-credits', {
        method: 'POST',
        body: JSON.stringify({
          rawText: bankSmsInput.trim() || undefined,
          utr: bankUtrInput.trim() || undefined,
          amountInr: bankAmountInput ? Number(bankAmountInput) : undefined,
        }),
      });
      setBankSmsInput('');
      setBankUtrInput('');
      setBankAmountInput('');
      onNotify(
        res.autoApproved
          ? `Verified bank credit ₹${res.amountInr} (UTR ${res.utr}) matched & auto-approved immediately!`
          : `Bank credit ₹${res.amountInr} (UTR ${res.utr}) logged — will auto-approve user immediately when submitted.`
      );
      loadOverview();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not parse or record bank credit');
    } finally {
      setSubmittingBankCredit(false);
    }
  }

  async function handlePaymentDecision(txnId: string, decision: 'approve' | 'reject') {
    const isBankVerified = Boolean(bankVerifiedByTx[txnId]);
    if (decision === 'approve' && !isBankVerified) {
      const msg =
        'Tick the Paytm / Sarva Haryana Gramin Bank credit confirmation box above before clicking Accept & Activate Plan.';
      setDecisionErrorByTx((prev) => ({ ...prev, [txnId]: msg }));
      onNotify(msg);
      return;
    }

    setDecisionErrorByTx((prev) => {
      const next = { ...prev };
      delete next[txnId];
      return next;
    });
    setProcessingTxnId(txnId);
    try {
      const res = await apiFetch<{ ok: boolean; status: string; planId?: string }>(
        `/api/owner/payments/${txnId}/decision`,
        {
          method: 'POST',
          body: JSON.stringify({
            decision,
            bankVerified: decision === 'approve' ? isBankVerified : false,
            note: decisionNoteByTx[txnId]?.trim() || undefined,
          }),
        }
      );
      setBankVerifiedByTx((prev) => {
        const next = { ...prev };
        delete next[txnId];
        return next;
      });
      setDecisionNoteByTx((prev) => {
        const next = { ...prev };
        delete next[txnId];
        return next;
      });
      onNotify(
        decision === 'approve'
          ? `Payment accepted! ${res.planId || 'Premium'} subscription activated immediately for this user.`
          : 'Payment request rejected. User Premium stays inactive.'
      );
      loadOverview();
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : 'Unable to update payment';
      setDecisionErrorByTx((prev) => ({ ...prev, [txnId]: errMsg }));
      onNotify(errMsg);
    } finally {
      setProcessingTxnId(null);
    }
  }

  async function handleSaveSupportSettings(e: React.FormEvent) {
    e.preventDefault();
    setSavingSupport(true);
    try {
      await apiFetch('/api/owner/support-settings', {
        method: 'PUT',
        body: JSON.stringify({
          whatsappUrl,
          instagramUrl,
          telegramUrl,
          supportEmail,
          supportNote,
        }),
      });
      onNotify('Support channels (WhatsApp, Instagram, Telegram) updated live!');
      loadOverview();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to update support settings');
    } finally {
      setSavingSupport(false);
    }
  }

  async function handleSaveEmailSettings(e: React.FormEvent) {
    e.preventDefault();
    setSavingEmailCfg(true);
    setEmailSaveFeedback(null);
    try {
      const saved = await apiFetch<{
        smtpVerified?: boolean;
        emailSettings?: { configured: boolean; externalOtpReady?: boolean; provider?: string | null };
      }>(
        '/api/owner/email-settings',
        {
          method: 'PUT',
          body: JSON.stringify({
            brevoApiKey,
            brevoSenderEmail,
            webhookUrl,
            webhookSecret,
            smtpHost,
            smtpPort: Number(smtpPort || 465),
            smtpUser,
            smtpPass,
            resendApiKey,
            resendFrom,
            gmailUser,
            gmailAppPassword,
          }),
        }
      );

      setBrevoApiKey('');
      setWebhookSecret('');
      setSmtpPass('');
      setGmailAppPassword('');
      setResendApiKey('');
      setShowLegacyAppPass(false);
      if (saved.emailSettings) {
        onEmailConfigChange?.(saved.emailSettings.externalOtpReady ?? saved.emailSettings.configured);
      }
      const okMsg =
        saved.emailSettings?.provider === 'brevo'
          ? 'Brevo HTTPS API verified & saved! All new users will receive 6-digit OTPs in their Gmail/email over port 443.'
          : saved.emailSettings?.provider === 'webhook'
            ? 'Gmail HTTPS Relay saved! Test OTP delivery on the right to verify end-to-end.'
            : saved.smtpVerified
              ? 'Email OTP settings verified & saved on your VIBE TRIBE server!'
              : 'Email OTP delivery settings saved on your VIBE TRIBE server!';
      setEmailSaveFeedback({ type: 'success', text: okMsg });
      onNotify(okMsg);
      loadOverview();
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : 'Unable to save Email & SMTP settings';
      setEmailSaveFeedback({ type: 'error', text: errMsg });
      onNotify(errMsg);
    } finally {
      setSavingEmailCfg(false);
    }
  }

  async function handleClearEmailSettings() {
    setClearingEmailCfg(true);
    setEmailSaveFeedback(null);
    try {
      const cleared = await apiFetch<{ emailSettings?: { configured: boolean; externalOtpReady?: boolean } }>(
        '/api/owner/email-settings',
        {
          method: 'PUT',
          body: JSON.stringify({ clearCredentials: true }),
        }
      );
      setBrevoApiKey('');
      setBrevoSenderEmail('gtsudip937@gmail.com');
      setWebhookUrl('');
      setWebhookSecret('');
      setSmtpHost('');
      setSmtpPort('465');
      setSmtpUser('');
      setSmtpPass('');
      setGmailAppPassword('');
      setResendApiKey('');
      setResendFrom('');
      setShowLegacyAppPass(false);
      if (cleared.emailSettings) {
        onEmailConfigChange?.(cleared.emailSettings.externalOtpReady ?? cleared.emailSettings.configured);
      }
      const msg =
        'Saved Email/SMTP credentials removed. Direct Username + Password signup still works independently.';
      setEmailSaveFeedback({ type: 'success', text: msg });
      onNotify(msg);
      loadOverview();
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : 'Unable to clear Email & SMTP settings';
      setEmailSaveFeedback({ type: 'error', text: errMsg });
      onNotify(errMsg);
    } finally {
      setClearingEmailCfg(false);
    }
  }

  async function handleMemeDecision(memeId: string, decision: 'approve' | 'reject' | 'delete') {
    try {
      await apiFetch(`/api/owner/memes/${memeId}/decision`, {
        method: 'POST',
        body: JSON.stringify({ decision }),
      });
      onNotify(`Meme ${decision}d successfully.`);
      loadOverview();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to moderate meme');
    }
  }

  async function handleTestEmailOtp(e: React.FormEvent) {
    e.preventDefault();
    setTestingEmailOtp(true);
    setEmailTestFeedback(null);
    try {
      const res = await apiFetch<{ sentTo: string }>('/api/owner/email-settings/test', {
        method: 'POST',
        body: JSON.stringify({ testEmail: testOtpEmail }),
      });
      const okMsg = `Real 6-digit test OTP sent to ${res.sentTo}! Check your inbox.`;
      setEmailTestFeedback({ type: 'success', text: okMsg });
      onNotify(okMsg);
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : 'Test OTP email failed';
      setEmailTestFeedback({ type: 'error', text: errMsg });
      onNotify(errMsg);
    } finally {
      setTestingEmailOtp(false);
    }
  }

  async function handleSaveServerConfig(e: React.FormEvent) {
    e.preventDefault();
    setSavingServerCfg(true);
    try {
      const saved = await apiFetch<{ serverConfig?: { apkDownloadUrl?: string } }>('/api/owner/server-config', {
        method: 'PUT',
        body: JSON.stringify({
          customDomain: customDomainInput,
          publicUrl: publicUrlInput,
          androidPackageName: androidPackageInput,
          androidSha256: androidSha256Input,
          apkDownloadUrl: apkDownloadUrlInput,
        }),
      });
      onApkConfigChange?.(Boolean(saved.serverConfig?.apkDownloadUrl));
      onNotify('Domain, APK download link & AssetLinks settings saved!');
      loadOverview();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to save server configuration');
    } finally {
      setSavingServerCfg(false);
    }
  }

  async function handleExportBackupDb() {
    setExportingBackup(true);
    setMigrationBanner(null);
    try {
      const token = getAuthToken();
      const res = await fetch('/api/owner/backup/export', {
        method: 'GET',
        credentials: 'include',
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error || 'Backup export failed');
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `VIBE-TRIBE-backup-${new Date().toISOString().slice(0, 10)}.db`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setMigrationBanner({ type: 'ok', text: 'Full backup (.db) downloaded safely. Keep it or upload it to Back4App.' });
      onNotify('Backup downloaded!');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to export backup';
      setMigrationBanner({ type: 'error', text: msg });
      onNotify(msg);
    } finally {
      setExportingBackup(false);
    }
  }

  async function handleImportBackupDb(file: File | null) {
    if (!file) return;
    setImportingBackup(true);
    setMigrationBanner(null);
    try {
      const form = new FormData();
      form.append('backup', file);
      const body = await apiFetch<{
        ok: boolean;
        result: {
          users: number;
          posts: number;
          stories: number;
          messages: number;
          groups: number;
          transactions: number;
          syncedToCloud: boolean;
        };
      }>('/api/owner/backup/import', {
        method: 'POST',
        body: form,
      });
      const r = body.result;
      const summary = `Restored ${r.users} users, ${r.posts} posts, ${r.messages} messages, ${r.groups} groups & ${r.transactions} payments${r.syncedToCloud ? ' · Synced to Cloud DB!' : '.'}`;
      setMigrationBanner({ type: 'ok', text: summary });
      onNotify('Old backup restored successfully!');
      loadOverview();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to import backup file';
      setMigrationBanner({ type: 'error', text: msg });
      onNotify(msg);
    } finally {
      setImportingBackup(false);
    }
  }

  async function handleMigrateFromPostgres() {
    if (!migratePgUrl.trim()) {
      setMigrationBanner({ type: 'error', text: 'Paste your old Render / Neon / Supabase DATABASE_URL first.' });
      return;
    }
    setMigratingPg(true);
    setMigrationBanner(null);
    try {
      const resp = await apiFetch<{
        sourceHost?: string;
        result: {
          users: number;
          posts: number;
          messages: number;
          groups: number;
          transactions: number;
          mediaRestored: number;
          syncedToCloud: boolean;
        };
      }>('/api/owner/backup/migrate-postgres', {
        method: 'POST',
        body: JSON.stringify({ postgresUrl: migratePgUrl.trim() }),
      });
      const r = resp.result;
      setMigratePgUrl('');
      setMigrationBanner({
        type: 'ok',
        text: `Shifted old data from ${resp.sourceHost || 'PostgreSQL'}: ${r.users} users, ${r.posts} posts, ${r.messages} msgs, ${r.transactions} payments & ${r.mediaRestored} media files${r.syncedToCloud ? ' · Synced to active Cloud DB!' : '.'}`,
      });
      onNotify('Old data shifted safely!');
      loadOverview();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Migration failed';
      setMigrationBanner({ type: 'error', text: msg });
      onNotify(msg);
    } finally {
      setMigratingPg(false);
    }
  }

  async function handleSyncCloudNow() {
    setSyncingCloudDb(true);
    setMigrationBanner(null);
    try {
      await apiFetch('/api/owner/backup/sync-cloud', { method: 'POST' });
      setMigrationBanner({ type: 'ok', text: 'Live database synced safely to cloud PostgreSQL!' });
      onNotify('Cloud DB synced!');
      loadOverview();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Cloud sync failed';
      setMigrationBanner({ type: 'error', text: msg });
      onNotify(msg);
    } finally {
      setSyncingCloudDb(false);
    }
  }

  async function handleCreateCommunity(e: React.FormEvent) {
    e.preventDefault();
    if (!commName.trim()) return;
    await apiFetch('/api/owner/communities', {
      method: 'POST',
      body: JSON.stringify({ name: commName, category: commCat, description: 'Official community' }),
    });
    setCommName('');
    onNotify('Community created.');
    loadOverview();
  }

  async function handleSavePlanPricing(planId: string) {
    const draft = planDrafts[planId];
    if (!draft) return;
    setSavingPlanId(planId);
    try {
      await apiFetch(`/api/owner/subscription-plans/${planId}`, {
        method: 'PUT',
        body: JSON.stringify({
          priceInr: Number(draft.priceInr),
          durationDays: Number(draft.durationDays),
        }),
      });
      onNotify(`Updated ${planId} plan pricing and validity!`);
      loadOverview();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to update subscription plan');
    } finally {
      setSavingPlanId(null);
    }
  }

  async function handleManageSubscription(
    userId: string,
    action: 'activate' | 'extend' | 'suspend' | 'cancel' | 'expire'
  ) {
    setManagingUserId(userId);
    try {
      const selectedPlan = adjPlanByUser[userId] || 'monthly';
      const customDaysRaw = adjDaysByUser[userId];
      const reason = adjReasonByUser[userId] || `Owner ${action} adjustment`;
      await apiFetch('/api/owner/subscriptions/manage', {
        method: 'POST',
        body: JSON.stringify({
          userId,
          action,
          planId: selectedPlan,
          customDays: customDaysRaw ? Number(customDaysRaw) : undefined,
          reason,
        }),
      });
      onNotify(`Membership ${action} applied and recorded in audit log.`);
      loadOverview();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Subscription action failed');
    } finally {
      setManagingUserId(null);
    }
  }

  async function handleCreatePremiumItem(e: React.FormEvent) {
    e.preventDefault();
    if (!premName.trim()) return;
    await apiFetch('/api/owner/premium-items', {
      method: 'POST',
      body: JSON.stringify({ name: premName, category: premCat, description: 'Included in VIBE TRIBE Premium', priceInr: 49 }),
    });
    setPremName('');
    onNotify('Premium catalog item added.');
    loadOverview();
  }

  async function handleRemovePost(postId: string) {
    await apiFetch(`/api/owner/posts/${postId}`, { method: 'DELETE' });
    onNotify('Post removed by moderation.');
    loadOverview();
  }

  async function handleSaveOwnerPromo(postId: string, enable: boolean) {
    if (enable) {
      const check = validatePromotionLink(ownerPromoUrl);
      if (!check.valid) {
        onNotify(check.error || 'Enter a valid product link.');
        return;
      }
    }
    setSavingOwnerPromo(true);
    try {
      await apiFetch(`/api/social/posts/${postId}/promotion`, {
        method: 'PATCH',
        body: JSON.stringify({
          isPromotion: enable,
          promoUrl: enable ? ownerPromoUrl.trim() : '',
          promoLabel: enable ? sanitizePromoLabel(ownerPromoLabel) : '',
        }),
      });
      setEditingPromoPostId(null);
      setOwnerPromoUrl('');
      onNotify(enable ? 'Promotion Reel product link active!' : 'Promotion link removed from Reel.');
      loadOverview();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to update Promotion Reel');
    } finally {
      setSavingOwnerPromo(false);
    }
  }

  function isPendingManualRequest(tx: OwnerOverviewData['transactions'][number]) {
    return (
      (tx.status === 'pending' || tx.status === 'pending_approval') &&
      (tx.gateway === 'manual_paytm_qr' ||
        tx.gateway === 'manual_upi' ||
        tx.gateway === 'paytm_qr' ||
        Boolean(tx.utr_reference))
    );
  }

  const pendingManualRequests = data?.transactions.filter(isPendingManualRequest) || [];
  const pendingPaymentsCount = pendingManualRequests.length;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-3xl bg-[#131026] border border-white/10 p-5">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onBack}
            aria-label="Return to app"
            className="min-h-[40px] min-w-[40px] rounded-xl bg-white/10 hover:bg-white/15 flex items-center justify-center text-white"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div>
            <h2 className="font-display text-2xl font-bold text-white">Owner Admin Dashboard</h2>
            <p className="text-xs text-violet-300">
              RBAC Protected · {currentUser.email || 'gtsudip937@gmail.com'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap gap-1.5 p-1 rounded-2xl bg-[#0B0918] border border-white/10">
          {(
            [
              ['users', 'Users'],
              ['premium', `Premium (${data?.analytics?.premiumMembers ?? 0})`],
              [
                'reports',
                (data?.analytics?.openReports ?? 0) > 0
                  ? `Reports (${data?.analytics?.openReports})`
                  : 'Reports',
              ],
              ['payments', pendingPaymentsCount > 0 ? `Payments (${pendingPaymentsCount})` : 'Payments'],
              [
                'email',
                data?.emailSettings?.configured || data?.emailSettings?.savedInOwnerPanel
                  ? 'Email & SMS'
                  : 'Email & SMS',
              ],
              ['support', 'Support Links'],
              ['deploy', 'Server & APK'],
              ['content', 'Content & Store'],
              ['logs', 'Activity Log'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setSection(id)}
              className={`min-h-[38px] px-3.5 rounded-xl text-xs font-medium whitespace-nowrap ${
                section === id
                  ? 'bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-white'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {error && <p className="text-sm text-rose-300">{error}</p>}

      {data && (
        <>
          {/* Platform Analytics Grid */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            <div className="rounded-2xl bg-[#131026] border border-white/10 p-4">
              <p className="text-xs text-slate-400 flex items-center gap-1.5">
                <Users className="w-3.5 h-3.5 text-violet-400" /> Total Registrations
              </p>
              <p className="mt-1 font-display text-2xl font-bold text-white tabular-nums">
                {data.analytics.totalRegistrations}
              </p>
            </div>
            <div className="rounded-2xl bg-[#131026] border border-white/10 p-4">
              <p className="text-xs text-slate-400 flex items-center gap-1.5">
                <Activity className="w-3.5 h-3.5 text-emerald-400" /> Online Now
              </p>
              <p className="mt-1 font-display text-2xl font-bold text-white tabular-nums">
                {data.analytics.onlineUsers}
              </p>
            </div>
            <div className="rounded-2xl bg-[#131026] border border-white/10 p-4">
              <p className="text-xs text-slate-400 flex items-center gap-1.5">
                <Flag className="w-3.5 h-3.5 text-amber-400" /> Open Reports
              </p>
              <p className="mt-1 font-display text-2xl font-bold text-white tabular-nums">
                {data.analytics.openReports}
              </p>
            </div>
            <div className="rounded-2xl bg-[#131026] border border-white/10 p-4">
              <p className="text-xs text-slate-400 flex items-center gap-1.5">
                <IndianRupee className="w-3.5 h-3.5 text-pink-400" /> Verified Revenue
              </p>
              <p className="mt-1 font-display text-2xl font-bold text-white tabular-nums">
                ₹{data.analytics.verifiedRevenueInr}
              </p>
            </div>
          </div>

          {/* Users Moderation Table with Search (ID / Phone / Email / Username) */}
          {section === 'users' && (() => {
            const filteredUsers = filterOwnerUsers(data.users, userSearchInput, userStatusFilter);
            return (
              <div className="rounded-3xl bg-[#131026] border border-white/10 p-4 sm:p-5 space-y-4">
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                  <div>
                    <h3 className="font-display text-base font-bold text-white">
                      Registered Users ({filteredUsers.length} of {data.users.length})
                    </h3>
                    <p className="text-[11px] text-slate-400">
                      Search by User ID, Phone Number, Email ID, or @username · Suspend, 24h Block, Ban or Restore
                    </p>
                  </div>

                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      void loadOverview();
                    }}
                    className="flex flex-wrap sm:flex-nowrap items-center gap-2 w-full lg:w-auto lg:min-w-[420px]"
                  >
                    <div className="relative flex-1 min-w-[200px]">
                      <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="search"
                        data-testid="owner-users-search-input"
                        value={userSearchInput}
                        onChange={(e) => setUserSearchInput(e.target.value)}
                        placeholder="Search ID, phone number, email or @username..."
                        className="w-full h-10 pl-9 pr-3 rounded-xl bg-[#0B0918] border border-white/15 text-xs text-white placeholder:text-slate-500"
                      />
                    </div>
                    <button
                      type="submit"
                      data-testid="owner-users-search-btn"
                      className="h-10 px-4 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-xs font-semibold text-white flex items-center gap-1.5 shrink-0"
                    >
                      <Search className="w-3.5 h-3.5" />
                      Search
                    </button>
                    {userSearchInput && (
                      <button
                        type="button"
                        onClick={() => setUserSearchInput('')}
                        className="h-10 px-3 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-medium text-slate-200 shrink-0"
                      >
                        Clear
                      </button>
                    )}
                  </form>
                </div>

                {/* Status Filter Bar */}
                <div className="flex flex-wrap items-center gap-1.5">
                  {(
                    [
                      ['all', 'All Users'],
                      ['active', 'Active'],
                      ['suspended', 'Suspended'],
                      ['temp_blocked', '24h Blocked'],
                      ['banned', 'Banned'],
                    ] as const
                  ).map(([stKey, stLabel]) => (
                    <button
                      key={stKey}
                      type="button"
                      data-testid={`owner-users-status-${stKey}`}
                      onClick={() => setUserStatusFilter(stKey)}
                      className={`h-8 px-3 rounded-xl text-[11px] font-semibold transition-colors ${
                        userStatusFilter === stKey
                          ? 'bg-white text-[#0B0918]'
                          : 'bg-[#0B0918] border border-white/10 text-slate-300 hover:text-white'
                      }`}
                    >
                      {stLabel}
                    </button>
                  ))}
                </div>

                {filteredUsers.length === 0 ? (
                  <div className="rounded-2xl bg-[#0B0918] border border-white/10 p-8 text-center text-xs text-slate-400">
                    No user found matching "{userSearchInput || userStatusFilter}".
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs min-w-[780px]">
                      <thead className="text-slate-400 border-b border-white/10">
                        <tr>
                          <th className="py-2.5 pr-4">User &amp; ID</th>
                          <th className="py-2.5 pr-4">Phone &amp; Email</th>
                          <th className="py-2.5 pr-4">Status</th>
                          <th className="py-2.5 pr-4">Plan</th>
                          <th className="py-2.5">Moderation Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-white/5">
                        {filteredUsers.map((u) => {
                          const statusMeta = getOwnerUserStatusMeta(u.status, u.suspendedUntil);
                          return (
                            <tr key={u.id} data-testid={`owner-user-row-${u.id}`}>
                              <td className="py-3 pr-4 align-top">
                                <p className="font-semibold text-white flex items-center gap-1.5 flex-wrap">
                                  <span>{u.displayName}</span>
                                  {u.isPremium && <VerifiedBlueBadge size="xs" />}
                                  {u.role === 'owner' && (
                                    <span className="px-1.5 py-0.5 rounded bg-violet-500/20 text-violet-200 text-[10px]">
                                      Owner
                                    </span>
                                  )}
                                </p>
                                <p className="text-slate-400 mt-0.5">
                                  @{u.username} ·{' '}
                                  <span className={u.online ? 'text-emerald-300' : 'text-slate-500'}>
                                    {u.online ? 'Online' : 'Offline'}
                                  </span>
                                </p>
                                <button
                                  type="button"
                                  onClick={async () => {
                                    try {
                                      await navigator.clipboard.writeText(u.id);
                                      setCopiedUserId(u.id);
                                      window.setTimeout(() => setCopiedUserId(null), 1500);
                                    } catch {
                                      onNotify(`User ID: ${u.id}`);
                                    }
                                  }}
                                  title="Copy User ID"
                                  className="mt-1 inline-flex items-center gap-1 text-[10px] font-mono text-slate-400 hover:text-violet-300 bg-white/5 px-1.5 py-0.5 rounded"
                                >
                                  <span>ID: {u.id}</span>
                                  {copiedUserId === u.id ? (
                                    <Check className="w-3 h-3 text-emerald-300" />
                                  ) : (
                                    <Copy className="w-2.5 h-2.5" />
                                  )}
                                </button>
                              </td>

                              <td className="py-3 pr-4 align-top space-y-1">
                                <p className="text-slate-200 flex items-center gap-1.5 font-mono">
                                  <Phone className="w-3 h-3 text-emerald-300 shrink-0" />
                                  <span>{u.phoneE164 || 'No phone'}</span>
                                  {u.phoneE164 && (
                                    <span className="text-[9px] font-sans font-semibold px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-400/30">
                                      Admin Only
                                    </span>
                                  )}
                                </p>
                                {u.socialBindings?.whatsapp && (
                                  <p className="text-[11px] text-emerald-300/90 flex items-center gap-1.5 font-mono">
                                    <span>WA:</span>
                                    <a
                                      href={u.socialBindings.whatsapp}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="underline hover:text-emerald-200 truncate max-w-[190px]"
                                    >
                                      {u.socialBindings.whatsapp.replace(/^https:\/\/wa\.me\//, '+')}
                                    </a>
                                  </p>
                                )}
                                <p className="text-slate-300 flex items-center gap-1.5 break-all">
                                  <Mail className="w-3 h-3 text-sky-300 shrink-0" />
                                  <span>{u.email || 'No email'}</span>
                                </p>
                              </td>

                              <td className="py-3 pr-4 align-top font-medium">
                                <span className={`inline-block px-2 py-1 rounded-lg text-[11px] font-semibold ${statusMeta.toneClass}`}>
                                  {statusMeta.label}
                                </span>
                              </td>

                              <td className="py-3 pr-4 align-top text-slate-300 whitespace-nowrap">
                                {u.isPremium ? `${u.premiumPlanName || 'Premium'}` : 'Free'}
                              </td>

                              <td className="py-3 align-top">
                                {u.role === 'owner' ? (
                                  <span className="text-violet-300 font-medium">Primary Owner</span>
                                ) : (
                                  <div className="flex flex-wrap gap-1.5">
                                    {u.status !== 'active' && (
                                      <button
                                        type="button"
                                        onClick={() => handleUserAction(u.id, 'unblock')}
                                        className="px-2.5 py-1.5 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-200 font-semibold"
                                      >
                                        {statusMeta.unlockLabel}
                                      </button>
                                    )}
                                    {u.status !== 'suspended' && (
                                      <button
                                        type="button"
                                        onClick={() => handleUserAction(u.id, 'suspend')}
                                        className="px-2.5 py-1.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 text-amber-200 font-medium"
                                      >
                                        Suspend
                                      </button>
                                    )}
                                    {u.status !== 'temp_blocked' && (
                                      <button
                                        type="button"
                                        onClick={() => handleUserAction(u.id, 'temp_block')}
                                        className="px-2.5 py-1.5 rounded-lg bg-orange-500/20 hover:bg-orange-500/30 text-orange-200 font-medium"
                                      >
                                        Block 24h
                                      </button>
                                    )}
                                    {u.status !== 'banned' && (
                                      <button
                                        type="button"
                                        onClick={() => handleUserAction(u.id, 'ban')}
                                        className="px-2.5 py-1.5 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 text-rose-200 font-medium"
                                      >
                                        Ban
                                      </button>
                                    )}
                                    <button
                                      type="button"
                                      onClick={() => handleUserAction(u.id, 'delete')}
                                      className="px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-rose-500/25 text-rose-300"
                                    >
                                      Delete
                                    </button>
                                  </div>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            );
          })()}

          {/* Premium Subscription & Plans Management Panel */}
          {section === 'premium' && (
            <div className="space-y-6">
              {/* Revenue & Subscriber KPIs */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="rounded-2xl bg-[#131026] border border-amber-400/25 p-5">
                  <p className="text-xs text-slate-400 flex items-center gap-1.5">
                    <Crown className="w-4 h-4 text-amber-300" /> Active Premium Subscribers
                  </p>
                  <p className="mt-1 font-display text-2xl font-bold text-white tabular-nums">
                    {data.analytics.premiumMembers}
                  </p>
                </div>
                <div className="rounded-2xl bg-[#131026] border border-emerald-400/25 p-5">
                  <p className="text-xs text-slate-400 flex items-center gap-1.5">
                    <IndianRupee className="w-4 h-4 text-emerald-300" /> Total Premium Revenue
                  </p>
                  <p className="mt-1 font-display text-2xl font-bold text-emerald-200 tabular-nums">
                    ₹{data.analytics.premiumRevenueInr ?? data.analytics.verifiedRevenueInr}
                  </p>
                </div>
                <div className="rounded-2xl bg-[#131026] border border-violet-400/25 p-5">
                  <p className="text-xs text-slate-400">Recorded Subscription Terms</p>
                  <p className="mt-1 font-display text-2xl font-bold text-white tabular-nums">
                    {data.subscriptions?.length || 0}
                  </p>
                </div>
              </div>

              {/* Manage 5 Subscription Plans Pricing & Validity */}
              <div className="rounded-3xl bg-[#131026] border border-white/10 p-5 space-y-4">
                <div>
                  <h3 className="font-display text-base font-bold text-white">
                    Manage Subscription Plans (Pricing &amp; Validity)
                  </h3>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Update pricing (₹) or duration days live across the VIBE TRIBE Premium page.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
                  {(data.subscriptionPlans || []).map((plan) => {
                    const draft = planDrafts[plan.id] || {
                      priceInr: String(plan.priceInr),
                      durationDays: String(plan.durationDays),
                    };
                    return (
                      <div
                        key={plan.id}
                        className="p-4 rounded-2xl bg-[#0B0918] border border-white/10 space-y-3"
                      >
                        <div className="flex items-center justify-between gap-1">
                          <div>
                            <p className="text-xs font-bold text-white">{plan.name}</p>
                            <p className="text-[11px] text-violet-300">{plan.subtitle}</p>
                          </div>
                          {plan.highlight && (
                            <span className="px-2 py-0.5 rounded-full bg-pink-500/20 text-[10px] font-bold text-pink-200">
                              {plan.highlight}
                            </span>
                          )}
                        </div>

                        <div className="space-y-2 text-xs">
                          <div>
                            <label
                              htmlFor={`plan-price-${plan.id}`}
                              className="block text-[11px] text-slate-400 mb-0.5"
                            >
                              Price (₹)
                            </label>
                            <input
                              id={`plan-price-${plan.id}`}
                              type="number"
                              min={1}
                              value={draft.priceInr}
                              onChange={(e) =>
                                setPlanDrafts((prev) => ({
                                  ...prev,
                                  [plan.id]: { ...draft, priceInr: e.target.value },
                                }))
                              }
                              className="w-full h-9 px-2.5 rounded-lg bg-[#141028] border border-white/10 text-white font-mono"
                            />
                          </div>
                          <div>
                            <label
                              htmlFor={`plan-days-${plan.id}`}
                              className="block text-[11px] text-slate-400 mb-0.5"
                            >
                              Validity (Days)
                            </label>
                            <input
                              id={`plan-days-${plan.id}`}
                              type="number"
                              min={1}
                              value={draft.durationDays}
                              onChange={(e) =>
                                setPlanDrafts((prev) => ({
                                  ...prev,
                                  [plan.id]: { ...draft, durationDays: e.target.value },
                                }))
                              }
                              className="w-full h-9 px-2.5 rounded-lg bg-[#141028] border border-white/10 text-white font-mono"
                            />
                          </div>
                        </div>

                        <button
                          type="button"
                          disabled={savingPlanId === plan.id}
                          onClick={() => handleSavePlanPricing(plan.id)}
                          className="w-full h-9 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-xs font-semibold text-white disabled:opacity-50"
                        >
                          {savingPlanId === plan.id ? 'Saving...' : 'Save Plan'}
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Search Subscribers & Manual Admin Adjustment with Audit Log */}
              <div className="rounded-3xl bg-[#131026] border border-white/10 p-5 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <h3 className="font-display text-base font-bold text-white">
                      Member Subscriptions &amp; Manual Corrections
                    </h3>
                    <p className="text-xs text-slate-400">
                      Search by name, email, or user ID · All status changes write to Admin Activity Log
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <div className="relative">
                      <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="search"
                        value={premSearch}
                        onChange={(e) => setPremSearch(e.target.value)}
                        placeholder="Search name, email or ID..."
                        aria-label="Search subscribers by name, email or user ID"
                        className="h-9 pl-8 pr-3 rounded-xl bg-[#0B0918] border border-white/10 text-xs text-white placeholder:text-slate-400"
                      />
                    </div>
                    <select
                      value={premFilter}
                      onChange={(e) =>
                        setPremFilter(
                          e.target.value as 'all' | 'active' | 'expired' | 'cancelled' | 'suspended'
                        )
                      }
                      aria-label="Filter membership status"
                      className="h-9 px-3 rounded-xl bg-[#0B0918] border border-white/10 text-xs text-white"
                    >
                      <option value="all">All Users</option>
                      <option value="active">Active Premium</option>
                      <option value="expired">Expired / Free</option>
                      <option value="cancelled">Cancelled</option>
                      <option value="suspended">Suspended</option>
                    </select>
                  </div>
                </div>

                {(() => {
                  const q = premSearch.trim().toLowerCase();
                  const latestSubByUser = new Map<string, OwnerSubscriptionRow>();
                  for (const s of data.subscriptions || []) {
                    if (!latestSubByUser.has(s.user_id)) {
                      latestSubByUser.set(s.user_id, s);
                    }
                  }

                  const filteredUsers = data.users.filter((u) => {
                    const latestSub = latestSubByUser.get(u.id);
                    const effStatus = u.isPremium
                      ? 'active'
                      : latestSub?.status === 'cancelled' || latestSub?.status === 'suspended'
                        ? latestSub.status
                        : 'expired';
                    if (premFilter !== 'all' && effStatus !== premFilter) return false;
                    if (!q) return true;
                    return (
                      u.displayName.toLowerCase().includes(q) ||
                      u.username.toLowerCase().includes(q) ||
                      (u.email || '').toLowerCase().includes(q) ||
                      u.id.toLowerCase().includes(q)
                    );
                  });

                  return (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead className="text-slate-400 border-b border-white/10">
                          <tr>
                            <th className="py-2.5 pr-4">Member / ID / Email</th>
                            <th className="py-2.5 pr-4">Membership &amp; Plan</th>
                            <th className="py-2.5 pr-4">Activation &amp; Expiry</th>
                            <th className="py-2.5">Admin Actions (Audit Logged)</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-white/5">
                          {filteredUsers.map((u) => {
                            const latestSub = latestSubByUser.get(u.id);
                            const selectedPlan = adjPlanByUser[u.id] || u.premiumPlanId || 'monthly';
                            const daysLeft = getRemainingDays(u.premiumExpiresAt);

                            return (
                              <tr key={u.id}>
                                <td className="py-3 pr-4 align-top">
                                  <p className="font-semibold text-white flex items-center gap-1.5">
                                    <span>{u.displayName}</span>
                                    {u.isPremium && <VerifiedBlueBadge size="xs" />}
                                  </p>
                                  <p className="text-slate-400">
                                    @{u.username} · {u.email || 'no-email'}
                                  </p>
                                  <p className="font-mono text-[10px] text-slate-500 mt-0.5">
                                    ID: {u.id}
                                  </p>
                                </td>
                                <td className="py-3 pr-4 align-top">
                                  <span
                                    className={`inline-flex px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                                      u.isPremium
                                        ? 'bg-emerald-500/20 text-emerald-200'
                                        : latestSub?.status === 'cancelled' || latestSub?.status === 'suspended'
                                          ? 'bg-rose-500/20 text-rose-200'
                                          : 'bg-white/10 text-slate-300'
                                    }`}
                                  >
                                    {u.isPremium
                                      ? 'Active'
                                      : latestSub?.status || 'Free / Expired'}
                                  </span>
                                  <p className="text-slate-200 mt-1 font-medium">
                                    {u.premiumPlanName || latestSub?.plan_name || '—'}
                                  </p>
                                </td>
                                <td className="py-3 pr-4 align-top text-[11px] text-slate-300">
                                  <p>Start: {formatSubscriptionDate(u.premiumStartedAt || latestSub?.started_at)}</p>
                                  <p>Expiry: {formatSubscriptionDate(u.premiumExpiresAt || latestSub?.expires_at)}</p>
                                  {u.isPremium && u.premiumExpiresAt && (
                                    <p className="text-amber-300 font-semibold mt-0.5 tabular-nums">
                                      {daysLeft} days left
                                    </p>
                                  )}
                                </td>
                                <td className="py-3 align-top">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <select
                                      value={selectedPlan}
                                      onChange={(e) =>
                                        setAdjPlanByUser((p) => ({ ...p, [u.id]: e.target.value }))
                                      }
                                      aria-label={`Select plan for ${u.username}`}
                                      className="h-8 px-2 rounded-lg bg-[#0B0918] border border-white/10 text-[11px] text-white"
                                    >
                                      {(data.subscriptionPlans || []).map((pl) => (
                                        <option key={pl.id} value={pl.id}>
                                          {pl.name} ({pl.durationDays}d)
                                        </option>
                                      ))}
                                    </select>
                                    <input
                                      type="number"
                                      min={1}
                                      placeholder="Days"
                                      value={adjDaysByUser[u.id] || ''}
                                      onChange={(e) =>
                                        setAdjDaysByUser((p) => ({ ...p, [u.id]: e.target.value }))
                                      }
                                      aria-label={`Custom days for ${u.username}`}
                                      className="w-16 h-8 px-2 rounded-lg bg-[#0B0918] border border-white/10 text-[11px] text-white"
                                    />
                                    <input
                                      type="text"
                                      placeholder="Audit reason..."
                                      value={adjReasonByUser[u.id] || ''}
                                      onChange={(e) =>
                                        setAdjReasonByUser((p) => ({ ...p, [u.id]: e.target.value }))
                                      }
                                      aria-label={`Audit reason for ${u.username}`}
                                      className="w-32 h-8 px-2 rounded-lg bg-[#0B0918] border border-white/10 text-[11px] text-white"
                                    />
                                    <button
                                      type="button"
                                      disabled={managingUserId === u.id}
                                      onClick={() =>
                                        handleManageSubscription(u.id, u.isPremium ? 'extend' : 'activate')
                                      }
                                      className="h-8 px-2.5 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-200 font-semibold"
                                    >
                                      {u.isPremium ? 'Extend' : 'Activate'}
                                    </button>
                                    {u.isPremium && (
                                      <>
                                        <button
                                          type="button"
                                          disabled={managingUserId === u.id}
                                          onClick={() => handleManageSubscription(u.id, 'suspend')}
                                          className="h-8 px-2.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 text-amber-200"
                                        >
                                          Suspend
                                        </button>
                                        <button
                                          type="button"
                                          disabled={managingUserId === u.id}
                                          onClick={() => handleManageSubscription(u.id, 'cancel')}
                                          className="h-8 px-2.5 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 text-rose-200"
                                        >
                                          Cancel
                                        </button>
                                      </>
                                    )}
                                  </div>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  );
                })()}
              </div>
            </div>
          )}

          {/* Reports Queue */}
          {section === 'reports' && (() => {
            const allReports = data.reports || [];
            const openCount = allReports.filter((r) => r.status === 'open').length;
            const highCount = allReports.filter((r) => getReportSeverity(r.reason) === 'high').length;
            const repeatUserIds = new Set(
              allReports
                .filter((r) => Number(r.target_total_reports || 0) >= REPEAT_OFFENDER_THRESHOLD)
                .map((r) => r.target_user_id || r.target_username)
            );
            const filteredReports = allReports.filter((r) => {
              if (reportFilter === 'open') return r.status === 'open';
              if (reportFilter === 'high') return getReportSeverity(r.reason) === 'high';
              if (reportFilter === 'resolved') return r.status !== 'open';
              return true;
            });
            return (
              <div className="space-y-4">
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                  <div className="p-4 rounded-2xl bg-[#131026] border border-white/10">
                    <p className="text-[11px] text-slate-400">Total Reports</p>
                    <p className="font-display text-2xl font-bold text-white mt-0.5">{allReports.length}</p>
                  </div>
                  <div className="p-4 rounded-2xl bg-[#131026] border border-amber-400/25">
                    <p className="text-[11px] text-amber-200/80">Open Pending</p>
                    <p className="font-display text-2xl font-bold text-amber-300 mt-0.5">{openCount}</p>
                  </div>
                  <div className="p-4 rounded-2xl bg-[#131026] border border-rose-400/25">
                    <p className="text-[11px] text-rose-200/80">High Severity</p>
                    <p className="font-display text-2xl font-bold text-rose-300 mt-0.5">{highCount}</p>
                  </div>
                  <div className="p-4 rounded-2xl bg-[#131026] border border-pink-400/25">
                    <p className="text-[11px] text-pink-200/80">Repeat Offenders (3+)</p>
                    <p className="font-display text-2xl font-bold text-pink-300 mt-0.5">{repeatUserIds.size}</p>
                  </div>
                </div>

                <div className="rounded-3xl bg-[#131026] border border-white/10 p-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h3 className="font-display text-base font-bold text-white flex items-center gap-2">
                        <Flag className="w-4 h-4 text-rose-400" />
                        User Safety Reports &amp; Moderation Queue
                      </h3>
                      <p className="text-[11px] text-slate-400 mt-0.5">
                        Review harassment, sexual harassment, abuse, or scam reports and warn, suspend, or ban directly.
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {(
                        [
                          ['all', `All (${allReports.length})`],
                          ['open', `Open (${openCount})`],
                          ['high', `High Severity (${highCount})`],
                          ['resolved', `Reviewed (${allReports.length - openCount})`],
                        ] as const
                      ).map(([id, label]) => (
                        <button
                          key={id}
                          type="button"
                          onClick={() => setReportFilter(id)}
                          className={`min-h-[34px] px-3 rounded-xl text-[11px] font-semibold transition-colors ${
                            reportFilter === id
                              ? 'bg-rose-500/25 border border-rose-400/50 text-rose-100'
                              : 'bg-[#0B0918] border border-white/10 text-slate-300 hover:text-white'
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {filteredReports.length === 0 ? (
                    <p className="text-xs text-slate-400 py-6 text-center">
                      No user reports match this filter.
                    </p>
                  ) : (
                    <div className="space-y-3">
                      {filteredReports.map((r) => {
                        const severity = getReportSeverity(r.reason);
                        const reasonLabel = getReportReasonLabel(r.reason);
                        const totalForTarget = Number(r.target_total_reports || 1);
                        const isRepeat = totalForTarget >= REPEAT_OFFENDER_THRESHOLD;
                        const targetStatus = r.target_status || 'active';
                        const isBusy = reportActionBusyId === r.id;
                        const isOwnerTarget = r.target_role === 'owner' || r.target_user_id === currentUser?.id;
                        return (
                          <div
                            key={r.id}
                            data-testid={`admin-report-card-${r.id}`}
                            className={`p-4 rounded-2xl bg-[#0B0918] border space-y-3 text-xs ${
                              severity === 'high' && r.status === 'open'
                                ? 'border-rose-500/45'
                                : 'border-white/10'
                            }`}
                          >
                            <div className="flex flex-wrap items-start justify-between gap-3">
                              <div className="space-y-1 min-w-0">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span
                                    className={`px-2 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wider border ${
                                      severity === 'high'
                                        ? 'bg-rose-500/20 border-rose-400/40 text-rose-200'
                                        : severity === 'medium'
                                        ? 'bg-amber-500/20 border-amber-400/40 text-amber-200'
                                        : 'bg-slate-500/20 border-white/15 text-slate-200'
                                    }`}
                                  >
                                    {severity}
                                  </span>
                                  <span
                                    className={`px-2 py-0.5 rounded-md text-[10px] font-semibold uppercase tracking-wider ${
                                      r.status === 'open'
                                        ? 'bg-violet-500/20 text-violet-200'
                                        : r.status === 'dismissed'
                                        ? 'bg-slate-500/20 text-slate-300'
                                        : 'bg-emerald-500/20 text-emerald-200'
                                    }`}
                                  >
                                    {r.status}
                                  </span>
                                  <span
                                    className={`px-2 py-0.5 rounded-md text-[10px] font-semibold ${
                                      isRepeat
                                        ? 'bg-rose-600/30 border border-rose-400/50 text-rose-100'
                                        : 'bg-white/5 text-slate-300'
                                    }`}
                                  >
                                    {totalForTarget} report{totalForTarget === 1 ? '' : 's'} on user
                                    {isRepeat ? ' · Repeat' : ''}
                                  </span>
                                  <span
                                    className={`px-2 py-0.5 rounded-md text-[10px] font-semibold uppercase ${
                                      targetStatus === 'banned'
                                        ? 'bg-rose-700/40 text-rose-100'
                                        : targetStatus === 'suspended' || targetStatus === 'temp_blocked'
                                        ? 'bg-amber-600/30 text-amber-100'
                                        : 'bg-emerald-600/20 text-emerald-200'
                                    }`}
                                  >
                                    {targetStatus.replace('_', ' ')}
                                  </span>
                                </div>

                                <p className="font-semibold text-white text-sm pt-0.5">
                                  {r.target_name}{' '}
                                  <span className="text-violet-300 font-medium">@{r.target_username}</span>
                                  <span className="text-slate-400 font-normal"> · {reasonLabel}</span>
                                </p>
                                <p className="text-slate-400">
                                  Reported by{' '}
                                  <span className="text-slate-200 font-medium">
                                    {r.reporter_name}
                                    {r.reporter_username ? ` (@${r.reporter_username})` : ''}
                                  </span>{' '}
                                  · {formatRelativeTime(r.created_at)}
                                </p>
                                {r.details && (
                                  <p className="text-slate-200 bg-white/[0.03] border border-white/10 rounded-xl px-3 py-2 mt-1 leading-relaxed">
                                    {r.details}
                                  </p>
                                )}
                                {r.resolution_action && (
                                  <p className="text-[11px] text-emerald-300 pt-0.5">
                                    Action taken: {r.resolution_action.replace('_', ' ')}
                                    {r.reviewed_at ? ` · ${formatRelativeTime(r.reviewed_at)}` : ''}
                                  </p>
                                )}
                              </div>
                            </div>

                            {!isOwnerTarget && (
                              <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-white/10">
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() =>
                                    handleResolveReport(r.id, {
                                      status: 'resolved',
                                      action: 'warn',
                                      label: `Warning sent to @${r.target_username}.`,
                                    })
                                  }
                                  className="min-h-[34px] px-3 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/30 text-amber-100 font-semibold disabled:opacity-50"
                                >
                                  Warn
                                </button>
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() =>
                                    handleResolveReport(r.id, {
                                      status: 'resolved',
                                      action: 'temp_block',
                                      hours: 24,
                                      label: `Suspended @${r.target_username} for 24h.`,
                                    })
                                  }
                                  className="min-h-[34px] px-3 rounded-xl bg-orange-500/20 hover:bg-orange-500/30 border border-orange-400/30 text-orange-100 font-semibold disabled:opacity-50"
                                >
                                  Suspend 24h
                                </button>
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() =>
                                    handleResolveReport(r.id, {
                                      status: 'resolved',
                                      action: 'temp_block',
                                      hours: 24 * 7,
                                      label: `Suspended @${r.target_username} for 7 days.`,
                                    })
                                  }
                                  className="min-h-[34px] px-3 rounded-xl bg-orange-600/25 hover:bg-orange-600/35 border border-orange-400/40 text-orange-100 font-semibold disabled:opacity-50"
                                >
                                  Suspend 7d
                                </button>
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() =>
                                    handleResolveReport(r.id, {
                                      status: 'resolved',
                                      action: 'ban',
                                      label: `Permanently banned @${r.target_username}.`,
                                    })
                                  }
                                  className="min-h-[34px] px-3 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-semibold disabled:opacity-50"
                                >
                                  Ban
                                </button>
                                {targetStatus !== 'active' && (
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() =>
                                      handleResolveReport(r.id, {
                                        status: 'resolved',
                                        action: 'unblock',
                                        label: `Restored @${r.target_username}.`,
                                      })
                                    }
                                    className="min-h-[34px] px-3 rounded-xl bg-emerald-600/25 hover:bg-emerald-600/35 border border-emerald-400/30 text-emerald-100 font-semibold disabled:opacity-50"
                                  >
                                    Unblock
                                  </button>
                                )}
                                {r.status === 'open' && (
                                  <>
                                    <button
                                      type="button"
                                      disabled={isBusy}
                                      onClick={() =>
                                        handleResolveReport(r.id, {
                                          status: 'dismissed',
                                          action: 'none',
                                          label: 'Report dismissed.',
                                        })
                                      }
                                      className="min-h-[34px] px-3 rounded-xl bg-white/10 hover:bg-white/15 text-slate-200 font-medium disabled:opacity-50 sm:ml-auto"
                                    >
                                      Dismiss
                                    </button>
                                    <button
                                      type="button"
                                      disabled={isBusy}
                                      onClick={() =>
                                        handleResolveReport(r.id, {
                                          status: 'resolved',
                                          action: 'none',
                                          label: 'Report marked resolved.',
                                        })
                                      }
                                      className="min-h-[34px] px-3 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-200 font-semibold disabled:opacity-50"
                                    >
                                      Mark Resolved
                                    </button>
                                  </>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            );
          })()}

          {/* Pending Paytm Verification Queue, Auto-Verification Engine, QR Setup & Payment Ledger */}
          {section === 'payments' && (
            <div className="space-y-6">
              {/* Automatic Real-Time Payment Verification & Auto-Approval Engine */}
              <div className="rounded-3xl bg-[#131026] border border-emerald-400/30 p-5 sm:p-6 space-y-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h3 className="font-display text-lg font-bold text-white flex items-center gap-2">
                      <CheckCircle2 className="w-5 h-5 text-emerald-400" />
                      Automatic Payment Verification &amp; Auto-Approval
                    </h3>
                    <p className="text-xs text-slate-300 mt-0.5">
                      Verifies real Razorpay UPI/card captures OR incoming FamPay/Paytm/Bank SMS &amp; notification credit alerts by exact UTR &amp; ₹ amount and activates the purchased subscription automatically.
                    </p>
                  </div>
                  <span
                    className={`px-3 py-1 rounded-full text-[11px] font-semibold border ${
                      data.autoVerifyStatus?.autoVerifyEnabled !== false
                        ? 'bg-emerald-500/15 border-emerald-400/35 text-emerald-200'
                        : 'bg-amber-500/15 border-amber-400/35 text-amber-200'
                    }`}
                  >
                    {data.autoVerifyStatus?.autoVerifyEnabled !== false
                      ? 'Auto-Verify Active'
                      : 'Auto-Verify Paused'}
                  </span>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                  {/* Live Bank / FamPay / Paytm SMS Credit Entry + Webhook Setup */}
                  <div className="space-y-4">
                    <form
                      onSubmit={handleRecordBankCredit}
                      className="p-4 rounded-2xl bg-[#0B0918] border border-white/10 space-y-3"
                    >
                      <div>
                        <p className="text-xs font-bold text-sky-200">
                          Instant FamPay / Bank / Paytm Credit Matcher (SMS Paste or UTR)
                        </p>
                        <p className="text-[11px] text-slate-400 mt-0.5">
                          Paste a real FamPay, Paytm, or Bank credit alert (or enter UTR &amp; ₹ amount) to auto-match &amp; approve any matching subscription instantly.
                        </p>
                      </div>

                      <textarea
                        rows={2}
                        data-testid="owner-bank-sms-input"
                        value={bankSmsInput}
                        onChange={(e) => setBankSmsInput(e.target.value)}
                        placeholder="Paste FamPay/Bank credit alert e.g. FamPay: Rahul sent you ₹49 via rahul@fam. Txn ID: 445566778899"
                        className="w-full p-3 rounded-xl bg-[#131026] border border-white/10 text-xs text-white placeholder:text-slate-500"
                      />

                      <div className="grid grid-cols-2 gap-2">
                        <input
                          type="text"
                          data-testid="owner-bank-utr-input"
                          value={bankUtrInput}
                          onChange={(e) => setBankUtrInput(e.target.value)}
                          placeholder="Or UTR (12 digits)"
                          className="h-10 px-3 rounded-xl bg-[#131026] border border-white/10 text-xs font-mono text-white placeholder:text-slate-500"
                        />
                        <input
                          type="number"
                          min={1}
                          data-testid="owner-bank-amount-input"
                          value={bankAmountInput}
                          onChange={(e) => setBankAmountInput(e.target.value)}
                          placeholder="Amount ₹ (e.g. 49)"
                          className="h-10 px-3 rounded-xl bg-[#131026] border border-white/10 text-xs font-mono text-white placeholder:text-slate-500"
                        />
                      </div>

                      <button
                        type="submit"
                        data-testid="owner-bank-credit-submit-btn"
                        disabled={submittingBankCredit}
                        className="w-full h-10 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold disabled:opacity-60"
                      >
                        {submittingBankCredit
                          ? 'Matching & Auto-Approving...'
                          : 'Record Verified Bank Credit & Auto-Approve'}
                      </button>
                    </form>

                    {/* Automated FamPay / SMS Relay Webhook Endpoint Info */}
                    <div className="p-4 rounded-2xl bg-[#0B0918] border border-white/10 space-y-2.5 text-xs">
                      <p className="font-bold text-white">
                        24/7 FamPay / Bank Notification Relay Webhook (MacroDroid / Tasker)
                      </p>
                      <p className="text-[11px] text-slate-400">
                        Forward incoming FamPay notification or Bank/Paytm SMS messages to this POST endpoint with header <code className="text-sky-300">Authorization: Bearer &lt;token&gt;</code> for zero-touch automatic plan activation:
                      </p>
                      <code className="block p-2 rounded-lg bg-black/50 text-[11px] font-mono text-emerald-300 break-all">
                        {typeof window !== 'undefined'
                          ? `${window.location.origin}${data.autoVerifyStatus?.webhookPath || '/api/payments/bank-credit-webhook'}`
                          : '/api/payments/bank-credit-webhook'}
                      </code>
                      <div className="flex flex-wrap items-center gap-2">
                        <code className="flex-1 min-w-[160px] px-2.5 py-1.5 rounded-lg bg-black/40 text-[11px] font-mono text-violet-200 truncate">
                          {revealedBankSecret || data.autoVerifyStatus?.maskedBankWebhookSecret || 'vtpay_••••'}
                        </code>
                        <button
                          type="button"
                          onClick={() => handleRevealWebhookSecret(false)}
                          className="h-8 px-3 rounded-lg bg-white/10 hover:bg-white/15 text-[11px] font-semibold text-white"
                        >
                          Reveal Token
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRevealWebhookSecret(true)}
                          className="h-8 px-3 rounded-lg bg-violet-500/20 hover:bg-violet-500/30 text-[11px] font-semibold text-violet-200"
                        >
                          Regenerate
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Live Razorpay Gateway Config + Recent Bank Credits */}
                  <div className="space-y-4">
                    {/* Owner Gmail Inbox (PhonePe / Bank Email Notification) Auto-Verifier */}
                    <div
                      data-testid="owner-gmail-payment-panel"
                      className="p-4 rounded-2xl bg-[#0B0918] border border-sky-400/25 space-y-3 text-xs"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <Mail className="w-4 h-4 text-sky-300 shrink-0" />
                          <p className="font-bold text-white truncate">
                            PhonePe / Bank Email Auto-Verify (Owner Gmail)
                          </p>
                        </div>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                            data.autoVerifyStatus?.gmailScanner?.configured
                              ? 'bg-emerald-500/20 text-emerald-300'
                              : 'bg-amber-500/20 text-amber-200'
                          }`}
                        >
                          {data.autoVerifyStatus?.gmailScanner?.configured
                            ? `Connected · ${data.autoVerifyStatus.gmailScanner.gmailUser}`
                            : 'App Password Needed'}
                        </span>
                      </div>

                      <p className="text-[11px] text-slate-300 leading-relaxed">
                        Reads incoming verified{' '}
                        <strong className="text-white">Bank / PhonePe Business / Paytm / FamPay</strong>{' '}
                        credit emails from your Owner Gmail automatically (checked every ~12s while a user is paying), matching DKIM/SPF, exact ₹ amount, and UTR before unlocking.
                      </p>

                      {!data.autoVerifyStatus?.gmailScanner?.configured && (
                        <div className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-400/25 flex flex-wrap items-center justify-between gap-2 text-[11px] text-amber-100">
                          <span>
                            Add your Gmail &amp; 16-char Google App Password once in Email Setup to turn this on automatically.
                          </span>
                          <button
                            type="button"
                            onClick={() => setSection('email')}
                            className="h-7 px-2.5 rounded-lg bg-amber-400/20 hover:bg-amber-400/30 font-semibold text-amber-100 shrink-0"
                          >
                            Open Email Setup
                          </button>
                        </div>
                      )}

                      {data.autoVerifyStatus?.gmailScanner?.lastScanMessage && (
                        <p className="text-[11px] text-sky-200/90 bg-sky-500/10 border border-sky-400/20 rounded-xl px-3 py-2">
                          {data.autoVerifyStatus.gmailScanner.lastScanMessage}
                        </p>
                      )}

                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          data-testid="owner-scan-gmail-payments-btn"
                          onClick={handleScanPaymentEmailsNow}
                          disabled={scanningGmailPayments}
                          className="h-9 px-3.5 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 font-bold text-xs inline-flex items-center gap-1.5 disabled:opacity-60"
                        >
                          <RefreshCw className={`w-3.5 h-3.5 ${scanningGmailPayments ? 'animate-spin' : ''}`} />
                          {scanningGmailPayments ? 'Scanning Gmail...' : 'Scan Gmail Inbox Now'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setShowAppsScriptHelper((v) => !v)}
                          className="h-9 px-3 rounded-xl bg-white/10 hover:bg-white/15 text-[11px] font-semibold text-slate-200"
                        >
                          {showAppsScriptHelper ? 'Hide Apps Script' : 'Gmail Apps Script (Port 443)'}
                        </button>
                      </div>

                      {showAppsScriptHelper && (
                        <div className="p-3 rounded-xl bg-black/50 border border-white/10 space-y-1.5 text-[10px] text-slate-300">
                          <p className="font-semibold text-sky-200">
                            Alternative (Works even if host blocks IMAP port 993): paste into script.google.com on your Owner Gmail with a 1-minute trigger:
                          </p>
                          <pre className="overflow-x-auto font-mono text-[10px] text-emerald-300 leading-relaxed whitespace-pre-wrap break-all">
{`function forwardPaymentEmails() {
  var threads = GmailApp.search('is:unread newer_than:1d (credited OR "Money Received" OR UTR)');
  threads.forEach(function(t) {
    t.getMessages().forEach(function(m) {
      UrlFetchApp.fetch('${typeof window !== 'undefined' ? `${window.location.origin}${data.autoVerifyStatus?.webhookPath || '/api/payments/bank-credit-webhook'}` : '/api/payments/bank-credit-webhook'}', {
        method: 'post', contentType: 'application/json',
        headers: { Authorization: 'Bearer ${revealedBankSecret || 'PASTE_WEBHOOK_TOKEN_FROM_BELOW'}' },
        payload: JSON.stringify({ source: 'gmail_apps_script', message: m.getSubject() + ' ' + m.getPlainBody() })
      });
    });
    t.markRead();
  });
}`}
                          </pre>
                        </div>
                      )}
                    </div>

                    <form
                      onSubmit={handleSaveAutoVerifyConfig}
                      className="p-4 rounded-2xl bg-[#0B0918] border border-white/10 space-y-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-xs font-bold text-white">
                          Auto-Verify &amp; Razorpay Gateway Settings
                        </p>
                        <div className="flex flex-wrap items-center gap-3">
                          <label className="inline-flex items-center gap-1.5 text-[11px] text-sky-200 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={gmailPaymentVerifyEnabled}
                              onChange={(e) => setGmailPaymentVerifyEnabled(e.target.checked)}
                              className="accent-sky-400"
                            />
                            Gmail Auto-Scan
                          </label>
                          <label className="inline-flex items-center gap-1.5 text-[11px] text-emerald-200 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={autoVerifyEnabled}
                              onChange={(e) => setAutoVerifyEnabled(e.target.checked)}
                              className="accent-emerald-500"
                            />
                            Enable Auto-Verify
                          </label>
                        </div>
                      </div>

                      <div className="space-y-2">
                        <input
                          type="text"
                          value={trustedPaymentSenders}
                          onChange={(e) => setTrustedPaymentSenders(e.target.value)}
                          placeholder="Extra trusted bank/payment senders (optional, e.g. alerts@sbi.co.in)"
                          className="w-full h-10 px-3 rounded-xl bg-[#131026] border border-white/10 text-xs text-white placeholder:text-slate-500"
                        />
                        <input
                          type="text"
                          value={razorpayKeyIdInput}
                          onChange={(e) => setRazorpayKeyIdInput(e.target.value)}
                          placeholder="Razorpay Key ID (rzp_live_... or rzp_test_...)"
                          className="w-full h-10 px-3 rounded-xl bg-[#131026] border border-white/10 text-xs font-mono text-white placeholder:text-slate-500"
                        />
                        <input
                          type="password"
                          value={razorpayKeySecretInput}
                          onChange={(e) => setRazorpayKeySecretInput(e.target.value)}
                          placeholder={
                            data.autoVerifyStatus?.hasRazorpaySecret
                              ? 'Razorpay Key Secret saved (enter to replace)'
                              : 'Razorpay Key Secret'
                          }
                          className="w-full h-10 px-3 rounded-xl bg-[#131026] border border-white/10 text-xs font-mono text-white placeholder:text-slate-500"
                        />
                        <input
                          type="password"
                          value={razorpayWebhookSecretInput}
                          onChange={(e) => setRazorpayWebhookSecretInput(e.target.value)}
                          placeholder={
                            data.autoVerifyStatus?.hasRazorpayWebhookSecret
                              ? 'Razorpay Webhook Secret saved (enter to replace)'
                              : 'Razorpay Webhook Secret (Optional)'
                          }
                          className="w-full h-10 px-3 rounded-xl bg-[#131026] border border-white/10 text-xs font-mono text-white placeholder:text-slate-500"
                        />
                      </div>

                      <button
                        type="submit"
                        disabled={savingAutoVerify}
                        className="w-full h-10 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-xs font-semibold text-white disabled:opacity-60"
                      >
                        {savingAutoVerify ? 'Saving Gateway...' : 'Save Gmail, Razorpay & Auto-Verify Settings'}
                      </button>
                    </form>

                    {/* Recent Verified Bank Credits Log */}
                    <div className="p-4 rounded-2xl bg-[#0B0918] border border-white/10 space-y-2">
                      <p className="text-xs font-bold text-white">
                        Verified Bank Credit Feed ({data.autoVerifyStatus?.recentBankCredits?.length || 0})
                      </p>
                      {!data.autoVerifyStatus?.recentBankCredits?.length ? (
                        <p className="text-[11px] text-slate-400">
                          No incoming bank credit alerts logged yet.
                        </p>
                      ) : (
                        <div className="space-y-1.5 max-h-40 overflow-y-auto pr-1">
                          {data.autoVerifyStatus.recentBankCredits.map((c) => (
                            <div
                              key={c.id}
                              className="p-2 rounded-xl bg-[#131026] border border-white/5 flex items-center justify-between gap-2 text-[11px]"
                            >
                              <div className="min-w-0">
                                <p className="font-mono text-sky-300 truncate">
                                  UTR {c.utr_reference} · ₹{c.amount_inr}
                                </p>
                                <p className="text-[10px] text-slate-400 truncate">
                                  {c.source} · {formatRelativeTime(c.received_at)}
                                </p>
                              </div>
                              <span
                                className={`px-2 py-0.5 rounded text-[10px] font-semibold shrink-0 ${
                                  c.redeemed_at
                                    ? 'bg-emerald-500/20 text-emerald-300'
                                    : 'bg-sky-500/20 text-sky-200'
                                }`}
                              >
                                {c.redeemed_at ? 'Auto-Approved' : 'Ready to Match'}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </div>

              {/* Pending Paytm QR Payment Requests Requiring Real Bank Credit Verification */}
              <div className="rounded-3xl bg-[#131026] border border-amber-400/30 p-5 sm:p-6 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="font-display text-lg font-bold text-white flex items-center gap-2">
                      <IndianRupee className="w-5 h-5 text-amber-300" />
                      Pending Paytm Payment Verification Requests ({pendingManualRequests.length})
                    </h3>
                    <p className="text-xs text-slate-300 mt-0.5">
                      Verify the UTR &amp; exact ₹ amount inside your Paytm or Sarva Haryana Gramin Bank app before clicking Approve.
                    </p>
                  </div>
                </div>

                {pendingManualRequests.length === 0 ? (
                  <p className="text-xs text-slate-400 py-3">
                    No pending Paytm QR verification requests right now. New user submissions will appear here immediately.
                  </p>
                ) : (
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                    {pendingManualRequests.map((tx) => {
                      const amtInr = tx.submitted_amount_inr || Math.round(tx.amount_paise / 100);
                      const matchedPlan = (data.subscriptionPlans || []).find(
                        (p) => p.id === tx.plan_id || p.priceInr === amtInr
                      );
                      const planDisplay = matchedPlan
                        ? `${matchedPlan.name} (${matchedPlan.durationDays} Days)`
                        : tx.plan_id || tx.purpose;
                      const checkedBank = Boolean(bankVerifiedByTx[tx.id]);
                      const isBusy = processingTxnId === tx.id;
                      const inlineErr = decisionErrorByTx[tx.id];

                      return (
                        <div
                          key={tx.id}
                          className="rounded-2xl bg-[#0B0918] border border-white/10 p-4 space-y-3"
                        >
                          <div className="flex items-start justify-between gap-3">
                            <div>
                              <p className="text-sm font-bold text-white">
                                {tx.display_name}{' '}
                                <span className="text-xs font-normal text-slate-400">
                                  (@{tx.username})
                                </span>
                              </p>
                              <p className="text-[11px] text-slate-400">
                                {tx.email || 'No email'} · {formatRelativeTime(tx.created_at)}
                              </p>
                            </div>
                            <span className="px-2.5 py-1 rounded-lg bg-amber-500/20 border border-amber-400/30 text-[11px] font-bold text-amber-200 tabular-nums text-right">
                              ₹{amtInr} · {planDisplay}
                            </span>
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs p-3 rounded-xl bg-[#141028] border border-white/10">
                            <div>
                              <span className="block text-[10px] text-slate-400">UTR / Reference ID</span>
                              <span className="font-mono font-bold text-sky-300 select-all">
                                {tx.utr_reference || tx.order_id}
                              </span>
                            </div>
                            <div>
                              <span className="block text-[10px] text-slate-400">Payer UPI ID</span>
                              <span className="text-slate-200">
                                {tx.payer_upi_id || 'Not provided'}
                              </span>
                            </div>
                          </div>

                          {tx.screenshot_url ? (
                            <div className="flex items-center justify-between gap-3 p-2.5 rounded-xl bg-[#141028] border border-white/10">
                              <div className="flex items-center gap-2.5 min-w-0">
                                <img
                                  src={tx.screenshot_url}
                                  alt={`Payment proof for UTR ${tx.utr_reference || tx.id}`}
                                  className="w-12 h-12 rounded-lg object-cover border border-white/15 shrink-0"
                                />
                                <div className="text-xs min-w-0">
                                  <p className="font-semibold text-white">Optional Screenshot Attached</p>
                                  <p className="text-[11px] text-slate-400 truncate">Inspect proof image before accepting</p>
                                </div>
                              </div>
                              <button
                                type="button"
                                onClick={() => setPreviewScreenshotUrl(tx.screenshot_url || null)}
                                className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-[11px] font-semibold text-sky-200 shrink-0"
                              >
                                View Image
                              </button>
                            </div>
                          ) : (
                            <p className="text-[11px] text-slate-400 italic">
                              No screenshot attached (verify using UTR in Paytm / bank statement).
                            </p>
                          )}

                          <label className="flex items-start gap-2.5 p-2.5 rounded-xl bg-emerald-500/10 border border-emerald-400/25 text-xs text-emerald-100 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={checkedBank}
                              onChange={(e) => {
                                const checked = e.target.checked;
                                setBankVerifiedByTx((prev) => ({
                                  ...prev,
                                  [tx.id]: checked,
                                }));
                                if (checked) {
                                  setDecisionErrorByTx((prev) => {
                                    const next = { ...prev };
                                    delete next[tx.id];
                                    return next;
                                  });
                                }
                              }}
                              className="mt-0.5 rounded accent-emerald-500"
                            />
                            <span>
                              I checked my Paytm / Sarva Haryana Gramin Bank account and confirmed real credit of{' '}
                              <strong>₹{amtInr}</strong> for UTR{' '}
                              <strong className="font-mono">{tx.utr_reference || tx.order_id}</strong> ({planDisplay}).
                            </span>
                          </label>

                          {inlineErr && (
                            <p className="text-[11px] text-rose-300 bg-rose-500/10 border border-rose-400/30 rounded-xl px-3 py-2">
                              {inlineErr}
                            </p>
                          )}

                          <input
                            type="text"
                            value={decisionNoteByTx[tx.id] || ''}
                            onChange={(e) =>
                              setDecisionNoteByTx((prev) => ({
                                ...prev,
                                [tx.id]: e.target.value,
                              }))
                            }
                            placeholder="Optional verification / rejection note..."
                            aria-label={`Verification note for ${tx.username}`}
                            className="w-full h-9 px-3 rounded-xl bg-[#141028] border border-white/10 text-xs text-white placeholder:text-slate-500"
                          />

                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handlePaymentDecision(tx.id, 'approve')}
                              className={`flex-1 min-h-[40px] px-3 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors ${
                                checkedBank
                                  ? 'bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold'
                                  : 'bg-emerald-500/20 text-emerald-200/90 border border-emerald-400/30'
                              }`}
                            >
                              <CheckCircle2 className="w-4 h-4" />
                              {isBusy ? 'Activating...' : 'Accept & Activate Plan'}
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handlePaymentDecision(tx.id, 'reject')}
                              className="min-h-[40px] px-4 rounded-xl bg-rose-500/20 hover:bg-rose-500/30 border border-rose-400/25 text-xs font-semibold text-rose-200 flex items-center justify-center gap-1.5"
                            >
                              <XCircle className="w-4 h-4" /> Reject
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Owner Official Paytm QR Preview & Settings */}
              <form
                onSubmit={handleSavePaymentSettings}
                className="rounded-3xl bg-[#131026] border border-white/10 p-6 grid grid-cols-1 lg:grid-cols-[240px_1fr] gap-6 items-start"
              >
                <div className="flex flex-col items-center gap-3 p-4 rounded-2xl bg-[#0B0918] border border-white/10">
                  <img
                    src={qrImageUrl || '/assets/payments/paytm_qr_square.jpg'}
                    alt="Official Paytm Payment QR Code"
                    className="w-48 h-60 object-contain rounded-xl bg-white p-1.5"
                  />

                  <label className="w-full min-h-[38px] px-3 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-semibold text-white flex items-center justify-center gap-1.5 cursor-pointer">
                    <Upload className="w-3.5 h-3.5" />
                    Replace QR Image
                    <input
                      type="file"
                      accept="image/*"
                      onChange={handleQrImageUpload}
                      className="sr-only"
                    />
                  </label>
                  <div className="w-full grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => setQrImageUrl('/assets/payments/paytm_qr_square.jpg')}
                      className={`h-8 rounded-lg text-[11px] font-medium border ${
                        qrImageUrl === '/assets/payments/paytm_qr_square.jpg' || !qrImageUrl
                          ? 'bg-sky-500/20 border-sky-400/50 text-sky-100'
                          : 'bg-white/5 border-white/10 text-slate-300 hover:text-white'
                      }`}
                    >
                      Use Square QR
                    </button>
                    <button
                      type="button"
                      onClick={() => setQrImageUrl('/assets/payments/paytm_qr_full.jpg')}
                      className={`h-8 rounded-lg text-[11px] font-medium border ${
                        qrImageUrl === '/assets/payments/paytm_qr_full.jpg'
                          ? 'bg-sky-500/20 border-sky-400/50 text-sky-100'
                          : 'bg-white/5 border-white/10 text-slate-300 hover:text-white'
                      }`}
                    >
                      Use Full Card
                    </button>
                  </div>
                </div>

                <div className="space-y-4">
                  <div>
                    <h3 className="font-display text-lg font-bold text-white">
                      Custom UPI Gateway Setup (FamPay QR / Paytm QR)
                    </h3>
                    <p className="text-xs text-slate-400">
                      Upload your FamPay QR or Paytm QR image and enter your <code className="text-sky-300">@fam</code> / UPI ID (current: {upiId || 'sudip0007@ptyes'}). Buyers get a direct &quot;Pay in FamPay / UPI App&quot; button plus QR scan &amp; auto-UTR verify!
                    </p>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="owner-upi-id" className="block text-xs text-slate-300 mb-1">
                        Official FamPay / Paytm UPI ID
                      </label>
                      <input
                        id="owner-upi-id"
                        type="text"
                        value={upiId}
                        onChange={(e) => setUpiId(e.target.value)}
                        placeholder="e.g. yourname@fam or sudip0007@ptyes"
                        className="w-full h-11 px-3.5 rounded-xl bg-[#0B0918] border border-white/10 text-sm text-white"
                      />
                    </div>
                    <div>
                      <label htmlFor="owner-payee-name" className="block text-xs text-slate-300 mb-1">
                        Display Payee Name
                      </label>
                      <input
                        id="owner-payee-name"
                        type="text"
                        value={payeeName}
                        onChange={(e) => setPayeeName(e.target.value)}
                        placeholder="Sudip Dutta"
                        className="w-full h-11 px-3.5 rounded-xl bg-[#0B0918] border border-white/10 text-sm text-white"
                      />
                    </div>
                  </div>

                  <div>
                    <label htmlFor="owner-pay-instr" className="block text-xs text-slate-300 mb-1">
                      Payment Instructions Shown to Buyers
                    </label>
                    <input
                      id="owner-pay-instr"
                      type="text"
                      value={qrInstructions}
                      onChange={(e) => setQrInstructions(e.target.value)}
                      className="w-full h-11 px-3.5 rounded-xl bg-[#0B0918] border border-white/10 text-xs text-white"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={savingQr}
                    className="h-11 px-6 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-xs font-semibold text-white"
                  >
                    {savingQr ? 'Saving...' : 'Save Payment Settings'}
                  </button>
                </div>
              </form>

              {/* Complete Payment Ledger & History */}
              <div className="rounded-3xl bg-[#131026] border border-white/10 p-5 overflow-x-auto space-y-3">
                <h3 className="font-display text-base font-bold text-white">
                  All Payment Transactions History
                </h3>
                {data.transactions.length === 0 ? (
                  <p className="text-xs text-slate-400">No verified or pending payment records yet.</p>
                ) : (
                  <table className="w-full text-left text-xs">
                    <thead className="text-slate-400 border-b border-white/10">
                      <tr>
                        <th className="py-2 pr-4">Member</th>
                        <th className="py-2 pr-4">UTR / Order</th>
                        <th className="py-2 pr-4">Plan</th>
                        <th className="py-2 pr-4">Amount</th>
                        <th className="py-2 pr-4">Status &amp; Note</th>
                        <th className="py-2 pr-4">Time</th>
                        <th className="py-2">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/5">
                      {data.transactions.map((tx) => {
                        const pendingRow = isPendingManualRequest(tx);
                        const rowChecked = Boolean(bankVerifiedByTx[tx.id]);
                        return (
                          <tr key={tx.id}>
                            <td className="py-2.5 pr-4">
                              <p className="text-white font-medium">{tx.display_name}</p>
                              <p className="text-[11px] text-slate-400">@{tx.username}</p>
                            </td>
                            <td className="py-2.5 pr-4 font-mono">
                              <p className="text-violet-300">{tx.utr_reference || tx.order_id}</p>
                              {tx.payer_upi_id && (
                                <p className="text-[11px] text-slate-400">{tx.payer_upi_id}</p>
                              )}
                            </td>
                            <td className="py-2.5 pr-4 text-slate-300">{tx.plan_id || tx.purpose}</td>
                            <td className="py-2.5 pr-4 font-mono tabular-nums">
                              ₹{tx.submitted_amount_inr || (tx.amount_paise / 100).toFixed(0)}
                            </td>
                            <td className="py-2.5 pr-4">
                              <span
                                className={`inline-flex px-2 py-0.5 rounded-md text-[10px] font-semibold ${
                                  tx.status === 'verified'
                                    ? 'bg-emerald-500/15 text-emerald-300'
                                    : pendingRow
                                      ? 'bg-amber-500/15 text-amber-300'
                                      : 'bg-rose-500/15 text-rose-300'
                                }`}
                              >
                                {tx.status}
                              </span>
                              {tx.owner_note && (
                                <p className="text-[10px] text-slate-400 mt-0.5">{tx.owner_note}</p>
                              )}
                            </td>
                            <td className="py-2.5 pr-4 text-slate-400">
                              {formatRelativeTime(tx.created_at)}
                            </td>
                            <td className="py-2.5">
                              {pendingRow ? (
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <label className="inline-flex items-center gap-1 text-[10px] text-emerald-200 cursor-pointer">
                                    <input
                                      type="checkbox"
                                      checked={rowChecked}
                                      onChange={(e) =>
                                        setBankVerifiedByTx((prev) => ({
                                          ...prev,
                                          [tx.id]: e.target.checked,
                                        }))
                                      }
                                      className="accent-emerald-500"
                                    />
                                    Credited
                                  </label>
                                  <button
                                    type="button"
                                    disabled={processingTxnId === tx.id}
                                    onClick={() => handlePaymentDecision(tx.id, 'approve')}
                                    className="px-2.5 py-1 rounded-lg bg-emerald-500/25 hover:bg-emerald-500/35 text-emerald-200 font-semibold text-[11px]"
                                  >
                                    Accept
                                  </button>
                                  <button
                                    type="button"
                                    disabled={processingTxnId === tx.id}
                                    onClick={() => handlePaymentDecision(tx.id, 'reject')}
                                    className="px-2.5 py-1 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 text-rose-200 font-semibold text-[11px]"
                                  >
                                    Reject
                                  </button>
                                </div>
                              ) : (
                                <span className="text-[11px] text-slate-500">—</span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                )}
              </div>
            </div>
          )}

          {/* Standalone Email & Cloud HTTPS OTP Delivery Configuration & Live Test */}
          {section === 'email' && (
            <>
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <form
                onSubmit={handleSaveEmailSettings}
                className="rounded-3xl bg-[#131026] border border-white/10 p-6 space-y-4"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h3 className="font-display text-lg font-bold text-white flex items-center gap-2">
                      <Mail className="w-5 h-5 text-pink-400" />
                      Email OTP Delivery (Render &amp; Cloud Ready)
                    </h3>
                    <p className="text-xs text-slate-400 mt-1">
                      Render Free Tier blocks SMTP ports 465/587 (<code className="text-slate-300">Connection timeout</code>). Use <strong>Brevo HTTPS API</strong> (free 300 emails/day, no domain needed) or <strong>Gmail HTTPS Relay</strong> so every new user receives 6-digit OTPs reliably over HTTPS port 443.
                    </p>
                  </div>
                  <span
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold shrink-0 ${
                      data.emailSettings?.externalOtpReady
                        ? 'bg-emerald-500/20 text-emerald-300'
                        : data.emailSettings?.sandboxOnly
                          ? 'bg-amber-500/20 text-amber-200'
                          : 'bg-violet-500/20 text-violet-200'
                    }`}
                  >
                    {data.emailSettings?.externalOtpReady
                      ? 'External OTP Active'
                      : data.emailSettings?.sandboxOnly
                        ? 'Resend Sandbox Only'
                        : 'Direct Signup Active'}
                  </span>
                </div>

                {emailSaveFeedback && (
                  <div
                    className={`p-3.5 rounded-2xl border text-xs flex items-start gap-2 ${
                      emailSaveFeedback.type === 'success'
                        ? 'bg-emerald-500/10 border-emerald-400/30 text-emerald-200'
                        : 'bg-rose-500/10 border-rose-400/30 text-rose-200'
                    }`}
                  >
                    {emailSaveFeedback.type === 'success' ? (
                      <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                    ) : (
                      <XCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    )}
                    <span>{emailSaveFeedback.text}</span>
                  </div>
                )}

                {data.emailSettings?.sandboxOnly && (
                  <div className="p-3.5 rounded-2xl bg-amber-500/10 border border-amber-400/30 text-xs text-amber-100 leading-relaxed flex items-start gap-2.5">
                    <AlertTriangle className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
                    <div className="space-y-1">
                      <p className="font-semibold text-amber-200">
                        Why New Users Were Not Getting OTPs (Resend Sandbox Active)
                      </p>
                      <p className="text-[11px] text-amber-100/90">
                        Resend without a verified domain uses <code className="text-white">onboarding@resend.dev</code>, which Resend allows ONLY for your own email (<code className="text-white">gtsudip937@gmail.com</code>). New users can sign up directly right now, and saving <strong>Brevo Free API Key</strong> or <strong>Gmail HTTPS Relay</strong> below enables real 6-digit OTPs for every user on Render!
                      </p>
                    </div>
                  </div>
                )}

                {data.emailSettings?.configured || data.emailSettings?.savedInOwnerPanel ? (
                  <div className="p-3.5 rounded-2xl bg-emerald-500/10 border border-emerald-400/30 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="space-y-0.5">
                      <p className="font-semibold text-emerald-200 flex items-center gap-1.5">
                        <CheckCircle2 className="w-4 h-4" />
                        {data.emailSettings.provider === 'brevo'
                          ? `Brevo HTTPS API Active (${data.emailSettings.brevoSenderEmail})`
                          : data.emailSettings.provider === 'webhook'
                            ? 'Gmail HTTPS Relay Webhook Active'
                            : data.emailSettings.savedSmtpInOwnerPanel
                              ? `Custom SMTP Active (${data.emailSettings.smtpHost})`
                              : data.emailSettings.hasResendApiKey
                                ? data.emailSettings.sandboxOnly
                                  ? 'Resend API Active (Owner Email Sandbox Only)'
                                  : `Resend API Active (${data.emailSettings.resendFrom})`
                                : 'Email OTP Active & Ready'}
                      </p>
                      <p className="text-[11px] text-emerald-100/80">
                        Sender:{' '}
                        {data.emailSettings.provider === 'brevo'
                          ? data.emailSettings.brevoSenderEmail
                          : data.emailSettings.provider === 'resend' && data.emailSettings.resendFrom
                            ? data.emailSettings.resendFrom
                            : data.emailSettings.smtpUser || data.emailSettings.gmailUser || 'Configured'}
                        {data.emailSettings.savedAt ? ` · Updated ${formatRelativeTime(data.emailSettings.savedAt)}` : ''}
                      </p>
                    </div>
                    {data.emailSettings.savedInOwnerPanel && (
                      <button
                        type="button"
                        disabled={clearingEmailCfg}
                        onClick={handleClearEmailSettings}
                        className="px-3 py-1.5 rounded-xl bg-rose-500/20 hover:bg-rose-500/30 text-xs font-medium text-rose-200 disabled:opacity-50"
                      >
                        {clearingEmailCfg ? 'Removing...' : 'Remove Credentials'}
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="p-3.5 rounded-2xl bg-violet-500/10 border border-violet-400/25 text-xs text-slate-200 leading-relaxed">
                    <strong>Direct Account Mode Active:</strong> Users can create VIBE TRIBE accounts immediately with Username, Email &amp; Password. Add Brevo HTTPS API or Gmail HTTPS Relay below to enable mandatory 6-digit OTP verification for all signups.
                  </div>
                )}

                {/* Simple Step 1: Brevo Free HTTPS API (Works 100% on Render, Sends OTP to Any Gmail) */}
                <div className="p-4 rounded-2xl bg-[#0B0918] border border-emerald-400/25 space-y-3">
                  <div>
                    <p className="text-xs font-bold text-emerald-200">
                      Simple Gmail OTP Setup (Brevo Free — Works on Render)
                    </p>
                    <p className="text-[11px] text-slate-400 mt-0.5">
                      Free account at <strong className="text-slate-200">brevo.com</strong> → verify your Gmail (<code className="text-slate-300">gtsudip937@gmail.com</code>) → copy API key (<code className="text-slate-300">xkeysib-...</code>). Har naye user ke Gmail par Sign Up &amp; Forgot Password OTP jayega.
                    </p>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="owner-brevo-sender" className="block text-xs text-slate-300 mb-1">
                        Your Gmail Address
                      </label>
                      <input
                        id="owner-brevo-sender"
                        type="email"
                        value={brevoSenderEmail}
                        onChange={(e) => setBrevoSenderEmail(e.target.value)}
                        placeholder="gtsudip937@gmail.com"
                        className="w-full h-11 px-3.5 rounded-xl bg-[#131026] border border-white/10 text-sm text-white placeholder:text-slate-500"
                      />
                    </div>
                    <div>
                      <label htmlFor="owner-brevo-key" className="block text-xs text-slate-300 mb-1">
                        Brevo API Key (xkeysib-...)
                      </label>
                      <input
                        id="owner-brevo-key"
                        type="password"
                        value={brevoApiKey}
                        onChange={(e) => setBrevoApiKey(e.target.value)}
                        placeholder={data.emailSettings?.hasBrevoApiKey ? 'Brevo API key saved' : 'xkeysib-...'}
                        className="w-full h-11 px-3.5 rounded-xl bg-[#131026] border border-white/10 text-xs text-white font-mono"
                      />
                    </div>
                  </div>
                </div>

                <div>
                  <button
                    type="button"
                    onClick={() => setShowOtherEmailMethods((s) => !s)}
                    className="text-xs text-violet-300 hover:text-white underline underline-offset-2"
                  >
                    {showOtherEmailMethods
                      ? 'Hide Other Methods (Apps Script / Custom SMTP / Resend)'
                      : 'Other Methods (Google Apps Script / Custom Domain SMTP / Resend)'}
                  </button>
                </div>

                {showOtherEmailMethods && (
                  <div className="space-y-4">
                    {/* Option 2: Gmail HTTPS Relay via Google Apps Script */}
                    <div className="p-4 rounded-2xl bg-[#0B0918] border border-violet-400/25 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <p className="text-xs font-bold text-violet-200">
                            Google Apps Script HTTPS Relay (100% Free Gmail Direct)
                          </p>
                          <p className="text-[11px] text-slate-400 mt-0.5">
                            Sends directly from your Gmail over HTTPS port 443 (bypasses Render SMTP block completely).
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => setShowWebhookSnippet((s) => !s)}
                          className="px-2.5 py-1 rounded-lg bg-violet-500/20 hover:bg-violet-500/30 text-[11px] font-semibold text-violet-200"
                        >
                          {showWebhookSnippet ? 'Hide Script' : 'Show Setup Script'}
                        </button>
                      </div>

                      {showWebhookSnippet && (
                        <div className="p-3 rounded-xl bg-[#131026] border border-white/10 space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[11px] text-slate-300">
                              Paste at script.google.com → Deploy → Web app (Execute as: Me, Access: Anyone)
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                const code = `function doPost(e) {\n  var data = JSON.parse(e.postData.contents);\n  MailApp.sendEmail({ to: data.to, subject: data.subject, body: data.text, htmlBody: data.html, name: 'VIBE TRIBE' });\n  return ContentService.createTextOutput(JSON.stringify({ ok: true })).setMimeType(ContentService.MimeType.JSON);\n}`;
                                navigator.clipboard?.writeText(code);
                                setCopiedWebhookSnippet(true);
                                setTimeout(() => setCopiedWebhookSnippet(false), 2000);
                              }}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white/10 hover:bg-white/15 text-[11px] text-white shrink-0"
                            >
                              {copiedWebhookSnippet ? <Check className="w-3.5 h-3.5 text-emerald-300" /> : <Copy className="w-3.5 h-3.5" />}
                              {copiedWebhookSnippet ? 'Copied' : 'Copy Code'}
                            </button>
                          </div>
                          <pre className="text-[10px] leading-relaxed text-violet-200 font-mono overflow-x-auto whitespace-pre-wrap">{`function doPost(e) {
  var data = JSON.parse(e.postData.contents);
  MailApp.sendEmail({ to: data.to, subject: data.subject, body: data.text, htmlBody: data.html, name: 'VIBE TRIBE' });
  return ContentService.createTextOutput(JSON.stringify({ ok: true })).setMimeType(ContentService.MimeType.JSON);
}`}</pre>
                        </div>
                      )}

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <div className="sm:col-span-2">
                          <label htmlFor="owner-webhook-url" className="block text-xs text-slate-300 mb-1">
                            Google Apps Script Web App URL
                          </label>
                          <input
                            id="owner-webhook-url"
                            type="url"
                            value={webhookUrl}
                            onChange={(e) => setWebhookUrl(e.target.value)}
                            placeholder="https://script.google.com/macros/s/.../exec"
                            className="w-full h-11 px-3.5 rounded-xl bg-[#131026] border border-white/10 text-xs text-white placeholder:text-slate-500 font-mono"
                          />
                        </div>
                        <div>
                          <label htmlFor="owner-webhook-secret" className="block text-xs text-slate-300 mb-1">
                            Relay Secret (Optional)
                          </label>
                          <input
                            id="owner-webhook-secret"
                            type="password"
                            value={webhookSecret}
                            onChange={(e) => setWebhookSecret(e.target.value)}
                            placeholder={data.emailSettings?.hasWebhookSecret ? 'Secret saved' : 'Optional token'}
                            className="w-full h-11 px-3.5 rounded-xl bg-[#131026] border border-white/10 text-xs text-white font-mono"
                          />
                        </div>
                      </div>
                    </div>

                    {/* Option 3: Resend + Custom Domain Sender */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label htmlFor="owner-resend-key" className="block text-xs text-slate-300 mb-1">
                          Resend API Key (Needs Custom Domain for Users)
                        </label>
                        <input
                          id="owner-resend-key"
                          type="password"
                          value={resendApiKey}
                          onChange={(e) => setResendApiKey(e.target.value)}
                          placeholder={data.emailSettings?.hasResendApiKey ? 'Resend key saved' : 're_... (optional)'}
                          className="w-full h-11 px-3.5 rounded-xl bg-[#0B0918] border border-white/10 text-xs text-white font-mono"
                        />
                      </div>
                      <div>
                        <label htmlFor="owner-resend-from" className="block text-xs text-slate-300 mb-1">
                          Verified Resend Sender (Optional Custom Domain)
                        </label>
                        <input
                          id="owner-resend-from"
                          type="text"
                          value={resendFrom}
                          onChange={(e) => setResendFrom(e.target.value)}
                          placeholder="VIBE TRIBE <otp@vibetribeofficial.in>"
                          className="w-full h-11 px-3.5 rounded-xl bg-[#0B0918] border border-white/10 text-xs text-white placeholder:text-slate-500"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div className="sm:col-span-2">
                        <label htmlFor="owner-smtp-host" className="block text-xs text-slate-300 mb-1">
                          Custom Domain SMTP Host (VPS / Paid Hosting Only)
                        </label>
                        <input
                          id="owner-smtp-host"
                          type="text"
                          value={smtpHost}
                          onChange={(e) => setSmtpHost(e.target.value)}
                          placeholder="smtp.hostinger.com / mail.vibetribeofficial.in"
                          className="w-full h-11 px-3.5 rounded-xl bg-[#0B0918] border border-white/10 text-sm text-white placeholder:text-slate-500"
                        />
                      </div>
                      <div>
                        <label htmlFor="owner-smtp-port" className="block text-xs text-slate-300 mb-1">
                          SMTP Port
                        </label>
                        <input
                          id="owner-smtp-port"
                          type="number"
                          min={1}
                          max={65535}
                          value={smtpPort}
                          onChange={(e) => setSmtpPort(e.target.value)}
                          placeholder="465"
                          className="w-full h-11 px-3.5 rounded-xl bg-[#0B0918] border border-white/10 text-sm text-white font-mono"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label htmlFor="owner-smtp-user" className="block text-xs text-slate-300 mb-1">
                          SMTP Username / Sender Email
                        </label>
                        <input
                          id="owner-smtp-user"
                          type="text"
                          value={smtpUser}
                          onChange={(e) => setSmtpUser(e.target.value)}
                          placeholder="noreply@vibetribeofficial.in"
                          className="w-full h-11 px-3.5 rounded-xl bg-[#0B0918] border border-white/10 text-sm text-white placeholder:text-slate-500"
                        />
                      </div>
                      <div>
                        <label htmlFor="owner-smtp-pass" className="block text-xs text-slate-300 mb-1">
                          SMTP Password
                        </label>
                        <div className="relative">
                          <input
                            id="owner-smtp-pass"
                            type={showSmtpPass ? 'text' : 'password'}
                            value={smtpPass}
                            onChange={(e) => setSmtpPass(e.target.value)}
                            placeholder={data.emailSettings?.hasSmtpPass ? 'Saved (enter new to replace)' : 'SMTP password'}
                            className="w-full h-11 pl-3.5 pr-11 rounded-xl bg-[#0B0918] border border-white/10 text-sm text-white"
                          />
                          <button
                            type="button"
                            onClick={() => setShowSmtpPass((s) => !s)}
                            aria-label={showSmtpPass ? 'Hide SMTP password' : 'Show SMTP password'}
                            className="absolute right-2 top-1/2 -translate-y-1/2 p-2 text-slate-400 hover:text-white"
                          >
                            {showSmtpPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                          </button>
                        </div>
                      </div>
                    </div>

                    <div className="pt-1">
                      <button
                        type="button"
                        onClick={() => setShowLegacyAppPass((s) => !s)}
                        className="text-[11px] text-slate-400 hover:text-violet-300 underline underline-offset-2"
                      >
                        {showLegacyAppPass
                          ? 'Hide 16-character Gmail App Password fields (blocked on Render Free Tier)'
                          : 'Optional: 16-character Gmail App Password (VPS / Local Server only)'}
                      </button>
                    </div>

                    {showLegacyAppPass && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3.5 rounded-2xl bg-[#0B0918] border border-white/10">
                        <div>
                          <label htmlFor="owner-gmail-user" className="block text-xs text-slate-300 mb-1">
                            Sender Email Address
                          </label>
                          <input
                            id="owner-gmail-user"
                            type="email"
                            value={gmailUser}
                            onChange={(e) => setGmailUser(e.target.value)}
                            placeholder="noreply@vibetribeofficial.in"
                            className="w-full h-11 px-3.5 rounded-xl bg-[#131026] border border-white/10 text-sm text-white"
                          />
                        </div>
                        <div>
                          <label htmlFor="owner-gmail-app-pass" className="block text-xs text-slate-300 mb-1">
                            16-Character App Password
                          </label>
                          <div className="relative">
                            <input
                              id="owner-gmail-app-pass"
                              type={showGmailAppPass ? 'text' : 'password'}
                              value={gmailAppPassword}
                              onChange={(e) => setGmailAppPassword(e.target.value)}
                              placeholder="abcd efgh ijkl mnop"
                              className="w-full h-11 pl-3.5 pr-11 rounded-xl bg-[#131026] border border-white/10 text-sm text-white font-mono"
                            />
                            <button
                              type="button"
                              onClick={() => setShowGmailAppPass((s) => !s)}
                              aria-label={showGmailAppPass ? 'Hide App Password' : 'Show App Password'}
                              className="absolute right-2 top-1/2 -translate-y-1/2 p-2 text-slate-400 hover:text-white"
                            >
                              {showGmailAppPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                            </button>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={savingEmailCfg}
                  className="h-11 px-6 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-xs font-semibold text-white disabled:opacity-50"
                >
                  {savingEmailCfg ? 'Verifying & Saving...' : 'Save & Enable Email OTP'}
                </button>
              </form>

              <form
                onSubmit={handleTestEmailOtp}
                className="rounded-3xl bg-[#131026] border border-white/10 p-6 space-y-4 self-start"
              >
                <div>
                  <h3 className="font-display text-lg font-bold text-white">Send Live Test OTP</h3>
                  <p className="text-xs text-slate-400 mt-1">
                    Verify immediately that real 6-digit OTP emails deliver through your configured SMTP or Resend sender.
                  </p>
                </div>

                {emailTestFeedback && (
                  <div
                    className={`p-3.5 rounded-2xl border text-xs flex items-start gap-2 ${
                      emailTestFeedback.type === 'success'
                        ? 'bg-emerald-500/10 border-emerald-400/30 text-emerald-200'
                        : 'bg-rose-500/10 border-rose-400/30 text-rose-200'
                    }`}
                  >
                    {emailTestFeedback.type === 'success' ? (
                      <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                    ) : (
                      <XCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    )}
                    <span>{emailTestFeedback.text}</span>
                  </div>
                )}

                <div>
                  <label htmlFor="test-otp-email" className="block text-xs text-slate-300 mb-1">
                    Recipient Email Address
                  </label>
                  <input
                    id="test-otp-email"
                    type="email"
                    required
                    value={testOtpEmail}
                    onChange={(e) => setTestOtpEmail(e.target.value)}
                    placeholder="you@vibetribeofficial.in"
                    className="w-full h-11 px-3.5 rounded-xl bg-[#0B0918] border border-white/10 text-sm text-white"
                  />
                </div>

                <button
                  type="submit"
                  disabled={testingEmailOtp || !data.emailSettings?.configured}
                  className="h-11 px-6 rounded-xl bg-white/10 hover:bg-white/15 disabled:opacity-45 text-xs font-semibold text-white"
                >
                  {testingEmailOtp ? 'Sending Test OTP...' : 'Send Test OTP Email'}
                </button>
              </form>
            </div>
            <OwnerSmsSettingsCard onNotify={onNotify} />
          </>
          )}

          {/* Owner Support Channel Links (WhatsApp, Instagram, Telegram) */}
          {section === 'support' && (
            <form
              onSubmit={handleSaveSupportSettings}
              className="rounded-3xl bg-[#131026] border border-white/10 p-6 space-y-5 max-w-3xl"
            >
              <div>
                <h3 className="font-display text-lg font-bold text-white flex items-center gap-2">
                  <Headphones className="w-5 h-5 text-pink-400" />
                  Support Channel Links (WhatsApp, Instagram &amp; Telegram)
                </h3>
                <p className="text-xs text-slate-400 mt-1">
                  Add or update your official WhatsApp number/link, Instagram handle/URL, and Telegram handle/URL anytime. Users see these inside the Support menu.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="sup-wa" className="block text-xs text-slate-300 mb-1">
                    WhatsApp Link or Phone Number
                  </label>
                  <input
                    id="sup-wa"
                    type="text"
                    value={whatsappUrl}
                    onChange={(e) => setWhatsappUrl(e.target.value)}
                    placeholder="+91 9876543210 or https://wa.me/91..."
                    className="w-full h-11 px-3.5 rounded-xl bg-[#0B0918] border border-white/10 text-sm text-white"
                  />
                </div>
                <div>
                  <label htmlFor="sup-ig" className="block text-xs text-slate-300 mb-1">
                    Instagram URL or @username
                  </label>
                  <input
                    id="sup-ig"
                    type="text"
                    value={instagramUrl}
                    onChange={(e) => setInstagramUrl(e.target.value)}
                    placeholder="@sudip.vibe or https://instagram.com/..."
                    className="w-full h-11 px-3.5 rounded-xl bg-[#0B0918] border border-white/10 text-sm text-white"
                  />
                </div>
                <div>
                  <label htmlFor="sup-tg" className="block text-xs text-slate-300 mb-1">
                    Telegram URL or @username
                  </label>
                  <input
                    id="sup-tg"
                    type="text"
                    value={telegramUrl}
                    onChange={(e) => setTelegramUrl(e.target.value)}
                    placeholder="@vibetribe_support or https://t.me/..."
                    className="w-full h-11 px-3.5 rounded-xl bg-[#0B0918] border border-white/10 text-sm text-white"
                  />
                </div>
                <div>
                  <label htmlFor="sup-email" className="block text-xs text-slate-300 mb-1">
                    Support Email
                  </label>
                  <input
                    id="sup-email"
                    type="email"
                    value={supportEmail}
                    onChange={(e) => setSupportEmail(e.target.value)}
                    placeholder="gtsudip937@gmail.com"
                    className="w-full h-11 px-3.5 rounded-xl bg-[#0B0918] border border-white/10 text-sm text-white"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="sup-note" className="block text-xs text-slate-300 mb-1">
                  Support Welcome Message
                </label>
                <input
                  id="sup-note"
                  type="text"
                  value={supportNote}
                  onChange={(e) => setSupportNote(e.target.value)}
                  placeholder="Need help with your account or payment? Contact us anytime."
                  className="w-full h-11 px-3.5 rounded-xl bg-[#0B0918] border border-white/10 text-xs text-white"
                />
              </div>

              <button
                type="submit"
                disabled={savingSupport}
                className="h-11 px-6 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-xs font-semibold text-white"
              >
                {savingSupport ? 'Saving Support Links...' : 'Save Support Links'}
              </button>
            </form>
          )}

          {/* Manage Communities, Premium Items & Posts */}
          {section === 'content' && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div className="rounded-3xl bg-[#131026] border border-white/10 p-5 space-y-5">
                <form onSubmit={handleCreateCommunity} className="space-y-3">
                  <h3 className="font-display text-base font-bold text-white">Create Community</h3>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={commName}
                      onChange={(e) => setCommName(e.target.value)}
                      placeholder="Community name"
                      className="flex-1 h-10 px-3 rounded-xl bg-[#0B0918] border border-white/10 text-xs text-white"
                    />
                    <input
                      type="text"
                      value={commCat}
                      onChange={(e) => setCommCat(e.target.value)}
                      placeholder="Category"
                      className="w-32 h-10 px-3 rounded-xl bg-[#0B0918] border border-white/10 text-xs text-white"
                    />
                    <button
                      type="submit"
                      className="h-10 px-3 rounded-xl bg-violet-600 text-xs font-semibold text-white flex items-center gap-1"
                    >
                      <Plus className="w-3.5 h-3.5" /> Add
                    </button>
                  </div>
                </form>

                <form onSubmit={handleCreatePremiumItem} className="space-y-3 pt-4 border-t border-white/10">
                  <h3 className="font-display text-base font-bold text-white">Add Premium Item</h3>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={premName}
                      onChange={(e) => setPremName(e.target.value)}
                      placeholder="Item name"
                      className="flex-1 h-10 px-3 rounded-xl bg-[#0B0918] border border-white/10 text-xs text-white"
                    />
                    <input
                      type="text"
                      value={premCat}
                      onChange={(e) => setPremCat(e.target.value)}
                      placeholder="Category"
                      className="w-32 h-10 px-3 rounded-xl bg-[#0B0918] border border-white/10 text-xs text-white"
                    />
                    <button
                      type="submit"
                      className="h-10 px-3 rounded-xl bg-pink-600 text-xs font-semibold text-white flex items-center gap-1"
                    >
                      <Plus className="w-3.5 h-3.5" /> Add
                    </button>
                  </div>
                </form>
              </div>

              <div className="rounded-3xl bg-[#131026] border border-white/10 p-5 space-y-5">
                {/* Promotion Reels Manager (Admin Always Active) */}
                <div
                  data-testid="owner-promo-reels-manager"
                  className="rounded-2xl bg-gradient-to-br from-amber-500/10 via-[#0B0918] to-pink-500/10 border border-amber-400/30 p-4 space-y-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="font-display text-sm font-bold text-white flex items-center gap-1.5">
                        <Megaphone className="w-4 h-4 text-amber-300" />
                        Promotion Reels Manager
                      </h3>
                      <p className="text-[11px] text-slate-400">
                        Admin is always active · Attach or edit product links on any Reel (users unlock at 1,000 followers)
                      </p>
                    </div>
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-500/15 border border-emerald-400/35 text-[10px] font-semibold text-emerald-200">
                      <ShieldCheck className="w-3 h-3" />
                      Admin Always Active
                    </span>
                  </div>

                  {(() => {
                    const reelItems = data.posts.filter(
                      (p) => Boolean(p.is_reel) || p.media_type === 'video'
                    );
                    if (reelItems.length === 0) {
                      return (
                        <p className="text-xs text-slate-400">
                          No Reels published yet. Upload a Reel in the Reels tab to attach a product link.
                        </p>
                      );
                    }
                    return (
                      <div className="space-y-2 max-h-72 overflow-y-auto">
                        {reelItems.map((reel) => {
                          const isEditing = editingPromoPostId === reel.id;
                          const hasPromo = Boolean(reel.is_promotion && reel.promo_url);
                          return (
                            <div
                              key={reel.id}
                              className="p-3 rounded-xl bg-[#0B0918]/90 border border-white/10 space-y-2.5 text-xs"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <div className="min-w-0 flex-1">
                                  <div className="flex items-center gap-1.5 flex-wrap">
                                    <span className="font-semibold text-white truncate">
                                      {reel.display_name}
                                    </span>
                                    {hasPromo && (
                                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-500/20 text-[10px] font-semibold text-amber-200">
                                        {reel.promo_label || 'Shop Product'}
                                      </span>
                                    )}
                                  </div>
                                  <p className="text-slate-400 truncate">
                                    {reel.caption || 'Video Reel'}
                                  </p>
                                  {hasPromo && reel.promo_url && (
                                    <a
                                      href={reel.promo_url}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="inline-flex items-center gap-1 text-[11px] text-amber-300 hover:text-amber-200 truncate max-w-full mt-0.5"
                                    >
                                      <ExternalLink className="w-3 h-3 shrink-0" />
                                      <span className="truncate">{reel.promo_url}</span>
                                    </a>
                                  )}
                                </div>

                                <div className="flex items-center gap-1.5 shrink-0">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      if (isEditing) {
                                        setEditingPromoPostId(null);
                                      } else {
                                        setEditingPromoPostId(reel.id);
                                        setOwnerPromoUrl(reel.promo_url || '');
                                        setOwnerPromoLabel(reel.promo_label || 'Shop Product');
                                      }
                                    }}
                                    className="px-2.5 py-1.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 text-amber-200 font-semibold whitespace-nowrap"
                                  >
                                    {isEditing ? 'Close' : hasPromo ? 'Edit Link' : 'Add Product Link'}
                                  </button>
                                  {hasPromo && !isEditing && (
                                    <button
                                      type="button"
                                      disabled={savingOwnerPromo}
                                      onClick={() => void handleSaveOwnerPromo(reel.id, false)}
                                      className="px-2 py-1.5 rounded-lg bg-rose-500/15 text-rose-200"
                                    >
                                      Remove
                                    </button>
                                  )}
                                </div>
                              </div>

                              {isEditing && (
                                <div className="pt-2 border-t border-white/10 space-y-2">
                                  <input
                                    type="url"
                                    value={ownerPromoUrl}
                                    onChange={(e) => setOwnerPromoUrl(e.target.value)}
                                    placeholder="https://amazon.in/dp/... or store link"
                                    className="w-full h-9 px-3 rounded-lg bg-[#131026] border border-white/15 text-xs text-white placeholder:text-slate-500"
                                  />
                                  <div className="flex flex-wrap gap-1.5">
                                    {PROMO_CTA_PRESETS.map((preset) => (
                                      <button
                                        key={preset}
                                        type="button"
                                        onClick={() => setOwnerPromoLabel(preset)}
                                        className={`px-2 py-1 rounded-md text-[10px] font-semibold ${
                                          sanitizePromoLabel(ownerPromoLabel) === preset
                                            ? 'bg-gradient-to-r from-amber-500 to-pink-500 text-white'
                                            : 'bg-white/5 text-slate-300'
                                        }`}
                                      >
                                        {preset}
                                      </button>
                                    ))}
                                  </div>
                                  <div className="flex items-center gap-2">
                                    <input
                                      type="text"
                                      value={ownerPromoLabel}
                                      onChange={(e) => setOwnerPromoLabel(e.target.value)}
                                      placeholder="Button text (e.g. Shop Product)"
                                      maxLength={36}
                                      className="flex-1 h-9 px-3 rounded-lg bg-[#131026] border border-white/15 text-xs text-white"
                                    />
                                    <button
                                      type="button"
                                      disabled={savingOwnerPromo}
                                      onClick={() => void handleSaveOwnerPromo(reel.id, true)}
                                      className="h-9 px-3.5 rounded-lg bg-gradient-to-r from-amber-500 to-pink-500 text-xs font-semibold text-white disabled:opacity-50"
                                    >
                                      {savingOwnerPromo ? 'Saving...' : 'Save Link'}
                                    </button>
                                  </div>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    );
                  })()}
                </div>

                <div className="space-y-3">
                  <h3 className="font-display text-base font-bold text-white">Content Moderation</h3>
                  <div className="space-y-2 max-h-56 overflow-y-auto">
                    {data.posts.map((p) => (
                      <div
                        key={p.id}
                        className="p-3 rounded-xl bg-[#0B0918] border border-white/5 flex items-center justify-between gap-2 text-xs"
                      >
                        <div className="min-w-0">
                          <p className="font-semibold text-white truncate">{p.display_name}</p>
                          <p className="text-slate-400 truncate">{p.caption}</p>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleRemovePost(p.id)}
                          aria-label={`Remove post ${p.id}`}
                          className="p-2 rounded-lg bg-rose-500/15 text-rose-200 shrink-0"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="pt-4 border-t border-white/10 space-y-3">
                  <h3 className="font-display text-base font-bold text-white">
                    User Meme Moderation ({data.userMemes?.length || 0})
                  </h3>
                  {!data.userMemes || data.userMemes.length === 0 ? (
                    <p className="text-xs text-slate-400">No user-uploaded memes waiting for review.</p>
                  ) : (
                    <div className="space-y-2 max-h-60 overflow-y-auto">
                      {data.userMemes.map((meme) => (
                        <div
                          key={meme.id}
                          className="p-3 rounded-xl bg-[#0B0918] border border-white/10 flex items-center justify-between gap-3 text-xs"
                        >
                          <div className="min-w-0 flex-1">
                            <p className="font-semibold text-white truncate">
                              {meme.title} · <span className="text-violet-300">{meme.category}</span>
                            </p>
                            <p className="text-[11px] text-slate-400 truncate">
                              by @{meme.authorUsername || 'user'} · Top: &ldquo;{meme.topText}&rdquo; · Status:{' '}
                              <span
                                className={
                                  meme.status === 'approved'
                                    ? 'text-emerald-300'
                                    : meme.status === 'rejected'
                                      ? 'text-rose-300'
                                      : 'text-amber-300'
                                }
                              >
                                {meme.status}
                              </span>
                            </p>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            {meme.status !== 'approved' && (
                              <button
                                type="button"
                                onClick={() => handleMemeDecision(meme.id, 'approve')}
                                className="px-2.5 py-1 rounded-lg bg-emerald-500/20 text-emerald-200 font-semibold"
                              >
                                Approve
                              </button>
                            )}
                            {meme.status !== 'rejected' && (
                              <button
                                type="button"
                                onClick={() => handleMemeDecision(meme.id, 'reject')}
                                className="px-2.5 py-1 rounded-lg bg-amber-500/20 text-amber-200 font-semibold"
                              >
                                Reject
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => handleMemeDecision(meme.id, 'delete')}
                              aria-label={`Delete meme ${meme.title}`}
                              className="p-1.5 rounded-lg bg-rose-500/15 text-rose-200"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* Standalone Custom Domain Server & Android APK Configuration */}
          {section === 'deploy' && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <form
                onSubmit={handleSaveServerConfig}
                className="rounded-3xl bg-[#131026] border border-white/10 p-6 space-y-4"
              >
                <div>
                  <h3 className="font-display text-lg font-bold text-white flex items-center gap-2">
                    <Server className="w-5 h-5 text-violet-400" />
                    Standalone Custom Domain &amp; APK Settings
                  </h3>
                  <p className="text-xs text-slate-400 mt-1">
                    Bind VIBE TRIBE to your own dedicated domain and configure Android Digital Asset Links for full-screen APK launch.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                  <div className="p-3 rounded-xl bg-[#0B0918] border border-white/10">
                    <span className="text-slate-400 block">Runtime Mode</span>
                    <strong className="text-white">{data.serverConfig?.nodeEnv || 'production'}</strong>
                  </div>
                  <div className="p-3 rounded-xl bg-[#0B0918] border border-white/10">
                    <span className="text-slate-400 block">Standalone Bundle</span>
                    <strong className={data.serverConfig?.distBuilt ? 'text-emerald-300' : 'text-amber-300'}>
                      {data.serverConfig?.distBuilt ? 'Built (dist/ ready)' : 'Run npm run build:standalone'}
                    </strong>
                  </div>
                  <div className="p-3 rounded-xl bg-[#0B0918] border border-white/10">
                    <span className="text-slate-400 block">Database Persistence</span>
                    <strong
                      className={
                        data.serverConfig?.persistence?.mode === 'postgresql-cloud' &&
                        data.serverConfig?.persistence?.connected
                          ? 'text-emerald-300'
                          : 'text-amber-300'
                      }
                    >
                      {data.serverConfig?.persistence?.mode === 'postgresql-cloud'
                        ? data.serverConfig?.persistence?.connected
                          ? 'PostgreSQL Cloud Sync'
                          : 'Postgres Reconnecting'
                        : 'Local SQLite Only'}
                    </strong>
                  </div>
                </div>

                <div>
                  <label htmlFor="owner-custom-domain" className="block text-xs text-slate-300 mb-1">
                    Custom Domain (without https://)
                  </label>
                  <input
                    id="owner-custom-domain"
                    type="text"
                    value={customDomainInput}
                    onChange={(e) => setCustomDomainInput(e.target.value)}
                    placeholder="vibetribeofficial.in"
                    className="w-full h-11 px-3.5 rounded-xl bg-[#0B0918] border border-white/10 text-sm text-white placeholder:text-slate-500"
                  />
                </div>

                <div>
                  <label htmlFor="owner-public-url" className="block text-xs text-slate-300 mb-1">
                    Full Public Website URL (HTTPS)
                  </label>
                  <input
                    id="owner-public-url"
                    type="url"
                    value={publicUrlInput}
                    onChange={(e) => setPublicUrlInput(e.target.value)}
                    placeholder="https://vibetribeofficial.in"
                    className="w-full h-11 px-3.5 rounded-xl bg-[#0B0918] border border-white/10 text-sm text-white placeholder:text-slate-500"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="owner-apk-pkg" className="block text-xs text-slate-300 mb-1">
                      Android APK Package ID
                    </label>
                    <input
                      id="owner-apk-pkg"
                      type="text"
                      value={androidPackageInput}
                      onChange={(e) => setAndroidPackageInput(e.target.value)}
                      placeholder="com.VibeTribeOfficial.app"
                      className="w-full h-11 px-3.5 rounded-xl bg-[#0B0918] border border-white/10 text-sm text-white font-mono"
                    />
                  </div>
                  <div>
                    <label htmlFor="owner-apk-sha" className="block text-xs text-slate-300 mb-1">
                      APK Signing SHA-256 Fingerprint
                    </label>
                    <input
                      id="owner-apk-sha"
                      type="text"
                      value={androidSha256Input}
                      onChange={(e) => setAndroidSha256Input(e.target.value)}
                      placeholder="AA:BB:CC:... (for TWA assetlinks)"
                      className="w-full h-11 px-3.5 rounded-xl bg-[#0B0918] border border-white/10 text-xs text-white font-mono placeholder:text-slate-500"
                    />
                  </div>
                </div>

                {/* Public Android APK Download Link (Works for everyone visiting /download-apk or website) */}
                <div className="p-4 rounded-2xl bg-[#0B0918] border border-emerald-400/25 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label htmlFor="owner-apk-download-url" className="text-xs font-bold text-emerald-200">
                      Public Android `.APK` Download Link (Google Drive / GitHub Release)
                    </label>
                    <button
                      type="button"
                      onClick={() => setApkDownloadUrlInput(GITHUB_DEFAULT_APK_RELEASE_URL)}
                      className="text-[11px] font-semibold text-violet-300 hover:text-white underline underline-offset-2"
                    >
                      Use GitHub Release APK Link
                    </button>
                  </div>
                  <input
                    id="owner-apk-download-url"
                    type="url"
                    value={apkDownloadUrlInput}
                    onChange={(e) => setApkDownloadUrlInput(e.target.value)}
                    placeholder="Paste Google Drive link or GitHub Releases VIBE-TRIBE.apk link"
                    className="w-full h-11 px-3.5 rounded-xl bg-[#131026] border border-white/10 text-xs text-white placeholder:text-slate-500"
                  />
                  <p className="text-[11px] text-slate-400 leading-relaxed">
                    Google Drive share links are auto-converted into instant 1-tap APK downloads. Once saved, everyone opening your website sees a <strong>Download APK</strong> button, and your permanent APK share link is:
                  </p>
                  <div className="flex items-center gap-2">
                    <code className="flex-1 px-3 py-2 rounded-lg bg-black/40 text-[11px] font-mono text-emerald-300 truncate">
                      {typeof window !== 'undefined' ? `${window.location.origin}/download-apk` : '/download-apk'}
                    </code>
                    <button
                      type="button"
                      onClick={async () => {
                        const apkLink = `${window.location.origin}/download-apk`;
                        try {
                          await navigator.clipboard.writeText(apkLink);
                          onNotify('APK share link copied!');
                        } catch {
                          onNotify(apkLink);
                        }
                      }}
                      className="h-9 px-3 rounded-lg bg-white/10 hover:bg-white/15 text-xs font-semibold text-white flex items-center gap-1 shrink-0"
                    >
                      <Copy className="w-3.5 h-3.5" />
                      Copy
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={savingServerCfg}
                  className="h-11 px-5 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-xs font-semibold text-white disabled:opacity-60"
                >
                  {savingServerCfg ? 'Saving...' : 'Save Domain & APK Settings'}
                </button>
              </form>

              {/* Safe Data Backup & Old Data Migration Card (Render -> Back4App / Neon / Supabase) */}
              <div className="rounded-3xl bg-[#131026] border border-emerald-400/25 p-6 space-y-4">
                <div>
                  <h3 className="font-display text-lg font-bold text-white flex items-center gap-2">
                    <Database className="w-5 h-5 text-emerald-400" />
                    Data Backup &amp; Old Data Migration
                  </h3>
                  <p className="text-xs text-slate-400 mt-1">
                    Shift all old users, posts, stories, chats, groups, payments &amp; owner settings safely into Back4App or download a complete 1-click `.db` backup.
                  </p>
                </div>

                {migrationBanner && (
                  <div
                    role="status"
                    className={`rounded-xl px-3.5 py-2.5 text-xs font-medium border ${
                      migrationBanner.type === 'ok'
                        ? 'bg-emerald-500/10 border-emerald-400/30 text-emerald-200'
                        : 'bg-rose-500/10 border-rose-400/30 text-rose-200'
                    }`}
                  >
                    {migrationBanner.text}
                  </div>
                )}

                <div className="flex flex-wrap gap-2.5">
                  <button
                    type="button"
                    onClick={handleExportBackupDb}
                    disabled={exportingBackup}
                    className="h-10 px-4 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-400/35 text-xs font-semibold text-emerald-100 flex items-center gap-1.5 disabled:opacity-60"
                  >
                    <Download className="w-3.5 h-3.5" />
                    {exportingBackup ? 'Preparing...' : 'Download Backup (.db)'}
                  </button>

                  <label className="h-10 px-4 rounded-xl bg-violet-500/15 hover:bg-violet-500/25 border border-violet-400/35 text-xs font-semibold text-violet-100 flex items-center gap-1.5 cursor-pointer">
                    <Upload className="w-3.5 h-3.5" />
                    <span>{importingBackup ? 'Restoring...' : 'Restore Old Backup (.db)'}</span>
                    <input
                      type="file"
                      accept=".db,.sqlite,.sqlite3"
                      className="sr-only"
                      disabled={importingBackup}
                      onChange={(e) => {
                        const f = e.target.files?.[0] || null;
                        e.target.value = '';
                        void handleImportBackupDb(f);
                      }}
                    />
                  </label>

                  <button
                    type="button"
                    onClick={handleSyncCloudNow}
                    disabled={syncingCloudDb || data.serverConfig?.persistence?.mode !== 'postgresql-cloud'}
                    className="h-10 px-4 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-xs font-semibold text-white flex items-center gap-1.5 disabled:opacity-50"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${syncingCloudDb ? 'animate-spin' : ''}`} />
                    {syncingCloudDb ? 'Syncing...' : 'Sync Now to Cloud DB'}
                  </button>
                </div>

                <div className="p-4 rounded-2xl bg-[#0B0918] border border-white/10 space-y-2.5">
                  <label htmlFor="owner-migrate-pg-url" className="block text-xs font-semibold text-slate-200">
                    1-Click Shift from Old Render / Neon / Supabase PostgreSQL URL
                  </label>
                  <input
                    id="owner-migrate-pg-url"
                    type="password"
                    value={migratePgUrl}
                    onChange={(e) => setMigratePgUrl(e.target.value)}
                    placeholder="postgresql://user:pass@host/dbname?sslmode=require"
                    className="w-full h-11 px-3.5 rounded-xl bg-[#131026] border border-white/10 text-xs text-white font-mono placeholder:text-slate-500"
                  />
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-[11px] text-slate-400">
                      Safely saves a rollback copy first, pulls all tables &amp; media blobs, then syncs to your active Cloud DB.
                    </p>
                    <button
                      type="button"
                      onClick={handleMigrateFromPostgres}
                      disabled={migratingPg}
                      className="h-9 px-4 rounded-xl bg-gradient-to-r from-[#10B981] to-[#06B6D4] text-xs font-semibold text-white disabled:opacity-60 shrink-0"
                    >
                      {migratingPg ? 'Migrating...' : 'Pull & Shift Old Data'}
                    </button>
                  </div>
                </div>
              </div>

              <div className="rounded-3xl bg-[#131026] border border-white/10 p-6 space-y-4">
                <h3 className="font-display text-lg font-bold text-white flex items-center gap-2">
                  <Smartphone className="w-5 h-5 text-pink-400" />
                  Independent Server &amp; Android APK Launch Kit
                </h3>
                <p className="text-xs text-slate-300 leading-relaxed">
                  Everything is prepared in your repository to run VIBE TRIBE 100% independently on your own Linux VPS / Docker host with your own domain, SSL certificate, auto-restart service, and native Android APK (`android-apk/`).
                </p>

                <div className="space-y-2.5 text-xs">
                  <div className="p-3.5 rounded-2xl bg-[#0B0918] border border-white/10 space-y-1.5">
                    <p className="font-semibold text-violet-200">1. Separate Custom-Domain VPS Auto-Setup</p>
                    <code className="block p-2 rounded-lg bg-black/50 text-[11px] font-mono text-emerald-300 break-all">
                      sudo bash deploy/setup-vps.sh {customDomainInput || 'vibetribeofficial.in'}
                    </code>
                    <p className="text-[11px] text-slate-400">
                      Or run via Docker Compose (`docker compose up -d --build`) / PM2 (`pm2 start ecosystem.config.cjs`). Persistent SQLite &amp; uploads stay in <span className="font-mono text-slate-200">{data.serverConfig?.dataDir || './data'}</span>.
                    </p>
                  </div>

                  <div className="p-3.5 rounded-2xl bg-[#0B0918] border border-white/10 space-y-1.5">
                    <p className="font-semibold text-pink-200">2. Compile Native Android `.apk` (`android-apk/`)</p>
                    <code className="block p-2 rounded-lg bg-black/50 text-[11px] font-mono text-emerald-300 break-all">
                      cd android-apk &amp;&amp; ./gradlew assembleDebug -PVIBE_TRIBE_URL={publicUrlInput || `https://${customDomainInput || 'vibetribeofficial.in'}`}
                    </code>
                    <p className="text-[11px] text-slate-400">
                      Or push to GitHub and trigger the included <span className="font-mono text-slate-200">Build VIBE TRIBE APK</span> Action to download a compiled `.apk` directly without installing Android Studio locally.
                    </p>
                  </div>

                  {onOpenPromoVideo && (
                    <div className="p-3.5 rounded-2xl bg-[#0B0918] border border-pink-400/25 flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <p className="font-semibold text-pink-200">3. Official Promo Video Studio (Reels &amp; Status)</p>
                        <p className="text-[11px] text-slate-400">
                          Watch or download a 1080×1920 VIBE TRIBE trailer video with your `/download-apk` link baked in.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={onOpenPromoVideo}
                        className="min-h-[40px] px-4 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-xs font-semibold text-white flex items-center gap-1.5 shrink-0"
                      >
                        <Film className="w-3.5 h-3.5" />
                        Open Promo Video
                      </button>
                    </div>
                  )}

                  {/* Uptodown Store Publish Kit: 3 App Screenshots + 1 Landscape 16:9 Promo Video */}
                  <div
                    data-testid="uptodown-media-kit"
                    className="p-4 rounded-2xl bg-[#0B0918] border border-cyan-400/25 space-y-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="font-semibold text-cyan-200">
                          4. Uptodown Store Media Kit (3 Screenshots + 1 Promo Video)
                        </p>
                        <p className="text-[11px] text-slate-400">
                          Uptodown-ready 1080×1920 app screenshots &amp; 1280×720 (16:9) H.264/AAC MP4 trailer for your store listing.
                        </p>
                      </div>
                      <a
                        href="/api/uptodown/asset/promo-video.mp4?download=1"
                        download="VIBE-TRIBE-Uptodown-Promo-16x9.mp4"
                        data-testid="uptodown-download-video-btn"
                        className="min-h-[38px] px-3.5 rounded-xl bg-gradient-to-r from-cyan-500 to-violet-600 text-[11px] font-bold text-white flex items-center gap-1.5 shrink-0"
                      >
                        <Download className="w-3.5 h-3.5" />
                        Download 16:9 Video (.MP4)
                      </a>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      {[
                        {
                          key: 'screen-1.png',
                          title: 'Screenshot 1 · Reels & 1990–2026 Songs',
                          dl: 'VIBE-TRIBE-Uptodown-Screenshot-1.png',
                        },
                        {
                          key: 'screen-2.png',
                          title: 'Screenshot 2 · Live Voice Notes & Chat',
                          dl: 'VIBE-TRIBE-Uptodown-Screenshot-2.png',
                        },
                        {
                          key: 'screen-3.png',
                          title: 'Screenshot 3 · 220+ Filters & OTA Sync',
                          dl: 'VIBE-TRIBE-Uptodown-Screenshot-3.png',
                        },
                      ].map((shot, idx) => (
                        <div
                          key={shot.key}
                          className="rounded-xl bg-[#131026] border border-white/10 p-2 flex flex-col gap-2"
                        >
                          <img
                            src={`/api/uptodown/asset/${shot.key}`}
                            alt={shot.title}
                            loading="lazy"
                            className="w-full aspect-[9/16] max-h-48 object-contain bg-black/40 rounded-lg border border-white/10"
                          />
                          <p className="text-[11px] font-medium text-slate-200 truncate" title={shot.title}>
                            {shot.title}
                          </p>
                          <a
                            href={`/api/uptodown/asset/${shot.key}?download=1`}
                            download={shot.dl}
                            data-testid={`uptodown-download-pic-${idx + 1}`}
                            className="min-h-[34px] px-2.5 rounded-lg bg-white/10 hover:bg-white/15 text-[11px] font-semibold text-white flex items-center justify-center gap-1.5"
                          >
                            <Download className="w-3 h-3" />
                            Save Pic {idx + 1} (PNG)
                          </a>
                        </div>
                      ))}
                    </div>

                    <div className="rounded-xl bg-[#131026] border border-white/10 p-2.5 space-y-2">
                      <div className="flex items-center justify-between text-[11px] text-slate-300">
                        <span className="font-semibold text-cyan-200">Landscape 16:9 Uptodown Feature Video (1280×720 · 28s)</span>
                        <span className="text-slate-400">H.264 MP4 + Voiceover</span>
                      </div>
                      <video
                        controls
                        playsInline
                        preload="metadata"
                        src="/api/uptodown/asset/promo-video.mp4#t=0.5"
                        className="w-full aspect-video max-h-56 rounded-lg bg-black object-contain"
                      />
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Admin Activity Log */}
          {section === 'logs' && (
            <div className="rounded-3xl bg-[#131026] border border-white/10 p-5 space-y-2">
              {data.logs.length === 0 ? (
                <p className="text-xs text-slate-400">No admin activity logged yet.</p>
              ) : (
                data.logs.map((log) => (
                  <div
                    key={log.id}
                    className="p-3 rounded-xl bg-[#0B0918] border border-white/5 flex items-center justify-between text-xs"
                  >
                    <div>
                      <span className="font-mono text-violet-300">{log.action}</span>
                      <span className="text-slate-300 ml-2">{log.details}</span>
                    </div>
                    <span className="text-slate-400">{formatRelativeTime(log.created_at)}</span>
                  </div>
                ))
              )}
            </div>
          )}
        </>
      )}
      {previewScreenshotUrl && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="User Payment Screenshot Preview"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4"
          onClick={() => setPreviewScreenshotUrl(null)}
        >
          <div
            className="max-w-md w-full rounded-3xl bg-[#141028] border border-white/15 p-3 space-y-2"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-1">
              <span className="text-xs font-semibold text-white">Submitted Payment Screenshot</span>
              <button
                type="button"
                onClick={() => setPreviewScreenshotUrl(null)}
                aria-label="Close screenshot preview"
                className="p-1.5 rounded-lg bg-white/10 text-slate-200 hover:text-white"
              >
                <XCircle className="w-4 h-4" />
              </button>
            </div>
            <img
              src={previewScreenshotUrl}
              alt="Submitted user payment screenshot"
              className="w-full max-h-[80vh] object-contain rounded-2xl bg-black"
            />
          </div>
        </div>
      )}
    </div>
  );
}
