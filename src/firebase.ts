import { getApp, getApps, initializeApp } from 'firebase/app';
import { GoogleAuthProvider, getAuth, signInWithPopup } from 'firebase/auth';
import {
  deleteDoc,
  doc,
  getDocFromServer,
  getFirestore,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';

const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

void testConnection();

export interface SyncFirebaseProfileInput {
  username: string;
  displayName: string;
  customNickname?: string;
  avatarUrl?: string;
  profileTheme?: string;
  language?: string;
  driveFolderLinked?: boolean;
}

function sanitizeUsernameForBlueprint(raw: string): string {
  const cleaned = raw.toLowerCase().replace(/[^a-z0-9._]/g, '_').slice(0, 32);
  return cleaned.length >= 3 ? cleaned : `viber_${cleaned}`.slice(0, 32);
}

export async function syncSignedInUserToFirestore(
  input: SyncFirebaseProfileInput
): Promise<boolean> {
  const fbUser = auth.currentUser;
  if (!fbUser || !fbUser.emailVerified || !/^[a-zA-Z0-9_-]{1,128}$/.test(fbUser.uid)) {
    return false;
  }

  const userPath = `users/${fbUser.uid}`;
  const prefPath = `users/${fbUser.uid}/private/preferences`;
  const userRef = doc(db, 'users', fbUser.uid);
  const prefRef = doc(db, 'users', fbUser.uid, 'private', 'preferences');

  const safeProfileFields = {
    username: sanitizeUsernameForBlueprint(input.username || fbUser.email?.split('@')[0] || 'viber'),
    displayName: (input.displayName || fbUser.displayName || 'VIBE TRIBE Member').trim().slice(0, 64) || 'VIBE TRIBE Member',
    customNickname: (input.customNickname || '').trim().slice(0, 48),
    avatarUrl: (input.avatarUrl || fbUser.photoURL || '').trim().slice(0, 512),
    profileTheme: (input.profileTheme || 'midnight-violet').trim().slice(0, 40) || 'midnight-violet',
  };

  try {
    const snap = await getDocFromServer(userRef);
    if (!snap.exists()) {
      await setDoc(userRef, {
        uid: fbUser.uid,
        ...safeProfileFields,
        isPremium: false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(userRef, {
        ...safeProfileFields,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, userPath);
  }

  const safeEmail = (fbUser.email || '').trim().slice(0, 160);
  if (!safeEmail || safeEmail.length < 3) {
    return true;
  }

  try {
    const prefSnap = await getDocFromServer(prefRef);
    if (!prefSnap.exists()) {
      await setDoc(prefRef, {
        ownerUid: fbUser.uid,
        email: safeEmail,
        language: (input.language || 'en').trim().slice(0, 12) || 'en',
        favoriteFilters: [],
        recentFilters: [],
        driveFolderLinked: Boolean(input.driveFolderLinked),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(prefRef, {
        email: safeEmail,
        language: (input.language || 'en').trim().slice(0, 12) || 'en',
        driveFolderLinked: Boolean(input.driveFolderLinked),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, prefPath);
  }

  return true;
}

const OWNER_EMAIL_VAULT_DOC_ID = 'email_otp';
const PRIMARY_OWNER_EMAIL = 'gtsudip937@gmail.com';

export async function signInOwnerWithGoogleForVault(): Promise<boolean> {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ login_hint: PRIMARY_OWNER_EMAIL });
  const cred = await signInWithPopup(auth, provider);
  const email = (cred.user?.email || '').trim().toLowerCase();
  if (!cred.user?.emailVerified || email !== PRIMARY_OWNER_EMAIL) {
    throw new Error(`Please sign in with the verified Owner Gmail account (${PRIMARY_OWNER_EMAIL}).`);
  }
  return true;
}

export async function saveOwnerEmailConfigToCloudVault(input: {
  gmailUser: string;
  gmailAppPassword: string;
  resendApiKey?: string;
}): Promise<boolean> {
  const fbUser = auth.currentUser;
  const email = (fbUser?.email || '').trim().toLowerCase();
  if (!fbUser || !fbUser.emailVerified || email !== PRIMARY_OWNER_EMAIL) {
    return false;
  }

  const vaultPath = `owner_config/${OWNER_EMAIL_VAULT_DOC_ID}`;
  const vaultRef = doc(db, 'owner_config', OWNER_EMAIL_VAULT_DOC_ID);
  const cleanUser = (input.gmailUser || '').trim().slice(0, 160);
  const cleanPass = (input.gmailAppPassword || '').replace(/\s+/g, '').slice(0, 32);
  const cleanResend = (input.resendApiKey || '').trim().slice(0, 128);
  if (!cleanUser || (!cleanPass && !cleanResend)) return false;

  try {
    const snap = await getDocFromServer(vaultRef);
    if (!snap.exists()) {
      await setDoc(vaultRef, {
        ownerUid: fbUser.uid,
        gmailUser: cleanUser,
        gmailAppPassword: cleanPass,
        resendApiKey: cleanResend,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(vaultRef, {
        gmailUser: cleanUser,
        gmailAppPassword: cleanPass,
        resendApiKey: cleanResend,
        updatedAt: serverTimestamp(),
      });
    }
    return true;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, vaultPath);
  }
}

export async function loadOwnerEmailConfigFromCloudVault(): Promise<{
  gmailUser: string;
  gmailAppPassword: string;
  resendApiKey: string;
} | null> {
  const fbUser = auth.currentUser;
  const email = (fbUser?.email || '').trim().toLowerCase();
  if (!fbUser || !fbUser.emailVerified || email !== PRIMARY_OWNER_EMAIL) {
    return null;
  }

  const vaultPath = `owner_config/${OWNER_EMAIL_VAULT_DOC_ID}`;
  const vaultRef = doc(db, 'owner_config', OWNER_EMAIL_VAULT_DOC_ID);
  try {
    const snap = await getDocFromServer(vaultRef);
    if (!snap.exists()) return null;
    const data = snap.data() as {
      gmailUser?: string;
      gmailAppPassword?: string;
      resendApiKey?: string;
    };
    if (!data.gmailUser || (!data.gmailAppPassword && !data.resendApiKey)) {
      return null;
    }
    return {
      gmailUser: data.gmailUser,
      gmailAppPassword: data.gmailAppPassword || '',
      resendApiKey: data.resendApiKey || '',
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, vaultPath);
  }
}

export async function clearOwnerEmailConfigFromCloudVault(): Promise<boolean> {
  const fbUser = auth.currentUser;
  const email = (fbUser?.email || '').trim().toLowerCase();
  if (!fbUser || !fbUser.emailVerified || email !== PRIMARY_OWNER_EMAIL) {
    return false;
  }
  const vaultPath = `owner_config/${OWNER_EMAIL_VAULT_DOC_ID}`;
  const vaultRef = doc(db, 'owner_config', OWNER_EMAIL_VAULT_DOC_ID);
  try {
    await deleteDoc(vaultRef);
    return true;
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, vaultPath);
  }
}

