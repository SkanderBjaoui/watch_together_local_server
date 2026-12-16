import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { resolveInStorage, storedName, UnsafePath } from '../src/storage/paths';

describe('resolveInStorage', () => {
  it('resolves a stored relative path under the root', () => {
    expect(resolveInStorage('C:\\WT', 'Movies/abc.mp4')).toBe(path.join('C:\\WT', 'Movies', 'abc.mp4'));
  });

  it.each(['..\\x', '../x', 'C:\\Windows\\x', 'C:x', '\\\\host\\share', '/etc/passwd', 'Movies/../../x', '', '.'])(
    'refuses %j',
    (bad) => {
      expect(() => resolveInStorage('C:\\WT', bad)).toThrow(UnsafePath);
    },
  );
});

describe('storedName', () => {
  it('keeps only a plain lower-case extension', () => {
    expect(storedName('abc', '.MKV')).toBe('abc.mkv');
    expect(storedName('abc', '.m p/4')).toBe('abc');
  });
});
