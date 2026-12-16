export type Range = { kind: 'full' } | { kind: 'partial'; start: number; end: number } | { kind: 'invalid' };

/** A single byte range as RFC 9110 describes it. Several ranges at once are answered with the whole file. */
export function parseRange(header: string | undefined, size: number): Range {
  const match = header?.match(/^bytes=(\d*)-(\d*)$/);
  if (!match || (!match[1] && !match[2])) return { kind: 'full' };
  const [, first, last] = match;
  if (!first) {
    const suffix = Number(last);
    return suffix > 0 && size > 0 ? { kind: 'partial', start: Math.max(0, size - suffix), end: size - 1 } : { kind: 'invalid' };
  }
  const start = Number(first);
  const end = last ? Math.min(Number(last), size - 1) : size - 1;
  return start < size && start <= end ? { kind: 'partial', start, end } : { kind: 'invalid' };
}
