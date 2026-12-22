'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import { estimateOffset, type ChatMessage, type RoomEvent, type RoomState } from '@wt/shared';

export type Connection = 'connecting' | 'online' | 'offline' | 'replaced' | 'closed';

export interface Room {
  state: RoomState | undefined;
  send(event: string, payload?: object): void;
  /** Sends a chat message; false when it cannot be shown to have arrived. */
  say(text: string): Promise<boolean>;
  /** The server's clock, as best we can tell. */
  serverNow(): number;
  connection: Connection;
  /** Rises on every (re)join, so anything already reported must be sent again. */
  session: number;
  error: string | undefined;
  /** Recent chat, newest last. It lives only as long as this page. */
  messages: ChatMessage[];
  /** Rises each time the other person types. */
  typed: number;
  /** Take the room back after it was opened somewhere else. */
  reconnect(): void;
}

const PING_EVERY_MS = 30_000;
const KEPT_MESSAGES = 50;

export function useRoom(code: string): Room {
  const [state, setState] = useState<RoomState>();
  const [connection, setConnection] = useState<Connection>('connecting');
  const [session, setSession] = useState(0);
  const [error, setError] = useState<string>();
  const [attempt, setAttempt] = useState(0);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [typed, setTyped] = useState(0);
  const socket = useRef<Socket>(undefined);
  const offset = useRef(0);

  useEffect(() => {
    const s = io({ reconnectionDelayMax: 3000 });
    socket.current = s;
    let seq = -1;
    let samples: { t0: number; t1: number; serverTime: number }[] = [];
    let timer: ReturnType<typeof setInterval>;
    // Names this page across its own reconnects. Only a fresh open may take the room from another screen.
    const client = Math.random().toString(36).slice(2);
    let joined = false;
    setConnection('connecting');

    const ping = async () => {
      const t0 = Date.now();
      const reply = (await s.timeout(3000).emitWithAck('clock:ping', {}).catch(() => null)) as { serverTime: number } | null;
      if (!reply) return;
      samples = [...samples, { t0, t1: Date.now(), serverTime: reply.serverTime }].slice(-10);
      offset.current = estimateOffset(samples);
    };
    const apply = (next: RoomState) => {
      // Older news can arrive late; it must never undo newer.
      if (next.seq < seq) return;
      seq = next.seq;
      setState(next);
    };

    s.on('connect', async () => {
      samples = [];
      for (let i = 0; i < 5; i++) await ping();
      clearInterval(timer);
      timer = setInterval(ping, PING_EVERY_MS);
      const request = { code, client, takeover: !joined };
      const reply = (await s.timeout(10_000).emitWithAck('room:join', request).catch(() => null)) as {
        ok: boolean;
        replaced?: boolean;
        state?: RoomState;
        error?: string;
      } | null;
      if (reply?.replaced) {
        setConnection('replaced');
        return void s.disconnect();
      }
      if (!reply?.ok) return setError(reply?.error ?? 'The room did not answer. Reload the page.');
      // The server may have restarted and begun counting from an earlier number.
      seq = -1;
      apply(reply.state!);
      joined = true;
      setError(undefined);
      setConnection('online');
      setSession((n) => n + 1);
    });
    s.on('room:event', (event: RoomEvent) => apply(event.state));
    s.on('chat:message', (message: ChatMessage) => setMessages((all) => [...all, message].slice(-KEPT_MESSAGES)));
    s.on('chat:typing', () => setTyped((n) => n + 1));
    s.on('room:replaced', () => {
      setConnection('replaced');
      s.disconnect();
    });
    s.on('room:closed', () => {
      setConnection('closed');
      s.disconnect();
    });
    s.on('disconnect', (reason) => {
      if (reason !== 'io client disconnect') setConnection('offline');
      if (reason === 'io server disconnect') s.connect();
    });
    s.on('connect_error', (e) => {
      // The server refuses the handshake once the session has ended.
      if (e.message === 'Please sign in') location.assign('/login');
      else setConnection('offline');
    });

    return () => {
      clearInterval(timer);
      s.disconnect();
    };
  }, [code, attempt]);

  return {
    state,
    connection,
    session,
    error,
    messages,
    typed,
    send: useCallback((event, payload = {}) => {
      // Nothing is queued while offline: a stale command must not fire on reconnect.
      if (socket.current?.connected) socket.current.emit(event, payload);
    }, []),
    say: useCallback(async (text) => {
      const s = socket.current;
      if (!s?.connected) return false;
      const reply = (await s.timeout(5000).emitWithAck('chat:send', { text }).catch(() => null)) as { ok: boolean } | null;
      return Boolean(reply?.ok);
    }, []),
    serverNow: useCallback(() => Date.now() + offset.current, []),
    reconnect: useCallback(() => setAttempt((n) => n + 1), []),
  };
}
