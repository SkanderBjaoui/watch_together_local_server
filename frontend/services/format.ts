export function formatDuration(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds || 0));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = String(total % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
}

export function formatBytes(bytes: number): string {
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  return `${unit ? value.toFixed(1) : Math.round(value)} ${units[unit]}`;
}

/** A first guess for the upload form; the user can change it. */
export function guessMetadata(filename: string): { displayName: string; releaseYear: number | undefined } {
  const base = filename.replace(/\.[^.]+$/, '').replace(/[._]+/g, ' ').trim();
  const match = base.match(/^(.+?)[\s(\[-]+((?:19|20)\d{2})(?:[\s)\]-]|$)/);
  const name = (match ? match[1] : base).trim();
  return {
    displayName: name.charAt(0).toUpperCase() + name.slice(1),
    releaseYear: match ? Number(match[2]) : undefined,
  };
}

export const LANGUAGES = [
  { code: 'en', name: 'English', words: ['en', 'eng', 'english'] },
  { code: 'fr', name: 'Français', words: ['fr', 'fre', 'fra', 'french', 'francais', 'français'] },
  { code: 'ar', name: 'العربية', words: ['ar', 'ara', 'arabic'] },
  { code: 'ar-TN', name: 'Arabic (Tunisian)', words: ['tn', 'tunisian'] },
  { code: 'es', name: 'Español', words: ['es', 'spa', 'spanish'] },
  { code: 'de', name: 'Deutsch', words: ['de', 'ger', 'deu', 'german'] },
  { code: 'it', name: 'Italiano', words: ['it', 'ita', 'italian'] },
];

export function guessSubtitle(filename: string): { displayName: string; language: string } {
  const base = filename.replace(/\.[^.]+$/, '');
  const last = base.split(/[._\s-]+/).at(-1)?.toLowerCase() ?? '';
  const language = LANGUAGES.find((l) => l.words.includes(last));
  return language ? { displayName: language.name, language: language.code } : { displayName: base, language: '' };
}
