import { describe, expect, it } from 'vitest';
import { createUpload } from '../services/uploader';

const file = new File([new Uint8Array(100)], 'clip.mp4', { lastModified: 5 });
const metadata = { displayName: 'Clip' };

interface Call {
  method: string;
  url: string;
  size: number;
}

/** A stand-in server with a 40-byte chunk size. `faults` maps a chunk attempt number to a response. */
function fakeServer(options: { received?: number; faults?: Record<number, Response | 'network'> } = {}) {
  let received = options.received ?? 0;
  let chunkAttempts = 0;
  const calls: Call[] = [];
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
  const fetchImpl = (async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = String(input);
    const method = init.method ?? 'GET';
    const size = init.body instanceof Blob ? init.body.size : 0;
    calls.push({ method, url, size });
    if (method === 'POST' && url === '/api/uploads') return json({ uploadId: 'u1', chunkSize: 40, received });
    if (method === 'PUT') {
      chunkAttempts++;
      const fault = options.faults?.[chunkAttempts];
      if (fault === 'network') throw new TypeError('offline');
      if (fault) return fault.clone();
      received = Number(new URL(url, 'http://x').searchParams.get('offset')) + size;
      return json({ received });
    }
    if (url.endsWith('/complete')) return json({ id: 'm1' }, 201);
    return new Response(null, { status: 204 });
  }) as typeof fetch;
  const offsets = () => calls.filter((c) => c.method === 'PUT').map((c) => Number(c.url.split('offset=')[1]));
  return { fetchImpl, calls, offsets };
}

const upload = (server: ReturnType<typeof fakeServer>, waits: number[] = []) => {
  const progress: [number, number][] = [];
  const task = createUpload(file, metadata, {
    fetch: server.fetchImpl,
    sleep: async (ms) => void waits.push(ms),
    onProgress: (sent, total) => progress.push([sent, total]),
  });
  return { task, progress };
};

describe('createUpload', () => {
  it('sends the file in chunks and returns the movie', async () => {
    const server = fakeServer();
    const { task, progress } = upload(server);
    await expect(task.start()).resolves.toEqual({ id: 'm1' });
    expect(server.offsets()).toEqual([0, 40, 80]);
    expect(progress.at(-1)).toEqual([100, 100]);
    expect(progress.every(([sent, total]) => sent <= total)).toBe(true);
  });

  it('starts from what the server already has', async () => {
    const server = fakeServer({ received: 40 });
    await upload(server).task.start();
    expect(server.offsets()).toEqual([40, 80]);
  });

  it('continues from the offset in a 409', async () => {
    const server = fakeServer({ faults: { 1: new Response(JSON.stringify({ error: 'x', received: 80 }), { status: 409 }) } });
    await upload(server).task.start();
    expect(server.offsets()).toEqual([0, 80]);
  });

  it('retries a network error with growing delays, then gives up', async () => {
    const server = fakeServer({ faults: Object.fromEntries([1, 2, 3, 4, 5, 6].map((n) => [n, 'network' as const])) });
    const waits: number[] = [];
    await expect(upload(server, waits).task.start()).rejects.toThrow(/reach/i);
    expect(server.offsets()).toEqual([0, 0, 0, 0, 0, 0]);
    expect(waits).toEqual([1000, 2000, 4000, 8000, 16000]);
  });

  it('recovers when a retry works', async () => {
    const server = fakeServer({ faults: { 2: 'network' } });
    await expect(upload(server).task.start()).resolves.toEqual({ id: 'm1' });
    expect(server.offsets()).toEqual([0, 40, 40, 80]);
  });

  it('does not retry a full disk, and shows its message', async () => {
    const server = fakeServer({ faults: { 1: new Response(JSON.stringify({ error: 'The disk is full.' }), { status: 507 }) } });
    await expect(upload(server).task.start()).rejects.toThrow('The disk is full.');
    expect(server.offsets()).toEqual([0]);
  });

  it('cancel removes the upload and stops sending', async () => {
    const server = fakeServer();
    const task = createUpload(file, metadata, {
      fetch: server.fetchImpl,
      onProgress: (sent) => {
        if (sent === 40) void task.cancel();
      },
    });
    await expect(task.start()).rejects.toThrow(/cancel/i);
    expect(server.offsets()).toEqual([0]);
    expect(server.calls.some((c) => c.method === 'DELETE' && c.url === '/api/uploads/u1')).toBe(true);
    expect(server.calls.some((c) => c.url.endsWith('/complete'))).toBe(false);
  });
});
