import type { RoomState } from './protocol';

export const START_LEAD_MS = 400;
export const HOST_GRACE_MS = 30_000;
/** Drift we do not bother correcting, in seconds. */
export const DRIFT_IGNORE_S = 0.15;
/** Beyond this we jump instead of nudging the speed. */
export const DRIFT_SEEK_S = 1;
export const RATE_NUDGE = 0.05;
export const SEEK_COOLDOWN_MS = 4000;

export function positionAt(
  state: Pick<RoomState, 'phase' | 'position' | 'anchorServerTime'>,
  serverNow: number,
): number {
  if (state.phase !== 'playing') return state.position;
  return state.position + Math.max(0, serverNow - state.anchorServerTime) / 1000;
}

/** How far the server clock is ahead of ours, in ms, from the ping with the shortest round trip. */
export function estimateOffset(samples: { t0: number; t1: number; serverTime: number }[]): number {
  if (samples.length === 0) return 0;
  const best = samples.reduce((a, b) => (b.t1 - b.t0 < a.t1 - a.t0 ? b : a));
  return best.serverTime - (best.t0 + best.t1) / 2;
}

export type Correction = { kind: 'none' } | { kind: 'rate'; rate: number } | { kind: 'seek'; to: number };

export function correction(actual: number, target: number, msSinceSeek: number): Correction {
  const behind = target - actual;
  if (Math.abs(behind) < DRIFT_IGNORE_S || msSinceSeek < SEEK_COOLDOWN_MS) return { kind: 'none' };
  if (Math.abs(behind) > DRIFT_SEEK_S) return { kind: 'seek', to: target };
  return { kind: 'rate', rate: behind > 0 ? 1 + RATE_NUDGE : 1 - RATE_NUDGE };
}
