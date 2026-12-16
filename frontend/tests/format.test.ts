import { describe, expect, it } from 'vitest';
import { formatBytes, formatDuration, guessMetadata, guessSubtitle } from '../services/format';

describe('format', () => {
  it('writes durations like a player does', () => {
    expect(formatDuration(0)).toBe('0:00');
    expect(formatDuration(65.9)).toBe('1:05');
    expect(formatDuration(10140)).toBe('2:49:00');
  });

  it('writes sizes in the nearest unit', () => {
    expect(formatBytes(900)).toBe('900 B');
    expect(formatBytes(1536)).toBe('1.5 KB');
    expect(formatBytes(2.5 * 1024 ** 3)).toBe('2.5 GB');
  });

  it('suggests a name and year from a release filename', () => {
    expect(guessMetadata('interstellar_2014_1080p_bluray.mkv')).toEqual({ displayName: 'Interstellar', releaseYear: 2014 });
    expect(guessMetadata('The.Grand.Budapest.Hotel.(2014).mp4')).toEqual({ displayName: 'The Grand Budapest Hotel', releaseYear: 2014 });
    expect(guessMetadata('holiday video.mov')).toEqual({ displayName: 'Holiday video', releaseYear: undefined });
    expect(guessMetadata('1917.mkv')).toEqual({ displayName: '1917', releaseYear: undefined });
  });
});

describe('guessSubtitle', () => {
  it('suggests a name and language from the filename', () => {
    expect(guessSubtitle('interstellar.2014.eng.srt')).toEqual({ displayName: 'English', language: 'en' });
    expect(guessSubtitle('interstellar.fr.srt')).toEqual({ displayName: 'Français', language: 'fr' });
    expect(guessSubtitle('film_arabic.ass')).toEqual({ displayName: 'العربية', language: 'ar' });
    expect(guessSubtitle('My cut v2.vtt')).toEqual({ displayName: 'My cut v2', language: '' });
  });
});
