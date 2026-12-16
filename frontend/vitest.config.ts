import path from 'node:path';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: { alias: { '@': import.meta.dirname + path.sep } },
  test: { environment: 'node', include: ['tests/**/*.test.ts'] },
});
