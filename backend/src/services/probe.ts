import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const run = promisify(execFile);

/** Demuxers FFmpeg may use on uploaded files. Playlists and concat scripts could read other local files. */
export const FORMAT_WHITELIST = 'mov,mp4,m4a,3gp,3g2,mj2,matroska,webm,avi,mpegts,asf,mpeg';

export interface ProbeResult {
  duration: number;
  container: string;
  videoCodec: string | null;
  audioCodec: string | null;
  pixelFormat: string | null;
  audioTracks: { index: number; codec: string; isDefault: boolean }[];
}

interface Stream {
  index: number;
  codec_type: string;
  codec_name?: string;
  pix_fmt?: string;
  disposition?: { default?: number; attached_pic?: number };
}

const NOTHING: ProbeResult = { duration: 0, container: '', videoCodec: null, audioCodec: null, pixelFormat: null, audioTracks: [] };

export async function probe(file: string): Promise<ProbeResult> {
  let output: { streams?: Stream[]; format?: { duration?: string; format_name?: string } };
  try {
    const { stdout } = await run(
      'ffprobe',
      ['-v', 'error', '-format_whitelist', FORMAT_WHITELIST, '-print_format', 'json', '-show_format', '-show_streams', file],
      { maxBuffer: 10 * 1024 * 1024, windowsHide: true },
    );
    output = JSON.parse(stdout);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') throw new Error('FFmpeg is not installed or not on the PATH');
    return NOTHING;
  }

  const streams = output.streams ?? [];
  // Cover art shows up as a video stream; it is not the film.
  const video = streams.find((s) => s.codec_type === 'video' && !s.disposition?.attached_pic);
  const audioTracks = streams
    .filter((s) => s.codec_type === 'audio')
    .map((s) => ({ index: s.index, codec: s.codec_name ?? 'unknown', isDefault: Boolean(s.disposition?.default) }));
  const audio = audioTracks.find((t) => t.isDefault) ?? audioTracks[0];

  return {
    duration: Number(output.format?.duration ?? 0) || 0,
    container: output.format?.format_name ?? '',
    videoCodec: video?.codec_name ?? null,
    audioCodec: audio?.codec ?? null,
    pixelFormat: video?.pix_fmt ?? null,
    audioTracks,
  };
}

/** Whether a browser can play the file as it is, after repackaging, or only after conversion. */
export function decidePlayback(p: ProbeResult, ext: string): 'direct' | 'remux' | 'needs_convert' {
  const kind = ext.toLowerCase();
  const audio = p.audioCodec;
  const eightBit = p.pixelFormat === 'yuv420p' || p.pixelFormat === 'yuvj420p';

  if (kind === '.mp4' || kind === '.m4v') {
    const videoPlays = (p.videoCodec === 'h264' && eightBit) || p.videoCodec === 'av1';
    if (videoPlays && (audio === null || audio === 'aac' || audio === 'mp3')) return 'direct';
  }
  if (kind === '.webm') {
    const videoPlays = ['vp8', 'vp9', 'av1'].includes(p.videoCodec ?? '');
    if (videoPlays && (audio === null || audio === 'opus' || audio === 'vorbis')) return 'direct';
  }
  return p.videoCodec === 'h264' && eightBit ? 'remux' : 'needs_convert';
}
