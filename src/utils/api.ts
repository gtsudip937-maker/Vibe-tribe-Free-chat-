let memoryAuthToken: string | null = null;

export function setAuthToken(token: string | null) {
  memoryAuthToken = token;
}

export function getAuthToken(): string | null {
  return memoryAuthToken;
}

export async function apiFetch<T>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const headers = new Headers(options.headers || {});
  if (!(options.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const method = (options.method || 'GET').toUpperCase();
  if (method !== 'GET' && !headers.has('X-Requested-With')) {
    headers.set('X-Requested-With', 'VibeTribe-SPA');
  }
  if (memoryAuthToken) {
    headers.set('Authorization', `Bearer ${memoryAuthToken}`);
  }

  const res = await fetch(path, {
    credentials: 'include',
    ...options,
    headers,
  });
  const text = await res.text();
  let data: unknown = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { error: text };
  }

  if (!res.ok) {
    const errObj = data as { error?: string; code?: string };
    const error = new Error(errObj.error || `Request failed (${res.status})`) as Error & {
      status?: number;
      code?: string;
    };
    error.status = res.status;
    error.code = errObj.code;
    throw error;
  }

  return data as T;
}

export async function uploadFilesToCloud(
  files: File[],
  source: string,
  privacy: 'public' | 'friends' | 'private' = 'public'
) {
  const form = new FormData();
  for (const file of files) {
    form.append('files', file);
  }
  form.append('source', source);
  form.append('privacy', privacy);

  return apiFetch<{
    items: Array<{
      id: string;
      url: string;
      mediaType: 'image' | 'video' | 'audio' | 'file';
      source: string;
      privacy: 'public' | 'friends' | 'private';
      originalName: string;
      sizeBytes: number;
      createdAt: number;
    }>;
  }>('/api/media/upload', {
    method: 'POST',
    body: form,
  });
}

export async function triggerDeviceDownload(url: string, suggestedFilename: string) {
  const token = getAuthToken();
  const downloadUrl = url.startsWith('/api/media/file/')
    ? `${url}?download=1${token ? `&token=${encodeURIComponent(token)}` : ''}`
    : url;

  if (url.startsWith('data:') || url.startsWith('blob:')) {
    const a = document.createElement('a');
    a.href = url;
    a.download = suggestedFilename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    return;
  }

  const res = await fetch(downloadUrl, {
    credentials: 'include',
    headers: token ? { Authorization: `Bearer ${token}` } : undefined,
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: 'Download blocked by privacy settings.' }));
    throw new Error((err as { error?: string }).error || 'Unable to download media.');
  }
  const blob = await res.blob();
  const objectUrl = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = objectUrl;
  a.download = suggestedFilename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
}

export function formatRelativeTime(timestampMs: number): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - timestampMs) / 1000));
  if (diffSec < 60) return 'just now';
  const min = Math.floor(diffSec / 60);
  if (min < 60) return `${min}m ago`;
  const hrs = Math.floor(min / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  return `${days}d ago`;
}
