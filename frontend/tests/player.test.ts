import { describe, expect, it } from 'vitest';
import { resumePoint, shortcutFor } from '../services/player';

describe('shortcutFor', () => {
  it.each([
    [' ', 'toggle'],
    ['k', 'toggle'],
    ['K', 'toggle'],
    ['j', 'back10'],
    ['ArrowLeft', 'back10'],
    ['l', 'forward10'],
    ['ArrowRight', 'forward10'],
    ['ArrowUp', 'volUp'],
    ['ArrowDown', 'volDown'],
    ['m', 'mute'],
    ['f', 'fullscreen'],
    ['c', 'subtitles'],
    ['x', null],
  ])('%j', (key, action) => {
    expect(shortcutFor(key, false)).toBe(action);
  });

  it('stays out of the way while typing', () => {
    for (const key of [' ', 'k', 'ArrowLeft', 'f']) expect(shortcutFor(key, true)).toBeNull();
  });
});

describe('resumePoint', () => {
  it('resumes where you stopped, unless the film was basically over', () => {
    expect(resumePoint(600, 6000)).toBe(600);
    expect(resumePoint(5800, 6000)).toBe(0);
    expect(resumePoint(0, 6000)).toBe(0);
    expect(resumePoint(10, 0)).toBe(0);
  });
});
