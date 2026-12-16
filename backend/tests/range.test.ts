import { describe, expect, it } from 'vitest';
import { parseRange } from '../src/streaming/range';

describe('parseRange', () => {
  it.each([
    ['bytes=0-99', { kind: 'partial', start: 0, end: 99 }],
    ['bytes=900-', { kind: 'partial', start: 900, end: 999 }],
    ['bytes=-100', { kind: 'partial', start: 900, end: 999 }],
    ['bytes=-5000', { kind: 'partial', start: 0, end: 999 }],
    ['bytes=0-5000', { kind: 'partial', start: 0, end: 999 }],
    ['bytes=1000-', { kind: 'invalid' }],
    ['bytes=50-10', { kind: 'invalid' }],
    ['bytes=-0', { kind: 'invalid' }],
    ['bytes=0-1,5-6', { kind: 'full' }],
    ['items=0-1', { kind: 'full' }],
    [undefined, { kind: 'full' }],
  ])('%s', (header, expected) => {
    expect(parseRange(header, 1000)).toEqual(expected);
  });
});
