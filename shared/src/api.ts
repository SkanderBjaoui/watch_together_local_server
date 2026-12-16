export type Role = 'admin' | 'member';

export interface UserDto {
  id: string;
  username: string;
  displayName: string;
  role: Role;
  hasAvatar: boolean;
}

export type Playback = 'direct' | 'preparing' | 'ready' | 'needs_convert' | 'failed';

export interface MovieDto {
  id: string;
  displayName: string;
  originalFilename: string;
  description: string | null;
  releaseYear: number | null;
  genre: string | null;
  duration: number;
  fileSize: number;
  mimeType: string;
  videoCodec: string | null;
  audioCodec: string | null;
  playback: Playback;
  /** Has a file a browser can play right now, even while another copy is being made. */
  playable: boolean;
  /** Changes whenever the file served for this film changes. */
  version: number;
  playbackError: string | null;
  prepareProgress: number;
  hasPoster: boolean;
  /** A repackaged or converted copy exists and is what plays. */
  hasPreparedCopy: boolean;
  uploadedById: string | null;
  createdAt: string;
}

export interface MovieMetadata {
  displayName: string;
  description?: string;
  releaseYear?: number;
  genre?: string;
}

export interface UploadDto {
  uploadId: string;
  filename: string;
  size: number;
  received: number;
  displayName: string;
}

export const VIDEO_EXTENSIONS = ['.mp4', '.mkv', '.avi', '.mov', '.webm', '.m4v', '.ts', '.wmv', '.mpg'];

export interface SubtitleDto {
  id: string;
  movieId: string;
  displayName: string;
  language: string | null;
  format: 'vtt' | 'ass';
  originalFilename: string;
  uploadedById: string | null;
}

export type SubtitleSize = 'small' | 'medium' | 'large';
export type SubtitleBackground = 'none' | 'semi' | 'solid';

export interface SubtitleStyle {
  size: SubtitleSize;
  color: string;
  background: SubtitleBackground;
}

export interface MoviePrefDto {
  selectedSubtitleId: string | null;
  subtitleSettings: SubtitleStyle | null;
  lastPosition: number;
}

export interface UserSettingsDto {
  volume: number;
  muted: boolean;
  playbackRate: number;
  subtitleSize: SubtitleSize;
  subtitleColor: string;
  subtitleBackground: SubtitleBackground;
}

export interface RoomDto {
  id: string;
  name: string;
  inviteCode: string;
  needsPassword: boolean;
  hostId: string;
  hostName: string;
  movie: MovieDto | null;
  /** Whether you may connect without giving the password again. */
  isMember: boolean;
  /** Display names of the people connected right now. */
  viewers: string[];
}

export interface DashboardDto {
  continueWatching: { movie: MovieDto; position: number }[];
  recentlyAdded: MovieDto[];
  recentlyWatched: MovieDto[];
  recentRooms: RoomDto[];
  /** A room someone is connected to right now. */
  activeRoom: RoomDto | null;
}

export interface StatusDto {
  /** `folder` is sent to the admin only. */
  storage: { folder?: string; usedBytes: number; freeBytes: number | null };
  server: { uptime: number; version: string; ffmpeg: string | null };
  tailscale: { installed: boolean; running: boolean; url: string | null };
  conversionEnabled: boolean;
}
