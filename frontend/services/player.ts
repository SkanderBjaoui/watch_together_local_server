export type Shortcut = 'toggle' | 'back10' | 'forward10' | 'volUp' | 'volDown' | 'mute' | 'fullscreen' | 'subtitles';

const keys: Record<string, Shortcut> = {
  ' ': 'toggle',
  k: 'toggle',
  j: 'back10',
  arrowleft: 'back10',
  l: 'forward10',
  arrowright: 'forward10',
  arrowup: 'volUp',
  arrowdown: 'volDown',
  m: 'mute',
  f: 'fullscreen',
  c: 'subtitles',
};

export function shortcutFor(key: string, targetIsTextInput: boolean): Shortcut | null {
  return targetIsTextInput ? null : (keys[key.toLowerCase()] ?? null);
}

export function resumePoint(last: number, duration: number): number {
  return duration > 0 && last > 0 && last / duration <= 0.95 ? last : 0;
}
