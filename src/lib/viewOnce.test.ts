import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeViewOnceState,
  formatViewOncePreview,
  getViewOnceKindLabel,
  inferViewOnceKind,
  normalizeViewLimit,
  shouldMaskViewOnceContent,
} from './viewOnce.ts';

describe('viewOnce helpers', () => {
  it('normalizes allowed view limits strictly to 0, 1, or 2', () => {
    assert.equal(normalizeViewLimit(0), 0);
    assert.equal(normalizeViewLimit(1), 1);
    assert.equal(normalizeViewLimit(2), 2);
    assert.equal(normalizeViewLimit('1'), 1);
    assert.equal(normalizeViewLimit(5), 0);
    assert.equal(normalizeViewLimit(-1), 0);
    assert.equal(normalizeViewLimit(null), 0);
  });

  it('infers content kind and formats WhatsApp-style labels', () => {
    assert.equal(inferViewOnceKind({ mediaType: 'image' }), 'image');
    assert.equal(inferViewOnceKind({ mediaType: 'audio' }), 'audio');
    assert.equal(inferViewOnceKind({ mediaType: '' }), 'message');
    assert.equal(getViewOnceKindLabel('audio'), 'Voice note');
    assert.equal(formatViewOncePreview(1, 'image'), '① 1-time Photo');
    assert.equal(formatViewOncePreview(2, 'audio'), '② 2-time Voice note');
  });

  it('masks view-once content only for recipients', () => {
    assert.equal(shouldMaskViewOnceContent({ viewLimit: 1, isSender: false }), true);
    assert.equal(shouldMaskViewOnceContent({ viewLimit: 2, isSender: false }), true);
    assert.equal(shouldMaskViewOnceContent({ viewLimit: 1, isSender: true }), false);
    assert.equal(shouldMaskViewOnceContent({ viewLimit: 0, isSender: false }), false);
  });

  it('computes open permissions, remaining views, and sender status badges', () => {
    const fresh1 = computeViewOnceState({ viewLimit: 1, viewsUsed: 0, isSender: false });
    assert.equal(fresh1.canOpen, true);
    assert.equal(fresh1.remainingViews, 1);
    assert.equal(fresh1.expired, false);

    const used1 = computeViewOnceState({ viewLimit: 1, viewsUsed: 1, isSender: false });
    assert.equal(used1.canOpen, false);
    assert.equal(used1.expired, true);
    assert.equal(used1.senderBadge, 'Opened');

    const half2 = computeViewOnceState({ viewLimit: 2, viewsUsed: 1, isSender: true });
    assert.equal(half2.canOpen, false);
    assert.equal(half2.remainingViews, 1);
    assert.equal(half2.senderBadge, '1/2 viewed');

    const unlimited = computeViewOnceState({ viewLimit: 0, viewsUsed: 0, isSender: false });
    assert.equal(unlimited.isLimited, false);
    assert.equal(unlimited.expired, false);
  });
});
