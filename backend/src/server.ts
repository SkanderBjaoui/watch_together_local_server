import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { createApp } from './app';
import { config } from './config';
import { createDb } from './db';
import { recoverPreparations } from './services/prepare';
import { cleanupStaleUploads } from './services/uploads';

mkdirSync(path.dirname(config.databaseUrl.replace(/^file:/, '')), { recursive: true });
const db = createDb(config.databaseUrl);
await recoverPreparations(db);
const app = createApp({ db, frontendUrl: config.frontendUrl });

const server = app.listen(config.port, '127.0.0.1', () => {
  console.log(`WatchTogether is running at http://localhost:${config.port}`);
});
app.locals.rooms.attach(server);
// Next's live reload uses a WebSocket in development. Socket.IO handles its own path.
server.on('upgrade', (req, socket, head) => {
  if (!req.url?.startsWith('/socket.io')) app.locals.frontendUpgrade(req, socket, head);
});

const tidy = () => cleanupStaleUploads(db).catch((error) => console.error('Upload cleanup failed', error));
void tidy();
setInterval(tidy, 24 * 60 * 60 * 1000).unref();
// Large files on a slow link take longer than Node's five-minute default per request.
server.requestTimeout = 30 * 60 * 1000;
