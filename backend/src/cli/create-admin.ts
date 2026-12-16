import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { createInterface } from 'node:readline/promises';
import { Writable } from 'node:stream';
import { ZodError } from 'zod';
import { config } from '../config';
import { createDb } from '../db';
import { createUser } from '../services/auth';

let hidden = false;
const output = new Writable({
  write(chunk, _encoding, done) {
    if (!hidden) process.stdout.write(chunk);
    done();
  },
});
const rl = createInterface({ input: process.stdin, output, terminal: process.stdin.isTTY });

mkdirSync(path.dirname(config.databaseUrl.replace(/^file:/, '')), { recursive: true });
const db = createDb(config.databaseUrl);

// Lines are queued from the start: rl.question() drops any that arrive before it is asked,
// which happens when answers are pasted together.
const lines = rl[Symbol.asyncIterator]();
async function ask(prompt: string, secret = false): Promise<string> {
  process.stdout.write(prompt);
  hidden = secret;
  const { value, done } = await lines.next();
  hidden = false;
  if (secret) process.stdout.write('\n');
  if (done) throw new Error('Cancelled');
  return value;
}

try {
  const username = await ask('Username: ');
  const displayName = await ask('Display name: ');
  const password = await ask('Password (8+ characters, not shown): ', true);
  const user = await createUser(db, { username, displayName, password, role: 'admin' });
  console.log(`Admin "${user.username}" created.`);
} catch (error) {
  console.error(error instanceof ZodError ? error.issues[0].message : (error as Error).message);
  process.exitCode = 1;
} finally {
  rl.close();
  await db.$disconnect();
}
