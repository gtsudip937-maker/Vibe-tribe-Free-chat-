import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  formatScreenShareErrorMessage,
  isScreenShareSupported,
  resolveRemoteVideoFitMode,
  shouldShowRemoteVideoLayer,
} from './callSignaling.ts';

describe('callSignaling screen share helpers', () => {
  it('detects getDisplayMedia support safely', () => {
    assert.equal(isScreenShareSupported({ mediaDevices: { getDisplayMedia: () => {} } }), true);
    assert.equal(isScreenShareSupported({ mediaDevices: {} }), false);
    assert.equal(isScreenShareSupported({ mediaDevices: null }), false);
    assert.equal(isScreenShareSupported({}), false);
  });

  it('formats screen share error names clearly for users', () => {
    assert.match(formatScreenShareErrorMessage({ name: 'NotAllowedError' }), /cancelled|denied/i);
    assert.match(formatScreenShareErrorMessage({ name: 'NotSupportedError' }), /not supported/i);
    assert.match(formatScreenShareErrorMessage({ name: 'NotReadableError' }), /capture screen/i);
    assert.match(formatScreenShareErrorMessage(new Error('other')), /Could not start screen sharing/i);
  });

  it('switches remote video fit and visibility for shared screens', () => {
    assert.equal(resolveRemoteVideoFitMode(true), 'object-contain');
    assert.equal(resolveRemoteVideoFitMode(false), 'object-cover');
    assert.equal(shouldShowRemoteVideoLayer('voice', false), false);
    assert.equal(shouldShowRemoteVideoLayer('voice', true), true);
    assert.equal(shouldShowRemoteVideoLayer('video', false), true);
  });
});
