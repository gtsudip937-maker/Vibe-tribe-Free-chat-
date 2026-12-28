import test from 'node:test';
import assert from 'node:assert/strict';
import {
  E2EE_MESSAGE_PREFIX,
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
  maskEncryptedPreview,
  unwrapGroupKeyFromSender,
  wrapGroupKeyForMember,
} from './e2ee.ts';

test('ECDH P-256 + AES-GCM-256 encrypts and decrypts DM messages end-to-end', async () => {
  const alice = await generateIdentityKeyPair();
  const bob = await generateIdentityKeyPair();
  const eve = await generateIdentityKeyPair();

  const alicePriv = await importPrivateKey(alice.privateKey);
  const bobPriv = await importPrivateKey(bob.privateKey);
  const evePriv = await importPrivateKey(eve.privateKey);

  const alicePub = await importPublicKey(alice.publicKey);
  const bobPub = await importPublicKey(bob.publicKey);

  const aliceToBob = await deriveSharedAesKey(alicePriv, bobPub);
  const bobFromAlice = await deriveSharedAesKey(bobPriv, alicePub);
  const eveWrongKey = await deriveSharedAesKey(evePriv, alicePub);

  const secret = 'Namaste Bob! 🔒 Private message #123';
  const ciphertext = await encryptWithAesKey(aliceToBob, secret);
  assert.ok(ciphertext.startsWith(E2EE_MESSAGE_PREFIX));
  assert.ok(isE2eeMessage(ciphertext));
  assert.equal(ciphertext.includes('Namaste'), false);

  const decrypted = await decryptWithAesKey(bobFromAlice, ciphertext);
  assert.equal(decrypted, secret);
  assert.equal(maskEncryptedPreview(ciphertext), '🔒 Encrypted message');

  // Eve cannot decrypt Alice->Bob ciphertext
  await assert.rejects(() => decryptWithAesKey(eveWrongKey, ciphertext));
});

test('Group symmetric key wraps per member via ECDH and decrypts group messages', async () => {
  const owner = await generateIdentityKeyPair();
  const member = await generateIdentityKeyPair();
  const outsider = await generateIdentityKeyPair();

  const ownerPriv = await importPrivateKey(owner.privateKey);
  const ownerPub = await importPublicKey(owner.publicKey);
  const memberPriv = await importPrivateKey(member.privateKey);
  const memberPub = await importPublicKey(member.publicKey);
  const outsiderPriv = await importPrivateKey(outsider.privateKey);

  const rawGroupKey = await generateGroupSymmetricKeyBase64();
  const wrappedForMember = await wrapGroupKeyForMember(rawGroupKey, ownerPriv, memberPub);

  const unwrapped = await unwrapGroupKeyFromSender(wrappedForMember, memberPriv, ownerPub);
  assert.equal(unwrapped, rawGroupKey);

  // Outsider fails to unwrap
  await assert.rejects(() => unwrapGroupKeyFromSender(wrappedForMember, outsiderPriv, ownerPub));

  const groupAesOwner = await importGroupSymmetricKey(rawGroupKey);
  const groupAesMember = await importGroupSymmetricKey(unwrapped);

  const encMsg = await encryptWithAesKey(groupAesOwner, 'Secret tribe meeting at 8pm');
  assert.equal(await decryptWithAesKey(groupAesMember, encMsg), 'Secret tribe meeting at 8pm');
});

test('isValidEcdhPublicJwk strictly rejects private JWK containing d', async () => {
  const kp = await generateIdentityKeyPair();
  assert.equal(isValidEcdhPublicJwk(kp.publicKey), true);
  assert.equal(isValidEcdhPublicJwk(kp.privateKey), false);
  assert.equal(isValidEcdhPublicJwk({ kty: 'RSA', crv: 'P-256', x: 'abc', y: 'def' }), false);
});

test('computeSafetyFingerprint is symmetric between both users', async () => {
  const a = await generateIdentityKeyPair();
  const b = await generateIdentityKeyPair();
  const fp1 = await computeSafetyFingerprint(a.publicKey, b.publicKey);
  const fp2 = await computeSafetyFingerprint(b.publicKey, a.publicKey);
  assert.equal(fp1, fp2);
  assert.match(fp1, /^[0-9A-F]{4}( [0-9A-F]{4}){7}$/);
});
