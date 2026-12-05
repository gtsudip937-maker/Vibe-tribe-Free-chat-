import {
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  type User,
} from 'firebase/auth';
import { auth } from '../firebase';

export const GOOGLE_DRIVE_SCOPES: string[] = [
  'https://www.googleapis.com/auth/drive',
  'https://www.googleapis.com/auth/drive.activity',
  'https://www.googleapis.com/auth/drive.activity.readonly',
  'https://www.googleapis.com/auth/drive.appdata',
  'https://www.googleapis.com/auth/drive.apps.readonly',
  'https://www.googleapis.com/auth/drive.file',
  'https://www.googleapis.com/auth/drive.install',
  'https://www.googleapis.com/auth/drive.meet.readonly',
  'https://www.googleapis.com/auth/drive.metadata',
  'https://www.googleapis.com/auth/drive.metadata.readonly',
  'https://www.googleapis.com/auth/drive.photos.readonly',
  'https://www.googleapis.com/auth/drive.readonly',
  'https://www.googleapis.com/auth/drive.scripts',
];

function buildProvider(): GoogleAuthProvider {
  const provider = new GoogleAuthProvider();
  for (const scope of GOOGLE_DRIVE_SCOPES) {
    provider.addScope(scope);
  }
  provider.setCustomParameters({ prompt: 'select_account' });
  return provider;
}

// Strictly in-memory OAuth token cache (never stored in localStorage or sessionStorage)
let isSigningIn = false;
let cachedAccessToken: string | null = null;

export interface DriveFileItem {
  id: string;
  name: string;
  mimeType: string;
  size?: string;
  modifiedTime?: string;
  thumbnailLink?: string;
  webViewLink?: string;
}

export function initDriveAuth(
  onAuthSuccess?: (user: User, token: string) => void,
  onAuthFailure?: () => void
) {
  return onAuthStateChanged(auth, (user: User | null) => {
    if (user) {
      if (cachedAccessToken) {
        onAuthSuccess?.(user, cachedAccessToken);
      } else if (!isSigningIn) {
        cachedAccessToken = null;
        onAuthFailure?.();
      }
    } else {
      cachedAccessToken = null;
      onAuthFailure?.();
    }
  });
}

export async function googleDriveSignIn(): Promise<{ user: User; accessToken: string }> {
  try {
    isSigningIn = true;
    const provider = buildProvider();
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error('Google access token was not returned by sign-in.');
    }
    cachedAccessToken = credential.accessToken;
    return { user: result.user, accessToken: cachedAccessToken };
  } finally {
    isSigningIn = false;
  }
}

export function getDriveAccessToken(): string | null {
  return cachedAccessToken;
}

export async function logoutGoogleDrive(): Promise<void> {
  cachedAccessToken = null;
  await auth.signOut();
}

export async function listDriveFiles(query = ''): Promise<DriveFileItem[]> {
  const token = cachedAccessToken;
  if (!token) throw new Error('DRIVE_AUTH_REQUIRED');

  const safeQ = query.trim().replace(/'/g, "\\'");
  const qClause = safeQ
    ? `trashed = false and name contains '${safeQ}'`
    : 'trashed = false';
  const params = new URLSearchParams({
    q: qClause,
    pageSize: '24',
    orderBy: 'modifiedTime desc',
    fields: 'files(id,name,mimeType,size,modifiedTime,thumbnailLink,webViewLink)',
  });

  const res = await fetch(`https://www.googleapis.com/drive/v3/files?${params.toString()}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (res.status === 401) {
    cachedAccessToken = null;
    throw new Error('DRIVE_AUTH_REQUIRED');
  }
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Unable to read Google Drive files (${res.status}): ${errText.slice(0, 140)}`);
  }
  const data = (await res.json()) as { files?: DriveFileItem[] };
  return data.files || [];
}

export async function uploadFileToDrive(
  blob: Blob,
  fileName: string,
  mimeType = 'application/octet-stream'
): Promise<DriveFileItem> {
  const token = cachedAccessToken;
  if (!token) throw new Error('DRIVE_AUTH_REQUIRED');

  const metadata = { name: fileName, mimeType };
  const boundary = `vibetribe_drive_${Date.now()}`;
  const metaPart = `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n--${boundary}\r\nContent-Type: ${mimeType}\r\n\r\n`;
  const endPart = `\r\n--${boundary}--`;
  const multipartBody = new Blob([metaPart, blob, endPart], {
    type: `multipart/related; boundary=${boundary}`,
  });

  const res = await fetch(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,mimeType,size,modifiedTime,webViewLink',
    {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: multipartBody,
    }
  );
  if (res.status === 401) {
    cachedAccessToken = null;
    throw new Error('DRIVE_AUTH_REQUIRED');
  }
  if (!res.ok) {
    throw new Error(`Google Drive upload failed (${res.status}).`);
  }
  return (await res.json()) as DriveFileItem;
}

export async function downloadDriveFileBlob(fileId: string): Promise<Blob> {
  const token = cachedAccessToken;
  if (!token) throw new Error('DRIVE_AUTH_REQUIRED');

  const res = await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (res.status === 401) {
    cachedAccessToken = null;
    throw new Error('DRIVE_AUTH_REQUIRED');
  }
  if (!res.ok) {
    throw new Error(`Could not download Drive file (${res.status}).`);
  }
  return res.blob();
}

export async function renameDriveFile(fileId: string, newName: string): Promise<DriveFileItem> {
  const token = cachedAccessToken;
  if (!token) throw new Error('DRIVE_AUTH_REQUIRED');

  const res = await fetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?fields=id,name,mimeType,size,modifiedTime,webViewLink`,
    {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ name: newName }),
    }
  );
  if (res.status === 401) {
    cachedAccessToken = null;
    throw new Error('DRIVE_AUTH_REQUIRED');
  }
  if (!res.ok) {
    throw new Error(`Failed to rename Google Drive file (${res.status}).`);
  }
  return (await res.json()) as DriveFileItem;
}

export async function deleteDriveFile(fileId: string): Promise<void> {
  const token = cachedAccessToken;
  if (!token) throw new Error('DRIVE_AUTH_REQUIRED');

  const res = await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${token}` },
  });
  if (res.status === 401) {
    cachedAccessToken = null;
    throw new Error('DRIVE_AUTH_REQUIRED');
  }
  if (!res.ok) {
    throw new Error(`Failed to delete Google Drive file (${res.status}).`);
  }
}
