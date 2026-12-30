import test from 'node:test';
import assert from 'node:assert/strict';
import {
  KEEP_ALIVE_INTERVAL_MS,
  buildKeepAlivePingTargets,
  isSafePublicHttpsOrigin,
} from './keepAlive.ts';

test('keepAlive validates public HTTPS origins and rejects localhost, private IPs, and HTTP', () => {
  assert.equal(isSafePublicHttpsOrigin('https://vibe-tribe.onrender.com/'), 'https://vibe-tribe.onrender.com');
  assert.equal(isSafePublicHttpsOrigin('vibetribeofficial.in'), 'https://vibetribeofficial.in');
  assert.equal(isSafePublicHttpsOrigin('http://vibe-tribe.onrender.com'), null);
  assert.equal(isSafePublicHttpsOrigin('https://localhost:3000'), null);
  assert.equal(isSafePublicHttpsOrigin('https://127.0.0.1:3000'), null);
  assert.equal(isSafePublicHttpsOrigin('https://10.0.0.5'), null);
  assert.equal(isSafePublicHttpsOrigin('https://192.168.1.10'), null);
  assert.equal(isSafePublicHttpsOrigin('https://app.local'), null);
  assert.equal(isSafePublicHttpsOrigin(''), null);
});

test('keepAlive selects a single gentle /api/ping target under Render 15-minute sleep threshold', () => {
  assert.ok(KEEP_ALIVE_INTERVAL_MS >= 10 * 60 * 1000, 'Interval should be gentle (>= 10 min) on Render');
  assert.ok(KEEP_ALIVE_INTERVAL_MS < 15 * 60 * 1000, 'Interval must stay under Render 15-min idle timeout');
  assert.deepEqual(
    buildKeepAlivePingTargets({
      renderExternalUrl: 'https://vibe-tribe-r8sa.onrender.com',
      publicUrl: 'https://vibetribeofficial.in/',
      customDomain: 'vibetribeofficial.in',
    }),
    ['https://vibe-tribe-r8sa.onrender.com/api/ping']
  );
  assert.deepEqual(
    buildKeepAlivePingTargets({
      publicUrl: 'https://vibetribeofficial.in/',
      customDomain: 'other.example.com',
    }),
    ['https://vibetribeofficial.in/api/ping']
  );
  assert.deepEqual(
    buildKeepAlivePingTargets({
      customDomain: 'vibetribeofficial.in',
    }),
    ['https://vibetribeofficial.in/api/ping']
  );
});
