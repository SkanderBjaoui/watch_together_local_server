// Starts the app on a fresh database and storage folder under e2e/.sandbox. Used by the browser tests.
import { execSync, spawn } from 'node:child_process';
import { mkdirSync, rmSync } from 'node:fs';
import path from 'node:path';

const root = path.join(import.meta.dirname, '..');
const sandbox = path.join(import.meta.dirname, '.sandbox');
rmSync(sandbox, { recursive: true, force: true, maxRetries: 5 });
mkdirSync(path.join(sandbox, 'storage'), { recursive: true });

const env = {
  ...process.env,
  DATABASE_URL: `file:${path.join(sandbox, 'app.db').replaceAll('\\', '/')}`,
  STORAGE_ROOT: path.join(sandbox, 'storage'),
};

const run = (command: string) => execSync(command, { cwd: root, env, stdio: ['ignore', 'ignore', 'inherit'] });
run('npm run build');
run('npm run db:migrate -w backend');
run('npx -w backend tsx ../e2e/seed.ts');

spawn('npm start', { cwd: root, env, stdio: 'inherit', shell: true });
