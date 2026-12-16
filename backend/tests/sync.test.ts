import { describe, expect, it } from 'vitest';
import { correction, estimateOffset, positionAt } from '@wt/shared';

describe('positionAt', () => {
  it('holds still until the start moment, then runs', () => {
    const playing = { phase: 'playing' as const, position: 10, anchorServerTime: 5000 };
    expect(positionAt(playing, 4000)).toBe(10);
    expect(positionAt(playing, 7000)).toBe(12);
    expect(positionAt({ ...playing, phase: 'waiting' }, 7000)).toBe(10);
    expect(positionAt({ ...playing, phase: 'paused' }, 7000)).toBe(10);
  });
});

describe('estimateOffset', () => {
  it('trusts the sample with the shortest round trip', () => {
    expect(estimateOffset([{ t0: 0, t1: 200, serverTime: 1150 }, { t0: 0, t1: 20, serverTime: 1010 }])).toBe(1000);
    expect(estimateOffset([])).toBe(0);
  });
});

describe('correction', () => {
  it('ignores, nudges or jumps depending on how far off we are', () => {
    expect(correction(10, 10.1, 9999)).toEqual({ kind: 'none' });
    expect(correction(10, 10.5, 9999)).toEqual({ kind: 'rate', rate: 1.05 });
    expect(correction(10.5, 10, 9999)).toEqual({ kind: 'rate', rate: 0.95 });
    expect(correction(10, 12, 9999)).toEqual({ kind: 'seek', to: 12 });
  });

  it('leaves the player alone just after a jump', () => {
    expect(correction(10, 12, 1000)).toEqual({ kind: 'none' });
  });
});
