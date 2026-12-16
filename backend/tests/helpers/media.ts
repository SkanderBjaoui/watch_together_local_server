import { execFileSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

export const tempDir = (prefix = 'wt-') => mkdtempSync(path.join(tmpdir(), prefix));

export interface VideoOptions {
  vcodec?: string;
  acodec?: string | null;
  seconds?: number;
  pixFmt?: string;
  /** Number of audio tracks; the one at `defaultAudio` is flagged as default. */
  audioTracks?: number;
  defaultAudio?: number;
}

/** Writes a tiny real video with FFmpeg. */
export function makeVideo(out: string, options: VideoOptions = {}): string {
  const { vcodec = 'libx264', acodec = 'aac', seconds = 1, pixFmt = 'yuv420p', audioTracks = 1, defaultAudio = 0 } = options;
  const args = ['-y', '-v', 'error', '-f', 'lavfi', '-i', `testsrc=size=160x90:rate=10:duration=${seconds}`];
  const tracks = acodec ? audioTracks : 0;
  for (let i = 0; i < tracks; i++) args.push('-f', 'lavfi', '-i', `sine=frequency=${300 + i * 100}:duration=${seconds}`);
  args.push('-map', '0:v');
  for (let i = 0; i < tracks; i++) args.push('-map', `${i + 1}:a`);
  args.push('-c:v', vcodec, '-pix_fmt', pixFmt);
  if (tracks) {
    args.push('-c:a', acodec!);
    for (let i = 0; i < tracks; i++) args.push(`-disposition:a:${i}`, i === defaultAudio ? 'default' : '0');
  }
  args.push(out);
  execFileSync('ffmpeg', args);
  return out;
}
