export type ReportReasonKey =
  | 'harassment'
  | 'sexual_harassment'
  | 'bullying_abuse'
  | 'hate_speech'
  | 'threats_violence'
  | 'explicit_content'
  | 'scam_fraud'
  | 'impersonation'
  | 'spam'
  | 'other';

export type ReportSeverity = 'high' | 'medium' | 'low';

export interface ReportReasonOption {
  key: ReportReasonKey;
  label: string;
  description: string;
  severity: ReportSeverity;
}

export const REPORT_MAX_DETAILS_LENGTH = 600;
export const REPEAT_OFFENDER_THRESHOLD = 3;

export const REPORT_REASONS: ReadonlyArray<ReportReasonOption> = [
  {
    key: 'harassment',
    label: 'Harassment / Pareshaan karna',
    description: 'Repeated unwanted messages, stalking, or bothering someone.',
    severity: 'medium',
  },
  {
    key: 'sexual_harassment',
    label: 'Sexual Harassment',
    description: 'Unwanted sexual comments, advances, requests, or explicit DMs.',
    severity: 'high',
  },
  {
    key: 'bullying_abuse',
    label: 'Bullying or Abuse',
    description: 'Insults, humiliation, abusive language, or targeted attacks.',
    severity: 'medium',
  },
  {
    key: 'hate_speech',
    label: 'Hate Speech',
    description: 'Slurs or hatred based on identity, religion, caste, or gender.',
    severity: 'medium',
  },
  {
    key: 'threats_violence',
    label: 'Threats or Violence',
    description: 'Threats of harm, blackmail, doxxing, or violent content.',
    severity: 'high',
  },
  {
    key: 'explicit_content',
    label: 'Nudity / Explicit Content',
    description: 'Inappropriate, vulgar, or sexually explicit photos/videos.',
    severity: 'high',
  },
  {
    key: 'scam_fraud',
    label: 'Scam or Fraud',
    description: 'Fake money requests, phishing links, or cheating others.',
    severity: 'medium',
  },
  {
    key: 'impersonation',
    label: 'Fake Account / Impersonation',
    description: 'Pretending to be someone else or using stolen photos.',
    severity: 'low',
  },
  {
    key: 'spam',
    label: 'Spam',
    description: 'Repetitive promo links, bot-like behavior, or junk messages.',
    severity: 'low',
  },
  {
    key: 'other',
    label: 'Other',
    description: 'Another safety or community guideline violation.',
    severity: 'low',
  },
];

const REASON_BY_KEY = new Map<string, ReportReasonOption>(
  REPORT_REASONS.map((r) => [r.key, r])
);

const LEGACY_LABEL_TO_KEY: Record<string, ReportReasonKey> = {
  'harassment or spam': 'harassment',
  'harassment': 'harassment',
  'harassment / pareshaan karna': 'harassment',
  'sexual harassment': 'sexual_harassment',
  'sexually harassing': 'sexual_harassment',
  'bullying': 'bullying_abuse',
  'bullying or abuse': 'bullying_abuse',
  'hate speech': 'hate_speech',
  'threats or violence': 'threats_violence',
  'impersonation': 'impersonation',
  'fake account / impersonation': 'impersonation',
  'inappropriate media': 'explicit_content',
  'nudity / explicit content': 'explicit_content',
  'scam or suspicious activity': 'scam_fraud',
  'scam or fraud': 'scam_fraud',
  'spam': 'spam',
  'other': 'other',
};

export function normalizeReportReason(raw: unknown): ReportReasonOption | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.trim().toLowerCase();
  if (!cleaned) return null;
  const direct = REASON_BY_KEY.get(cleaned);
  if (direct) return direct;
  const mappedKey = LEGACY_LABEL_TO_KEY[cleaned];
  if (mappedKey) return REASON_BY_KEY.get(mappedKey) || null;
  return null;
}

export function getReportReasonLabel(raw: string): string {
  const matched = normalizeReportReason(raw);
  if (matched) return matched.label;
  return (raw || '').trim() || 'Community guideline concern';
}

export function getReportSeverity(raw: string): ReportSeverity {
  const matched = normalizeReportReason(raw);
  return matched ? matched.severity : 'low';
}

export function sanitizeReportDetails(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .trim()
    .slice(0, REPORT_MAX_DETAILS_LENGTH);
}

export function validateReportSubmission(params: {
  reporterId: string;
  targetUserId: string;
  targetRole?: string;
  reason: unknown;
}): { ok: true; reasonOption: ReportReasonOption } | { ok: false; status: number; error: string } {
  const reporterId = (params.reporterId || '').trim();
  const targetUserId = (params.targetUserId || '').trim();
  if (!reporterId || !targetUserId) {
    return { ok: false, status: 400, error: 'Invalid user selected for report.' };
  }
  if (reporterId === targetUserId) {
    return { ok: false, status: 400, error: 'You cannot report your own account.' };
  }
  const reasonOption = normalizeReportReason(params.reason);
  if (!reasonOption) {
    return { ok: false, status: 400, error: 'Please select a valid report reason.' };
  }
  return { ok: true, reasonOption };
}

export function buildReportedUserNotificationCopy(params: {
  reporterUsername: string;
  reasonLabel: string;
}): { title: string; body: string } {
  const handle = (params.reporterUsername || 'a user').trim().replace(/^@+/, '') || 'a user';
  const reason = (params.reasonLabel || 'a guideline issue').trim();
  return {
    title: 'Account Reported',
    body: `@${handle} reported your account for ${reason}. Please follow community rules to avoid suspension or ban.`,
  };
}

export function buildAdminReportNotificationCopy(params: {
  reporterUsername: string;
  targetUsername: string;
  reasonLabel: string;
  totalReports: number;
}): { title: string; body: string } {
  const reporter = (params.reporterUsername || 'user').trim().replace(/^@+/, '') || 'user';
  const target = (params.targetUsername || 'user').trim().replace(/^@+/, '') || 'user';
  const reason = (params.reasonLabel || 'guideline issue').trim();
  const total = Math.max(1, Math.floor(Number(params.totalReports) || 1));
  const isRepeat = total >= REPEAT_OFFENDER_THRESHOLD;
  return {
    title: isRepeat ? `Repeat Report Alert (${total}x)` : 'New User Report',
    body: `@${reporter} reported @${target} for ${reason}${total > 1 ? ` · ${total} total reports` : ''}.`,
  };
}

export interface TargetReportSummary {
  totalReports: number;
  openReports: number;
  highSeverityReports: number;
  isRepeatOffender: boolean;
}

export function summarizeReportsByTarget(
  reports: Array<{ target_user_id: string; status: string; reason: string }>
): Record<string, TargetReportSummary> {
  const map: Record<string, TargetReportSummary> = {};
  for (const r of reports) {
    const id = r.target_user_id;
    if (!id) continue;
    if (!map[id]) {
      map[id] = { totalReports: 0, openReports: 0, highSeverityReports: 0, isRepeatOffender: false };
    }
    map[id].totalReports += 1;
    if (r.status === 'open') map[id].openReports += 1;
    if (getReportSeverity(r.reason) === 'high') map[id].highSeverityReports += 1;
    map[id].isRepeatOffender = map[id].totalReports >= REPEAT_OFFENDER_THRESHOLD;
  }
  return map;
}
