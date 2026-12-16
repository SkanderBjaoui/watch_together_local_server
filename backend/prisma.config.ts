import path from 'node:path';
import { defineConfig } from 'prisma/config';

const fallback = `file:${path.join(import.meta.dirname, 'data', 'app.db').replaceAll('\\', '/')}`;

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations' },
  datasource: { url: process.env.DATABASE_URL ?? fallback },
});
