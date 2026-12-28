import { apiFetch } from '../utils/api';
import {
  type EcdhKeyPairJwk,
  type EcdhPublicJwk,
  computeSafetyFingerprint,
  decryptWithAesKey,
  deriveSharedAesKey,
  encryptWithAesKey,
  generateGroupSymmetricKeyBase64,
  generateIdentityKeyPair,
  importGroupSymmetricKey,
  importPrivateKey,
  importPublicKey,
  isE2eeMessage,
  isValidEcdhPublicJwk,
  unwrapGroupKeyFromSender,
  wrapGroupKeyForMember,
} from './e2ee';

const KEY_STORAGE_PREFIX = 'vt_e2ee_kp_v1:';
const DB_NAME = 'vibe_tribe_e2ee_v1';
const STORE_NAME = 'identity_keys';

const memoryKeyPairs = new Map<string, EcdhKeyPairJwk>();
const publicKeyCache = new Map<string, { jwk: EcdhPublicJwk | null; fetchedAt: number }>();
const dmAesCache = new Map<string, CryptoKey>();
const groupAesCache = new Map<string, { key: CryptoKey; rawBase64: string; version: number }>();
const initPromises = new Map<string, Promise<EcdhKeyPairJwk | null>>();

function openKeyDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains(STORE_NAME)) {
          req.result.createObjectStore(STORE_NAME);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function readStoredKeyPair(userId: string): Promise<EcdhKeyPairJwk | null> {
  if (memoryKeyPairs.has(userId)) return memoryKeyPairs.get(userId)!;
  const db = await openKeyDb();
  if (db) {
    const val = await new Promise<EcdhKeyPairJwk | null>((resolve) => {
      try {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const req = tx.objectStore(STORE_NAME).get(userId);
        req.onsuccess = () => resolve((req.result as EcdhKeyPairJwk) || null);
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
    if (val && isValidEcdhPublicJwk(val.publicKey) && val.privateKey?.d) {
      memoryKeyPairs.set(userId, val);
      return val;
    }
  }
  try {
    const raw = localStorage.getItem(`${KEY_STORAGE_PREFIX}${userId}`);
    if (raw) {
      const parsed = JSON.parse(raw) as EcdhKeyPairJwk;
      if (parsed && isValidEcdhPublicJwk(parsed.publicKey) && parsed.privateKey?.d) {
        memoryKeyPairs.set(userId, parsed);
        return parsed;
      }
    }
  } catch {
    // Ignore storage errors
  }
  return null;
}

async function persistKeyPair(userId: string, kp: EcdhKeyPairJwk): Promise<void> {
  memoryKeyPairs.set(userId, kp);
  const db = await openKeyDb();
  if (db) {
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).put(kp, userId);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      } catch {
        resolve();
      }
    });
  }
  try {
    // Mirror in localStorage only if IndexedDB isn't available so we keep key persistence resilient
    if (!db) {
      localStorage.setItem(`${KEY_STORAGE_PREFIX}${userId}`, JSON.stringify(kp));
    }
  } catch {
    // Ignore
  }
}

export async function ensureUserE2eeReady(userId: string): Promise<EcdhKeyPairJwk | null> {
  if (!userId || !globalThis.crypto?.subtle) return null;
  const existingPromise = initPromises.get(userId);
  if (existingPromise) return existingPromise;

  const work = (async () => {
    try {
      let kp = await readStoredKeyPair(userId);
      if (!kp) {
        kp = await generateIdentityKeyPair();
        await persistKeyPair(userId, kp);
      }
      // Always publish ONLY the public JWK to the server key directory
      await apiFetch('/api/e2ee/keys', {
        method: 'POST',
        body: JSON.stringify({ publicKey: kp.publicKey }),
      }).catch(() => undefined);
      publicKeyCache.set(userId, { jwk: kp.publicKey, fetchedAt: Date.now() });
      return kp;
    } catch {
      return null;
    } finally {
      initPromises.delete(userId);
    }
  })();

  initPromises.set(userId, work);
  return work;
}

export async function fetchPeerPublicKey(
  peerId: string,
  forceRefresh = false
): Promise<EcdhPublicJwk | null> {
  const cached = publicKeyCache.get(peerId);
  if (!forceRefresh && cached && Date.now() - cached.fetchedAt < 5 * 60 * 1000) {
    return cached.jwk;
  }
  try {
    const res = await apiFetch<{ publicKey: EcdhPublicJwk | null }>(`/api/e2ee/keys/${peerId}`);
    const jwk = res.publicKey && isValidEcdhPublicJwk(res.publicKey) ? res.publicKey : null;
    publicKeyCache.set(peerId, { jwk, fetchedAt: Date.now() });
    return jwk;
  } catch {
    return null;
  }
}

async function getDmAesKey(myUserId: string, peerId: string): Promise<CryptoKey | null> {
  const cacheKey = `${myUserId}:${peerId}`;
  if (dmAesCache.has(cacheKey)) return dmAesCache.get(cacheKey)!;

  const myKp = await ensureUserE2eeReady(myUserId);
  if (!myKp) return null;
  const peerPub = await fetchPeerPublicKey(peerId);
  if (!peerPub) return null;

  const priv = await importPrivateKey(myKp.privateKey);
  const pub = await importPublicKey(peerPub);
  const aes = await deriveSharedAesKey(priv, pub);
  dmAesCache.set(cacheKey, aes);
  return aes;
}

