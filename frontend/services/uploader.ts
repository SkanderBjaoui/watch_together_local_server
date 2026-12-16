import type { MovieDto, MovieMetadata } from '@wt/shared';

export type FetchLike = (url: string, init?: RequestInit, onBytes?: (sent: number) => void) => Promise<Response>;

export class UploadError extends Error {
  constructor(
    message: string,
    public status = 0,
  ) {
    super(message);
  }
}

const RETRY_DELAYS = [1000, 2000, 4000, 8000, 16000];

/** fetch cannot report upload progress, so chunks go through XMLHttpRequest in the browser. */
export const browserFetch: FetchLike = (url, init = {}, onBytes) => {
  if (!(init.body instanceof Blob)) return fetch(url, init);
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open(init.method ?? 'PUT', url);
    request.setRequestHeader('content-type', 'application/octet-stream');
    request.upload.onprogress = (event) => onBytes?.(event.loaded);
    request.onload = () => resolve(new Response(request.responseText || null, { status: request.status }));
    request.onerror = () => reject(new TypeError('Network error'));
    request.onabort = () => reject(new DOMException('Aborted', 'AbortError'));
    init.signal?.addEventListener('abort', () => request.abort());
    request.send(init.body as Blob);
  });
};

export interface UploadOptions {
  fetch?: FetchLike;
  sleep?: (ms: number) => Promise<void>;
  onProgress?: (sent: number, total: number, bytesPerSecond: number) => void;
}

export function createUpload(file: File, metadata: MovieMetadata, options: UploadOptions = {}) {
  const send = options.fetch ?? browserFetch;
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const abort = new AbortController();
  let uploadId: string | undefined;
  let cancelled = false;
  let speed = 0;

  const stopIfCancelled = () => {
    if (cancelled) throw new UploadError('Upload cancelled');
  };
  const remove = async () => {
    if (uploadId) await send(`/api/uploads/${uploadId}`, { method: 'DELETE' }).catch(() => {});
  };
  const read = async (response: Response) => (await response.json().catch(() => ({}))) as Record<string, any>;

  async function call(url: string, init: RequestInit) {
    let response: Response;
    try {
      response = await send(url, init);
    } catch {
      stopIfCancelled();
      throw new UploadError('Can’t reach the server');
    }
    const body = await read(response);
    if (!response.ok) throw new UploadError(body.error ?? `The server answered ${response.status}`, response.status);
    return body;
  }

  /** Sends one chunk, retrying dropped connections, and returns how much the server now has. */
  async function sendChunk(offset: number, chunkSize: number): Promise<number> {
    const chunk = file.slice(offset, offset + chunkSize);
    for (let attempt = 0; ; attempt++) {
      stopIfCancelled();
      const started = performance.now();
      let failure: UploadError;
      try {
        const response = await send(
          `/api/uploads/${uploadId}/chunk?offset=${offset}`,
          { method: 'PUT', body: chunk, signal: abort.signal },
          (sent) => {
            const seconds = (performance.now() - started) / 1000;
            if (seconds > 0.3) speed = sent / seconds;
            options.onProgress?.(Math.min(offset + sent, file.size), file.size, speed);
          },
        );
        const body = await read(response);
        if (response.ok) {
          const seconds = Math.max((performance.now() - started) / 1000, 0.001);
          speed = chunk.size / seconds;
          return body.received;
        }
        if (response.status === 409 && typeof body.received === 'number' && body.received !== offset) {
          return body.received;
        }
        failure = new UploadError(body.error ?? `The server answered ${response.status}`, response.status);
        const worthRetrying = response.status === 409 || (response.status >= 500 && response.status !== 507);
        if (!worthRetrying) throw failure;
      } catch (error) {
        if (error instanceof UploadError) throw error;
        stopIfCancelled();
        failure = new UploadError('Can’t reach the server. Choose the file again later to resume.');
      }
      if (attempt >= RETRY_DELAYS.length) throw failure;
      await sleep(RETRY_DELAYS[attempt]);
    }
  }

  return {
    async start(): Promise<MovieDto> {
      const session = await call('/api/uploads', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ filename: file.name, size: file.size, lastModified: file.lastModified, metadata }),
      });
      uploadId = session.uploadId;
      if (cancelled) await remove();
      let offset: number = session.received;
      while (offset < file.size) {
        offset = await sendChunk(offset, session.chunkSize);
        options.onProgress?.(Math.min(offset, file.size), file.size, speed);
      }
      stopIfCancelled();
      return (await call(`/api/uploads/${uploadId}/complete`, { method: 'POST' })) as unknown as MovieDto;
    },

    async cancel(): Promise<void> {
      cancelled = true;
      abort.abort();
      await remove();
    },
  };
}
