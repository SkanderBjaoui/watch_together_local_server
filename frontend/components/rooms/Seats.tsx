'use client';

import type { RoomState } from '@wt/shared';

/** Who is in the room, one seat each. */
export function Seats({ state, userId }: { state: RoomState; userId: string }) {
  return (
    <ul className="flex flex-wrap gap-2" aria-label="In this room">
      {state.members.map((member) => {
        const status = !member.connected ? 'Away' : !member.ready && state.phase !== 'playing' ? 'Loading' : 'Watching';
        return (
          <li key={member.userId} className="flex items-center gap-3 rounded-xl bg-surface px-4 py-2.5">
            <span
              aria-hidden
              className={`size-2.5 rounded-full ${member.connected ? (member.userId === userId ? 'bg-beam' : 'bg-guest') : 'bg-line'} ${
                status === 'Loading' ? 'animate-pulse' : ''
              }`}
            />
            <span>
              <span dir="auto" className="block text-sm font-semibold">
                {member.displayName}
              </span>
              <span className="block text-xs text-muted">
                <span>{status}</span>
                {member.userId === state.hostId && <span>, host</span>}
              </span>
            </span>
          </li>
        );
      })}
    </ul>
  );
}
