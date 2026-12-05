import { useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  CloudUpload,
  Download,
  Edit3,
  File as FileIcon,
  FolderSync,
  LogOut,
  RefreshCw,
  Search,
  Trash2,
  X,
  AlertTriangle,
} from 'lucide-react';
import type { MediaAsset } from '../types/vibe';
import { getAuthToken, uploadFilesToCloud } from '../utils/api';
import {
  deleteDriveFile,
  downloadDriveFileBlob,
  getDriveAccessToken,
  googleDriveSignIn,
  initDriveAuth,
  listDriveFiles,
  logoutGoogleDrive,
  renameDriveFile,
  uploadFileToDrive,
  type DriveFileItem,
} from '../lib/googleDrive';

interface GoogleDrivePanelProps {
  cloudMedia: MediaAsset[];
  onCloudImported: () => void;
  onNotify: (msg: string) => void;
}

type ConfirmAction =
  | { type: 'delete'; file: DriveFileItem }
  | { type: 'rename'; file: DriveFileItem; nextName: string };

export function GoogleDrivePanel({
  cloudMedia,
  onCloudImported,
  onNotify,
}: GoogleDrivePanelProps) {
  const [driveUser, setDriveUser] = useState<User | null>(null);
  const [needsAuth, setNeedsAuth] = useState(true);
  const [signingIn, setSigningIn] = useState(false);
  const [files, setFiles] = useState<DriveFileItem[]>([]);
  const [loadingFiles, setLoadingFiles] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [confirmAction, setConfirmAction] = useState<ConfirmAction | null>(null);

  async function refreshFiles(q = searchQuery) {
    if (!getDriveAccessToken()) {
      setNeedsAuth(true);
      return;
    }
    setLoadingFiles(true);
    try {
      const list = await listDriveFiles(q);
      setFiles(list);
      setNeedsAuth(false);
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (msg === 'DRIVE_AUTH_REQUIRED') {
        setNeedsAuth(true);
      } else {
        onNotify(msg || 'Failed to load Google Drive files.');
      }
    } finally {
      setLoadingFiles(false);
    }
  }

  useEffect(() => {
    const unsub = initDriveAuth(
      (user) => {
        setDriveUser(user);
        setNeedsAuth(false);
        refreshFiles('');
      },
      () => {
        setDriveUser(null);
        setNeedsAuth(true);
        setFiles([]);
      }
    );
    return () => unsub();
  }, []);

  async function handleGoogleSignIn() {
    setSigningIn(true);
    try {
      const res = await googleDriveSignIn();
      setDriveUser(res.user);
      setNeedsAuth(false);
      onNotify(`Connected Google Drive (${res.user.email || 'Google Account'}).`);
      await refreshFiles('');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Google Drive sign-in was cancelled.');
    } finally {
      setSigningIn(false);
    }
  }

  async function handleDriveDisconnect() {
    await logoutGoogleDrive();
    setDriveUser(null);
    setNeedsAuth(true);
    setFiles([]);
    onNotify('Disconnected Google Drive.');
  }

  async function handleUploadLocalToDrive(e: React.ChangeEvent<HTMLInputElement>) {
    const picked = Array.from(e.target.files || []);
    e.target.value = '';
    if (!picked.length) return;
    if (!getDriveAccessToken()) {
      setNeedsAuth(true);
      onNotify('Please sign in with Google first.');
      return;
    }
    setUploading(true);
    try {
      for (const file of picked) {
        await uploadFileToDrive(file, file.name, file.type || 'application/octet-stream');
      }
      onNotify(`${picked.length} file(s) uploaded to Google Drive!`);
      await refreshFiles();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Upload to Drive failed.');
    } finally {
      setUploading(false);
    }
  }

  async function handleBackupLatestToDrive() {
    if (!cloudMedia.length) {
      onNotify('No VIBE TRIBE Cloud media available to back up yet.');
      return;
    }
    if (!getDriveAccessToken()) {
      setNeedsAuth(true);
      onNotify('Please sign in with Google first.');
      return;
    }
    const latest = cloudMedia[0];
    setBusyId('backup-latest');
    try {
      const token = getAuthToken();
      const res = await fetch(latest.url, {
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
      });
      if (!res.ok) throw new Error('Unable to read VIBE TRIBE Cloud file.');
      const blob = await res.blob();
      await uploadFileToDrive(
        blob,
        latest.originalName || `vibetribe-backup-${Date.now()}`,
        blob.type || 'application/octet-stream'
      );
      onNotify(`Backed up "${latest.originalName}" to Google Drive!`);
      await refreshFiles();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Drive backup failed.');
    } finally {
      setBusyId(null);
    }
  }

  async function handleImportToVibeCloud(file: DriveFileItem) {
    setBusyId(file.id);
    try {
      const blob = await downloadDriveFileBlob(file.id);
      const safeFile = new File([blob], file.name || `drive-${file.id}`, {
        type: file.mimeType || blob.type || 'application/octet-stream',
      });
      await uploadFilesToCloud([safeFile], 'gallery', 'public');
      onCloudImported();
      onNotify(`Imported "${file.name}" into your VIBE TRIBE Cloud Library!`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to import Drive file.');
    } finally {
      setBusyId(null);
    }
  }

  async function executeConfirmedAction() {
    if (!confirmAction) return;
    const action = confirmAction;
    setConfirmAction(null);
    setBusyId(action.file.id);
    try {
      if (action.type === 'delete') {
        await deleteDriveFile(action.file.id);
        setFiles((prev) => prev.filter((f) => f.id !== action.file.id));
        onNotify(`Deleted "${action.file.name}" from Google Drive.`);
      } else {
        const cleanName = action.nextName.trim();
        if (!cleanName) return;
        const updated = await renameDriveFile(action.file.id, cleanName);
        setFiles((prev) =>
          prev.map((f) => (f.id === action.file.id ? { ...f, name: updated.name } : f))
        );
        onNotify(`Renamed Drive file to "${updated.name}".`);
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Google Drive action failed.');
    } finally {
      setBusyId(null);
    }
  }

  return (
    <section className="rounded-3xl bg-[#131026] border border-white/10 p-6 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="font-display text-lg font-bold text-white flex items-center gap-2">
            <FolderSync className="w-5 h-5 text-sky-400" />
            Google Drive Integration
          </h3>
          <p className="text-xs text-slate-400 mt-0.5">
            {driveUser?.email
              ? `Connected as ${driveUser.email} · Browse, import to VIBE TRIBE, or back up your media`
              : 'Connect your Google Drive to import photos/videos or back up VIBE TRIBE media'}
          </p>
        </div>

        {!needsAuth && (
          <div className="flex flex-wrap items-center gap-2">
            <label className="min-h-[38px] px-3.5 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-xs font-semibold text-white flex items-center gap-1.5 cursor-pointer">
              <CloudUpload className="w-3.5 h-3.5" />
              {uploading ? 'Uploading...' : 'Upload to Drive'}
              <input
                type="file"
                multiple
                onChange={handleUploadLocalToDrive}
                className="sr-only"
              />
            </label>
            {cloudMedia.length > 0 && (
              <button
                type="button"
                disabled={busyId === 'backup-latest'}
                onClick={handleBackupLatestToDrive}
                className="min-h-[38px] px-3.5 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-medium text-white flex items-center gap-1.5 disabled:opacity-50"
              >
                <FolderSync className="w-3.5 h-3.5 text-sky-300" />
                {busyId === 'backup-latest' ? 'Backing up...' : 'Backup Latest Cloud'}
              </button>
            )}
            <button
              type="button"
              onClick={handleDriveDisconnect}
              className="min-h-[38px] px-3 rounded-xl bg-white/5 hover:bg-white/10 text-xs text-slate-300 flex items-center gap-1"
            >
              <LogOut className="w-3.5 h-3.5" />
              Disconnect
            </button>
          </div>
        )}
      </div>

      {needsAuth ? (
        <div className="p-5 rounded-2xl bg-[#0B0918] border border-white/10 flex flex-col sm:flex-row items-center justify-between gap-4">
          <div className="space-y-1 text-center sm:text-left">
            <p className="text-sm font-semibold text-white">Connect Your Google Drive</p>
            <p className="text-xs text-slate-400">
              Sign in with Google to view Drive files, import photos &amp; videos directly, and save backups.
            </p>
          </div>

          <button
            type="button"
            disabled={signingIn}
            onClick={handleGoogleSignIn}
            className="gsi-material-button inline-flex items-center gap-3 px-4 h-11 rounded-full bg-white text-[#1f1f1f] font-medium text-sm shadow-md hover:bg-slate-100 transition-colors shrink-0 disabled:opacity-60"
          >
            <div className="gsi-material-button-state" />
            <div className="gsi-material-button-content-wrapper flex items-center gap-2.5">
              <div className="gsi-material-button-icon w-5 h-5 shrink-0">
                <svg
                  version="1.1"
                  xmlns="http://www.w3.org/2000/svg"
                  viewBox="0 0 48 48"
                  style={{ display: 'block' }}
                >
                  <path
                    fill="#EA4335"
                    d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                  />
                  <path
                    fill="#4285F4"
                    d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                  />
                  <path
                    fill="#34A853"
                    d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                  />
                  <path fill="none" d="M0 0h48v48H0z" />
                </svg>
              </div>
              <span className="gsi-material-button-contents">
                {signingIn ? 'Connecting Google...' : 'Sign in with Google'}
              </span>
            </div>
          </button>
        </div>
      ) : (
        <div className="space-y-3">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              refreshFiles();
            }}
            className="flex gap-2"
          >
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search your Google Drive files..."
                className="w-full h-10 pl-9 pr-3 rounded-xl bg-[#0B0918] border border-white/10 text-xs text-white"
              />
            </div>
            <button
              type="submit"
              disabled={loadingFiles}
              className="h-10 px-3.5 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-medium text-white flex items-center gap-1.5"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingFiles ? 'animate-spin' : ''}`} />
              Refresh
            </button>
          </form>

          {loadingFiles ? (
            <p className="text-xs text-slate-400 py-6 text-center">Loading Google Drive files...</p>
          ) : files.length === 0 ? (
            <p className="text-xs text-slate-400 py-6 text-center">
              No matching files found in Google Drive. Upload a photo or video above.
            </p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 max-h-80 overflow-y-auto pr-1">
              {files.map((file) => {
                const isBusy = busyId === file.id;
                const isMedia =
                  file.mimeType.startsWith('image/') || file.mimeType.startsWith('video/');
                return (
                  <div
                    key={file.id}
                    className="p-3 rounded-2xl bg-[#0B0918] border border-white/10 flex flex-col justify-between gap-2.5"
                  >
                    <div className="flex items-start gap-2.5 min-w-0">
                      {file.thumbnailLink ? (
                        <img
                          src={file.thumbnailLink}
                          alt={file.name}
                          referrerPolicy="no-referrer"
                          className="w-11 h-11 rounded-xl object-cover shrink-0 bg-black"
                        />
                      ) : (
                        <div className="w-11 h-11 rounded-xl bg-sky-500/15 text-sky-300 flex items-center justify-center shrink-0">
                          <FileIcon className="w-5 h-5" />
                        </div>
                      )}
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-semibold text-white truncate">{file.name}</p>
                        <p className="text-[11px] text-slate-400 truncate mt-0.5">
                          {file.mimeType.split('/').pop() || 'file'}
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      {isMedia && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleImportToVibeCloud(file)}
                          className="flex-1 min-h-[32px] px-2.5 rounded-lg bg-violet-500/20 hover:bg-violet-500/30 text-[11px] font-semibold text-violet-100 flex items-center justify-center gap-1 disabled:opacity-50"
                        >
                          <Download className="w-3 h-3" />
                          {isBusy ? 'Importing...' : 'Import to Cloud'}
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() =>
                          setConfirmAction({
                            type: 'rename',
                            file,
                            nextName: file.name,
                          })
                        }
                        aria-label={`Rename ${file.name}`}
                        className="min-h-[32px] px-2 rounded-lg bg-white/10 hover:bg-white/15 text-[11px] text-slate-200 flex items-center gap-1"
                      >
                        <Edit3 className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => setConfirmAction({ type: 'delete', file })}
                        aria-label={`Delete ${file.name}`}
                        className="min-h-[32px] px-2 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 text-[11px] text-rose-200 flex items-center gap-1"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Mandatory Confirmation Dialog before any Google Drive file mutation/deletion */}
      {confirmAction && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Confirm Google Drive Action"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
        >
          <div className="w-full max-w-md rounded-3xl bg-[#141028] border border-white/15 p-6 text-white space-y-4 shadow-2xl">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2 text-amber-300">
                <AlertTriangle className="w-5 h-5 shrink-0" />
                <h4 className="font-display text-base font-bold text-white">
                  {confirmAction.type === 'delete'
                    ? 'Delete file from Google Drive?'
                    : 'Rename Google Drive file?'}
                </h4>
              </div>
              <button
                type="button"
                onClick={() => setConfirmAction(null)}
                aria-label="Cancel Google Drive action"
                className="p-1.5 rounded-lg text-slate-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {confirmAction.type === 'delete' ? (
              <p className="text-xs text-slate-300 leading-relaxed">
                This will permanently delete <strong className="text-white">{confirmAction.file.name}</strong> from your Google Drive account. This cannot be undone.
              </p>
            ) : (
              <div className="space-y-2">
                <p className="text-xs text-slate-300">
                  Update the filename for <strong className="text-white">{confirmAction.file.name}</strong> on Google Drive:
                </p>
                <input
                  type="text"
                  value={confirmAction.nextName}
                  onChange={(e) =>
                    setConfirmAction({ ...confirmAction, nextName: e.target.value })
                  }
                  className="w-full h-10 px-3 rounded-xl bg-[#0B0918] border border-white/15 text-xs text-white"
                />
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setConfirmAction(null)}
                className="min-h-[40px] px-4 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-medium text-white"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={executeConfirmedAction}
                className={`min-h-[40px] px-4 rounded-xl text-xs font-semibold text-white ${
                  confirmAction.type === 'delete'
                    ? 'bg-rose-600 hover:bg-rose-500'
                    : 'bg-gradient-to-r from-[#8B5CF6] to-[#EC4899]'
                }`}
              >
                {confirmAction.type === 'delete' ? 'Confirm Delete' : 'Confirm Rename'}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
