import { mkdtempSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { createDb } from '../../src/db';

const migrationsDir = path.join(import.meta.dirname, '../../prisma/migrations');

/** A fresh SQLite database file with every migration applied, in its own temp folder. */
export function createTestDbFile(): string {
  const file = path.join(mkdtempSync(path.join(tmpdir(), 'wt-db-')), 'test.db');
  const raw = new Database(file);
  const names = readdirSync(migrationsDir, { withFileTypes: true })
    .filter((e) => e.isDirectory())
    .map((e) => e.name)
    .sort();
  for (const name of names) raw.exec(readFileSync(path.join(migrationsDir, name, 'migration.sql'), 'utf8'));
  raw.close();
  return `file:${file}`;
}

export const createTestDb = async () => createDb(createTestDbFile());
