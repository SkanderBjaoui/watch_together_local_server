// The ASS subtitle renderer chooses its WebAssembly module at run time, which Next's bundler cannot
// follow, so its worker is bundled here into plain static files under public/jassub.
import { copyFile, mkdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { build } from 'esbuild';

const require = createRequire(import.meta.url);
const dist = path.dirname(require.resolve('jassub'));
const out = path.join(import.meta.dirname, '..', 'public', 'jassub');
await mkdir(out, { recursive: true });

await build({
  entryPoints: [path.join(dist, 'worker', 'worker.js')],
  outfile: path.join(out, 'worker.js'),
  bundle: true,
  format: 'esm',
  platform: 'browser',
  logLevel: 'warning',
});

for (const file of ['jassub-worker.js', 'jassub-worker.wasm', 'jassub-worker-modern.js', 'jassub-worker-modern.wasm']) {
  await copyFile(path.join(dist, 'wasm', file), path.join(out, file));
}
