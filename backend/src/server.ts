import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { createApp } from './app';
import { config } from './config';
import { createDb } from './db';

mkdirSync(path.dirname(config.databaseUrl.replace(/^file:/, '')), { recursive: true });
const db = createDb(config.databaseUrl);
const app = createApp({ db, frontendUrl: config.frontendUrl });

const server = app.listen(config.port, '127.0.0.1', () => {
  console.log(`WatchTogether is running at http://localhost:${config.port}`);
});
// Next's live reload uses a WebSocket in development. Socket.IO handles its own path.
server.on('upgrade', (req, socket, head) => {
  if (!req.url?.startsWith('/socket.io')) app.locals.frontendUpgrade(req, socket, head);
});
