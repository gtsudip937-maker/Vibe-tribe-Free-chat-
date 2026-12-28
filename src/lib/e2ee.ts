export const E2EE_MESSAGE_PREFIX = 'v1.e2ee.';
export const E2EE_GROUP_KEY_PREFIX = 'v1.gkey.';
export const SERVER_AT_REST_PREFIX = 'v1.srv.';

export interface EcdhPublicJwk {
  kty: 'EC';
  crv: 'P-256';
  x: string;
  y: string;
  ext?: boolean;
  key_ops?: string[];
}

export interface EcdhKeyPairJwk {
  publicKey: EcdhPublicJwk;
  privateKey: JsonWebKey;
}

function getSubtle(): SubtleCrypto {
  const s = globalThis.crypto?.subtle;
  if (!s) {
    throw new Error('Web Crypto API is unavailable in this environment.');
  }
  return s;
}

function bytesToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array<ArrayBuffer> {
  if (typeof Buffer !== 'undefined') {
    const buf = Buffer.from(b64, 'base64');
    const out = new Uint8Array(new ArrayBuffer(buf.length));
    out.set(buf);
    return out;
  }
  const binary = atob(b64);
  const out = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

export function isE2eeMessage(text: string | null | undefined): boolean {
  return typeof text === 'string' && text.startsWith(E2EE_MESSAGE_PREFIX);
}

export function isServerEncryptedMessage(text: string | null | undefined): boolean {
  return typeof text === 'string' && text.startsWith(SERVER_AT_REST_PREFIX);
}

export function isWrappedGroupKey(payload: string | null | undefined): boolean {
  return typeof payload === 'string' && payload.startsWith(E2EE_GROUP_KEY_PREFIX);
}

/**
 * Strictly validates an ECDH P-256 public JWK and rejects any object
 * that contains private key material (`d`).
 */
export function isValidEcdhPublicJwk(input: unknown): input is EcdhPublicJwk {
  if (!input || typeof input !== 'object') return false;
  const obj = input as Record<string, unknown>;
  if ('d' in obj && obj.d !== undefined) return false;
  if (obj.kty !== 'EC' || obj.crv !== 'P-256') return false;
  if (typeof obj.x !== 'string' || typeof obj.y !== 'string') return false;
  if (obj.x.length < 32 || obj.x.length > 80) return false;
  if (obj.y.length < 32 || obj.y.length > 80) return false;
  const b64url = /^[A-Za-z0-9_-]+$/;
  return b64url.test(obj.x) && b64url.test(obj.y);
}

export function sanitizePublicJwk(jwk: JsonWebKey): EcdhPublicJwk {
  const clean: EcdhPublicJwk = {
    kty: 'EC',
    crv: 'P-256',
    x: String(jwk.x || ''),
    y: String(jwk.y || ''),
  };
  if (!isValidEcdhPublicJwk(clean)) {
    throw new Error('Invalid ECDH P-256 public key JWK.');
  }
  return clean;
}

export async function generateIdentityKeyPair(): Promise<EcdhKeyPairJwk> {
  const subtle = getSubtle();
  const pair = await subtle.generateKey(
    { name: 'ECDH', namedCurve: 'P-256' },
    true,
    ['deriveBits']
  );
  const publicJwk = await subtle.exportKey('jwk', pair.publicKey);
  const privateJwk = await subtle.exportKey('jwk', pair.privateKey);
  return {
    publicKey: sanitizePublicJwk(publicJwk),
    privateKey: privateJwk,
  };
}

export async function importPrivateKey(privateJwk: JsonWebKey): Promise<CryptoKey> {
  return getSubtle().importKey(
    'jwk',
    privateJwk,
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    ['deriveBits']
  );
}

export async function importPublicKey(publicJwk: EcdhPublicJwk): Promise<CryptoKey> {
  if (!isValidEcdhPublicJwk(publicJwk)) {
    throw new Error('Refusing to import invalid public key.');
  }
  return getSubtle().importKey(
    'jwk',
    { kty: 'EC', crv: 'P-256', x: publicJwk.x, y: publicJwk.y, ext: true },
    { name: 'ECDH', namedCurve: 'P-256' },
    true,
    []
  );
}

export async function deriveSharedAesKey(
  myPrivateKey: CryptoKey,
  peerPublicKey: CryptoKey,
  contextInfo = 'vibe-tribe-e2ee-dm-v1'
): Promise<CryptoKey> {
  const subtle = getSubtle();
  const sharedBits = await subtle.deriveBits(
    { name: 'ECDH', public: peerPublicKey },
    myPrivateKey,
    256
  );
  const hkdfKey = await subtle.importKey('raw', sharedBits, 'HKDF', false, ['deriveKey']);
  const enc = new TextEncoder();
  return subtle.deriveKey(
    {
      name: 'HKDF',
      hash: 'SHA-256',
      salt: enc.encode('vibe-tribe-salt-v1'),
      info: enc.encode(contextInfo),
    },
    hkdfKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

export async function encryptWithAesKey(
  aesKey: CryptoKey,
  plaintext: string,
  prefix = E2EE_MESSAGE_PREFIX
): Promise<string> {
  const subtle = getSubtle();
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(new ArrayBuffer(12)));
  const encoded = new TextEncoder().encode(plaintext);
  const cipherBuf = await subtle.encrypt({ name: 'AES-GCM', iv }, aesKey, encoded);
  return `${prefix}${bytesToBase64(iv)}.${bytesToBase64(new Uint8Array(cipherBuf))}`;
}

export async function decryptWithAesKey(
  aesKey: CryptoKey,
  payload: string,
  expectedPrefix = E2EE_MESSAGE_PREFIX
): Promise<string> {
  if (!payload.startsWith(expectedPrefix)) {
    return payload;
  }
  const body = payload.slice(expectedPrefix.length);
  const dotIdx = body.indexOf('.');
  if (dotIdx <= 0) {
    throw new Error('Malformed encrypted payload.');
  }
  const iv = base64ToBytes(body.slice(0, dotIdx));
  const ct = base64ToBytes(body.slice(dotIdx + 1));
  const plainBuf = await getSubtle().decrypt({ name: 'AES-GCM', iv }, aesKey, ct);
  return new TextDecoder().decode(plainBuf);
}

export async function generateGroupSymmetricKeyBase64(): Promise<string> {
  const raw = globalThis.crypto.getRandomValues(new Uint8Array(new ArrayBuffer(32)));
  return bytesToBase64(raw);
}

export async function importGroupSymmetricKey(rawBase64: string): Promise<CryptoKey> {
  const bytes = base64ToBytes(rawBase64);
  return getSubtle().importKey('raw', bytes, { name: 'AES-GCM', length: 256 }, false, [
    'encrypt',
    'decrypt',
  ]);
}

export async function wrapGroupKeyForMember(
  groupKeyBase64: string,
  myPrivateKey: CryptoKey,
  memberPublicKey: CryptoKey
): Promise<string> {
  const wrapKey = await deriveSharedAesKey(
    myPrivateKey,
    memberPublicKey,
    'vibe-tribe-e2ee-group-wrap-v1'
  );
  return encryptWithAesKey(wrapKey, groupKeyBase64, E2EE_GROUP_KEY_PREFIX);
}

export async function unwrapGroupKeyFromSender(
  wrappedPayload: string,
  myPrivateKey: CryptoKey,
  senderPublicKey: CryptoKey
): Promise<string> {
  const wrapKey = await deriveSharedAesKey(
    myPrivateKey,
    senderPublicKey,
    'vibe-tribe-e2ee-group-wrap-v1'
  );
  return decryptWithAesKey(wrapKey, wrappedPayload, E2EE_GROUP_KEY_PREFIX);
}

/**
 * Deterministic human-verifiable safety number fingerprint (16 hex groups)
 * derived from two ECDH P-256 public keys.
 */
export async function computeSafetyFingerprint(
  pubA: EcdhPublicJwk,
  pubB: EcdhPublicJwk
): Promise<string> {
  const norm = [pubA, pubB]
    .map((p) => `${p.x}.${p.y}`)
    .sort()
    .join('|');
  const digest = await getSubtle().digest('SHA-256', new TextEncoder().encode(norm));
  const hex = Array.from(new Uint8Array(digest))
    .slice(0, 16)
    .map((b) => b.toString(16).padStart(2, '0').toUpperCase())
    .join('');
  return hex.match(/.{1,4}/g)?.join(' ') || hex;
}

export function maskEncryptedPreview(text: string): string {
  if (isE2eeMessage(text)) return '🔒 Encrypted message';
  return text;
}
