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

try {
  const username = await rl.question('Username: ');
  const displayName = await rl.question('Display name: ');
  process.stdout.write('Password (8+ characters, not shown): ');
  hidden = true;
  const password = await rl.question('');
  hidden = false;
  process.stdout.write('\n');
  const user = await createUser(db, { username, displayName, password, role: 'admin' });
  console.log(`Admin "${user.username}" created.`);
} catch (error) {
  hidden = false;
  console.error(error instanceof ZodError ? error.issues[0].message : (error as Error).message);
  process.exitCode = 1;
} finally {
  rl.close();
  await db.$disconnect();
}
