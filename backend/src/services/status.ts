import { execFile } from 'node:child_process';
import { readdir, stat } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import type { StatusDto } from '@wt/shared';
import { freeBytes } from '../storage/space';
import { STORAGE_FOLDERS } from '../storage/paths';

const run = promisify(execFile);

export function parseTailscale(statusJson: string): { running: boolean; url: string | null } {
  try {
    const status = JSON.parse(statusJson) as { BackendState?: string; Self?: { DNSName?: string } };
    const running = status.BackendState === 'Running';
    const name = status.Self?.DNSName?.replace(/\.$/, '');
    return { running, url: running && name ? `https://${name}` : null };
  } catch {
    return { running: false, url: null };
  }
}

export async function tailscaleStatus(): Promise<StatusDto['tailscale']> {
  // The installer does not always add Tailscale to the PATH of programs already running.
  const places = ['tailscale', path.join(process.env.ProgramFiles ?? 'C:\\Program Files', 'Tailscale', 'tailscale.exe')];
  for (const program of places) {
    try {
      const { stdout } = await run(program, ['status', '--json'], { timeout: 3000 });
      return { installed: true, ...parseTailscale(stdout) };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') return { installed: true, running: false, url: null };
    }
  }
  return { installed: false, running: false, url: null };
}

let ffmpeg: Promise<string | null> | undefined;
export function ffmpegVersion(): Promise<string | null> {
  ffmpeg ??= run('ffmpeg', ['-version'], { timeout: 5000 }).then(
    ({ stdout }) => /^ffmpeg version (\S+)/.exec(stdout)?.[1] ?? 'installed',
    () => null,
  );
  return ffmpeg;
}

async function folderSize(dir: string): Promise<number> {
  const entries = await readdir(dir, { recursive: true, withFileTypes: true }).catch(() => []);
  let total = 0;
  for (const entry of entries) {
    if (entry.isFile()) total += (await stat(path.join(entry.parentPath, entry.name)).catch(() => ({ size: 0 }))).size;
  }
  return total;
}

export async function storageUsage(root: string): Promise<{ usedBytes: number; freeBytes: number | null }> {
  const sizes = await Promise.all(STORAGE_FOLDERS.map((folder) => folderSize(path.join(root, folder))));
  return {
    usedBytes: sizes.reduce((a, b) => a + b, 0),
    // The folder does not exist until the first upload, or its drive may be unplugged.
    freeBytes: await freeBytes(root).catch(() => freeBytes(path.parse(root).root).catch(() => null)),
  };
}