export async function getDmSafetyFingerprint(
  myUserId: string,
  peerId: string
): Promise<string | null> {
  const myKp = await ensureUserE2eeReady(myUserId);
  if (!myKp) return null;
  const peerPub = await fetchPeerPublicKey(peerId, true);
  if (!peerPub) return null;
  return computeSafetyFingerprint(myKp.publicKey, peerPub);
}

export async function encryptDmText(
  myUserId: string,
  peerId: string,
  plaintext: string
): Promise<{ text: string; encrypted: boolean }> {
  if (!plaintext) return { text: '', encrypted: false };
  try {
    const aes = await getDmAesKey(myUserId, peerId);
    if (!aes) return { text: plaintext, encrypted: false };
    const cipher = await encryptWithAesKey(aes, plaintext);
    return { text: cipher, encrypted: true };
  } catch {
    return { text: plaintext, encrypted: false };
  }
}

export async function decryptDmText(
  myUserId: string,
  peerId: string,
  payload: string
): Promise<string> {
  if (!isE2eeMessage(payload)) return payload;
  try {
    const aes = await getDmAesKey(myUserId, peerId);
    if (!aes) return '🔒 Encrypted message (peer key unavailable)';
    return await decryptWithAesKey(aes, payload);
  } catch {
    return '🔒 Encrypted message (sent with another device key)';
  }
}

async function ensureGroupAesKey(
  myUserId: string,
  groupId: string,
  memberIds: string[],
  allowCreate = false
): Promise<{ key: CryptoKey; rawBase64: string; version: number } | null> {
  const cacheKey = `${myUserId}:${groupId}`;
  const cached = groupAesCache.get(cacheKey);
  if (cached) return cached;

  const myKp = await ensureUserE2eeReady(myUserId);
  if (!myKp) return null;

  try {
    const res = await apiFetch<{
      envelope: {
        wrappedKey: string;
        senderUserId: string;
        senderPublicKey: EcdhPublicJwk | null;
        keyVersion: number;
      } | null;
    }>(`/api/e2ee/groups/${groupId}/key`);

    if (res.envelope?.wrappedKey && res.envelope.senderPublicKey) {
      const myPriv = await importPrivateKey(myKp.privateKey);
      const senderPub = await importPublicKey(res.envelope.senderPublicKey);
      const rawBase64 = await unwrapGroupKeyFromSender(res.envelope.wrappedKey, myPriv, senderPub);
      const key = await importGroupSymmetricKey(rawBase64);
      const entry = { key, rawBase64, version: res.envelope.keyVersion || 1 };
      groupAesCache.set(cacheKey, entry);
      return entry;
    }
  } catch {
    // No existing envelope yet
  }

  if (!allowCreate) return null;

  // Create a new group AES-256-GCM key and wrap it for every member who has a public key
  const allMemberIds = Array.from(new Set([myUserId, ...memberIds.filter(Boolean)]));
  const batch = await apiFetch<{ keys: Record<string, EcdhPublicJwk | null> }>('/api/e2ee/keys/batch', {
    method: 'POST',
    body: JSON.stringify({ userIds: allMemberIds }),
  }).catch(() => ({ keys: {} as Record<string, EcdhPublicJwk | null> }));

  const rawBase64 = await generateGroupSymmetricKeyBase64();
  const myPriv = await importPrivateKey(myKp.privateKey);
  const envelopes: Array<{ userId: string; wrappedKey: string }> = [];

  for (const uid of allMemberIds) {
    const pubJwk = uid === myUserId ? myKp.publicKey : batch.keys[uid];
    if (!pubJwk || !isValidEcdhPublicJwk(pubJwk)) continue;
    const pubKey = await importPublicKey(pubJwk);
    const wrappedKey = await wrapGroupKeyForMember(rawBase64, myPriv, pubKey);
    envelopes.push({ userId: uid, wrappedKey });
  }

  if (envelopes.length === 0) return null;

  await apiFetch(`/api/e2ee/groups/${groupId}/keys`, {
    method: 'POST',
    body: JSON.stringify({ keyVersion: 1, envelopes }),
  }).catch(() => undefined);

  const key = await importGroupSymmetricKey(rawBase64);
  const entry = { key, rawBase64, version: 1 };
  groupAesCache.set(cacheKey, entry);
  return entry;
}

export async function encryptGroupText(
  myUserId: string,
  groupId: string,
  memberIds: string[],
  plaintext: string
): Promise<{ text: string; encrypted: boolean }> {
  if (!plaintext) return { text: '', encrypted: false };
  try {
    const entry = await ensureGroupAesKey(myUserId, groupId, memberIds, true);
    if (!entry) return { text: plaintext, encrypted: false };
    const cipher = await encryptWithAesKey(entry.key, plaintext);
    return { text: cipher, encrypted: true };
  } catch {
    return { text: plaintext, encrypted: false };
  }
}

export async function decryptGroupText(
  myUserId: string,
  groupId: string,
  payload: string
): Promise<string> {
  if (!isE2eeMessage(payload)) return payload;
  try {
    const entry = await ensureGroupAesKey(myUserId, groupId, [], false);
    if (!entry) return '🔒 Encrypted group message';
    return await decryptWithAesKey(entry.key, payload);
  } catch {
    return '🔒 Encrypted group message (key unavailable on this device)';
  }
}

export function exportMyKeyBackupJson(userId: string): string | null {
  const kp = memoryKeyPairs.get(userId);
  if (!kp) return null;
  return JSON.stringify({ app: 'VIBE TRIBE', version: 1, userId, keyPair: kp }, null, 2);
}

export function clearE2eeMemoryCaches(): void {
  dmAesCache.clear();
  groupAesCache.clear();
  publicKeyCache.clear();
}
