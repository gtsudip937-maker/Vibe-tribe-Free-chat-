export interface PrivacyPolicySection {
  id: string;
  title: string;
  bullets: string[];
}

export const VIBE_TRIBE_PRIVACY_UPDATED = 'December 12, 2026';
export const VIBE_TRIBE_PRIVACY_CONTACT_EMAIL = 'support@vibetribeofficial.in';
export const VIBE_TRIBE_APP_NAME = 'VIBE TRIBE';

export const PRIVACY_POLICY_SECTIONS: PrivacyPolicySection[] = [
  {
    id: 'collection',
    title: '1. Information We Collect',
    bullets: [
      'Account details you provide during registration or profile setup, including display name, @username, email address, phone number (stored privately and masked), profile photo (DP), cover photo, bio, and interests.',
      'User-generated content you voluntarily share, such as feed posts, photos, reels, music selections, stories, comments, likes, and encrypted/private direct or group chat messages (including voice notes, documents, and shared locations).',
      'Technical and device information needed to keep sessions secure, run WebRTC audio/video calls, deliver push notifications, and support multi-language preferences (22 languages).',
    ],
  },
  {
    id: 'permissions',
    title: '2. Camera, Microphone, Location & Media Permissions',
    bullets: [
      'Camera & Microphone: Used strictly when you capture photos/videos in the Studio, record voice notes, or join audio/video calls.',
      'Photos & Storage: Accessed only when you pick media from your gallery for DPs, stories, posts, reels, or chat attachments.',
      'Location: Never tracked continuously in the background; accessed only if you explicitly choose to share a location pin inside a chat.',
    ],
  },
  {
    id: 'usage',
    title: '3. How We Use Your Data',
    bullets: [
      'Operate VIBE TRIBE social feeds, reels playback, stories, explore discovery, followers/following lists, and real-time messaging.',
      'Protect your account using OTP verification, password security, 4-digit App Screen Lock PIN, session controls, and abuse/block/report safeguards.',
      'Verify and manage Premium Blue Badge and VIP memberships (including Razorpay or manual UPI transaction verification).',
    ],
  },
  {
    id: 'visibility',
    title: '4. Profile Visibility & User Controls',
    bullets: [
      'You control whether your profile is Public, Followers Only, or Private inside the three-line Settings drawer (Privacy & Visibility).',
      'You can hide your online status, restrict follower media downloads, block or report accounts, sign out of other devices, or delete your posts anytime.',
      'Your phone number and email address are kept private and are never shown publicly on your profile or in followers/following lists.',
    ],
  },
  {
    id: 'retention',
    title: '5. Data Retention & Account Deletion',
    bullets: [
      'Stories automatically expire after their active window unless saved by you. Published posts remain until you delete them.',
      'You can permanently delete your VIBE TRIBE account at any time from Settings (☰ → Delete Account), which removes your account, sessions, and owned posts.',
    ],
  },
  {
    id: 'children',
    title: '6. Age Requirement & Safety',
    bullets: [
      'VIBE TRIBE is intended for users aged 13 years and older (or the minimum legal age in your country).',
      'We prohibit harassment, impersonation, non-consensual sharing, spam, and harmful or unlawful content.',
    ],
  },
  {
    id: 'contact',
    title: '7. Contact & Support',
    bullets: [
      'For privacy requests, data inquiries, or policy questions, reach out via the in-app Help & Support center (Settings ☰ → Help & Support) or email support@vibetribeofficial.in.',
      'We may update this Privacy Policy periodically as new features launch; the latest revision date is always displayed at the top.',
    ],
  },
];

export function renderPrivacyPolicyPlainText(): string {
  const header = `${VIBE_TRIBE_APP_NAME} — Privacy Policy\nLast Updated: ${VIBE_TRIBE_PRIVACY_UPDATED}\n\n`;
  const body = PRIVACY_POLICY_SECTIONS.map(
    (s) => `${s.title}\n${s.bullets.map((b) => `- ${b}`).join('\n')}`
  ).join('\n\n');
  return `${header}${body}`;
}

export function renderPrivacyPolicyHtml(origin = ''): string {
  const cleanOrigin = origin.replace(/\/+$/, '');
  const sectionsHtml = PRIVACY_POLICY_SECTIONS.map(
    (sec) => `
      <section style="margin-bottom:24px;padding:20px;border-radius:16px;background:#15112B;border:1px solid rgba(255,255,255,0.1);">
        <h2 style="margin:0 0 12px 0;font-size:18px;color:#FFFFFF;">${sec.title}</h2>
        <ul style="margin:0;padding-left:20px;color:#CBD5E1;font-size:14px;line-height:1.65;">
          ${sec.bullets.map((b) => `<li style="margin-bottom:8px;">${b}</li>`).join('')}
        </ul>
      </section>`
  ).join('');

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>Privacy Policy — ${VIBE_TRIBE_APP_NAME}</title>
</head>
<body style="margin:0;background:#0B0A1A;color:#F8FAFC;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;padding:28px 16px;">
  <main style="max-width:760px;margin:0 auto;">
    <header style="margin-bottom:24px;">
      <p style="margin:0 0 6px 0;font-size:12px;letter-spacing:0.08em;text-transform:uppercase;color:#A78BFA;font-weight:700;">${VIBE_TRIBE_APP_NAME} Legal</p>
      <h1 style="margin:0 0 8px 0;font-size:28px;color:#FFFFFF;">Privacy Policy</h1>
      <p style="margin:0;font-size:13px;color:#94A3B8;">Last Updated: ${VIBE_TRIBE_PRIVACY_UPDATED} · Contact: ${VIBE_TRIBE_PRIVACY_CONTACT_EMAIL}</p>
      ${cleanOrigin ? `<p style="margin:12px 0 0 0;"><a href="${cleanOrigin}/" style="color:#F472B6;font-size:13px;text-decoration:none;font-weight:600;">← Back to ${VIBE_TRIBE_APP_NAME}</a></p>` : ''}
    </header>
    ${sectionsHtml}
  </main>
</body>
</html>`;
}
