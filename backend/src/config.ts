import path from 'node:path';

const backendDir = path.join(import.meta.dirname, '..');

export const config = {
  port: Number(process.env.PORT ?? 4000),
  frontendUrl: process.env.FRONTEND_URL ?? 'http://127.0.0.1:4001',
  databaseUrl:
    process.env.DATABASE_URL ?? `file:${path.join(backendDir, 'data', 'app.db').replaceAll('\\', '/')}`,
  defaultStorageRoot: process.env.STORAGE_ROOT ?? 'C:\\WatchTogether',
};
