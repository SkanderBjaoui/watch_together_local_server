/** What the server and the players say to each other. */

export type Phase = 'paused' | 'waiting' | 'playing';

export interface RoomMemberState {
  userId: string;
  displayName: string;
  connected: boolean;
  /** Has loaded enough to play from the current position. */
  ready: boolean;
}

export interface RoomState {
  roomId: string;
  movieId: string | null;
  /** The film's file version; players reload when it changes. */
  movieVersion: number;
  seq: number;
  /** What the viewers asked for. */
  intent: 'play' | 'pause';
  /** What the players should be doing now. 'waiting' means someone is still loading. */
  phase: Phase;
  /** Seconds into the film at anchorServerTime. */
  position: number;
  /** Server clock in ms. May be slightly in the future so both players start together. */
  anchorServerTime: number;
  /** Rises whenever everyone has to confirm they are ready again. */
  loadId: number;
  hostId: string;
  members: RoomMemberState[];
  /** Who may seek and change the film right now. */
  controllers: string[];
}

/** Passed on as it arrives; the server keeps none of it. */
export interface ChatMessage {
  id: string;
  userId: string;
  displayName: string;
  text: string;
}

export type RoomEventType = 'play' | 'pause' | 'seek' | 'movie' | 'wait' | 'resume' | 'join' | 'leave' | 'host';

export interface RoomEvent {
  type: RoomEventType;
  state: RoomState;
  serverTime: number;
  by: string | null;
}
