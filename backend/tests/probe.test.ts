import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { decidePlayback, probe, type ProbeResult } from '../src/services/probe';
import { makeVideo, tempDir } from './helpers/media';

const result = (videoCodec: string, audioCodec: string | null, pixelFormat = 'yuv420p'): ProbeResult => ({
  duration: 10,
  container: 'x',
  videoCodec,
  audioCodec,
  pixelFormat,
  audioTracks: audioCodec ? [{ index: 1, codec: audioCodec, isDefault: true }] : [],
});

describe('decidePlayback', () => {
  it.each([
    ['.mp4', result('h264', 'aac'), 'direct'],
    ['.m4v', result('h264', 'mp3'), 'direct'],
    ['.mp4', result('h264', null), 'direct'],
    ['.mp4', result('av1', 'aac', 'yuv420p10le'), 'direct'],
    ['.webm', result('vp9', 'opus'), 'direct'],
    ['.webm', result('vp8', 'vorbis'), 'direct'],
    ['.mp4', result('h264', 'ac3'), 'remux'],
    ['.mkv', result('h264', 'aac'), 'remux'],
    ['.avi', result('h264', 'mp3'), 'remux'],
    ['.mov', result('h264', 'aac'), 'remux'],
    ['.mkv', result('h264', 'aac', 'yuv420p10le'), 'needs_convert'],
    ['.mp4', result('h264', 'aac', 'yuv420p10le'), 'needs_convert'],
    ['.mp4', result('hevc', 'aac'), 'needs_convert'],
    ['.avi', result('mpeg4', 'mp3'), 'needs_convert'],
    ['.mkv', result('vp9', 'opus'), 'needs_convert'],
  ])('%s %o', (ext, info, expected) => {
    expect(decidePlayback(info as ProbeResult, ext as string)).toBe(expected);
  });
});

describe('probe', () => {
  const dir = tempDir();
  let twoTracks: string;
  beforeAll(() => {
    twoTracks = makeVideo(path.join(dir, 'two.mkv'), { audioTracks: 2, defaultAudio: 1 });
  });

  it('reads codecs, duration and every audio track', async () => {
    const info = await probe(twoTracks);
    expect(info.videoCodec).toBe('h264');
    expect(info.audioCodec).toBe('aac');
    expect(info.pixelFormat).toBe('yuv420p');
    expect(info.duration).toBeGreaterThan(0.5);
    expect(info.audioTracks.map((t) => t.isDefault)).toEqual([false, true]);
  });

  it('reports no video for a text file', async () => {
    const fake = path.join(dir, 'fake.mp4');
    writeFileSync(fake, 'hello, I am not a film');
    expect((await probe(fake)).videoCodec).toBeNull();
  });

  it('will not follow a script that points at another file', async () => {
    const script = path.join(dir, 'script.mp4');
    writeFileSync(script, 'ffconcat version 1.0\nfile two.mkv\n');
    expect((await probe(script)).videoCodec).toBeNull();
  });
});
