import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { createApp } from './app';
import { config } from './config';
import { createDb } from './db';

mkdirSync(path.dirname(config.databaseUrl.replace(/^file:/, '')), { recursive: true });
const db = createDb(config.databaseUrl);
const app = createApp({ db });

app.listen(config.port, '127.0.0.1', () => {
  console.log(`WatchTogether is running at http://localhost:${config.port}`);
});
