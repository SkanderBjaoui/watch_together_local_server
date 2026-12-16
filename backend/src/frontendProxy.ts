import type { ServerResponse } from 'node:http';
import { createProxyMiddleware } from 'http-proxy-middleware';

/** Forwards page requests to Next.js, so the whole app lives at one address. */
export function createFrontendProxy(target: string) {
  return createProxyMiddleware({
    target,
    changeOrigin: false,
    on: {
      error: (_err, _req, res) => {
        const response = res as ServerResponse;
        if (typeof response.writeHead !== 'function') return void res.end(); // a WebSocket socket
        if (!response.headersSent) response.writeHead(502, { 'content-type': 'text/plain; charset=utf-8' });
        response.end('The app is still starting. Refresh in a few seconds.');
      },
    },
  });
}
