import { spawn } from 'node:child_process';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { createDb } from '../src/db';
import { verifyPassword } from '../src/services/auth';
import { createTestDbFile } from './helpers/app';

const backend = path.join(import.meta.dirname, '..');

/** Runs the command and types the answers the way a pipe or a fast typist would. */
function createAdmin(url: string, answers: string[]) {
  const child = spawn(process.execPath, ['--import', 'tsx', 'src/cli/create-admin.ts'], {
    cwd: backend,
    env: { ...process.env, DATABASE_URL: url },
  });
  let output = '';
  child.stdout.on('data', (d) => (output += d));
  child.stderr.on('data', (d) => (output += d));
  child.stdin.end(answers.map((a) => `${a}\n`).join(''));
  return new Promise<{ code: number | null; output: string }>((resolve) => child.on('close', (code) => resolve({ code, output })));
}

describe('create-admin', () => {
  it('creates an admin from the three answers without echoing the password', async () => {
    const url = createTestDbFile();
    const result = await createAdmin(url, ['boss', 'The Boss', 'correct horse battery']);
    expect(result.output).toContain('Admin "boss" created.');
    expect(result.output).not.toContain('correct horse battery');
    expect(result.code).toBe(0);
    const db = createDb(url);
    const user = await db.user.findUnique({ where: { username: 'boss' } });
    expect(user).toMatchObject({ role: 'admin', displayName: 'The Boss' });
    expect(await verifyPassword(user!.passwordHash, 'correct horse battery')).toBe(true);
    await db.$disconnect();
  }, 30_000);

  it('says what is wrong with a short password', async () => {
    const result = await createAdmin(createTestDbFile(), ['boss', 'The Boss', 'short']);
    expect(result.output).toContain('at least 8 characters');
    expect(result.code).toBe(1);
  }, 30_000);
});
