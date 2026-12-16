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
