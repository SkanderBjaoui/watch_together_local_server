'use client';

import { useEffect, useRef, useState, type Dispatch, type FormEvent, type SetStateAction } from 'react';
import type { Room } from '@/hooks/useRoom';
import { notify } from '@/services/notify';

const HIDE_AFTER_MS = 5000;
const SHOWN_MESSAGES = 6;
const TYPING_EVERY_MS = 1000;

/** Chat over the film. It blurs into the background once neither person has typed or sent for a while. */
export function RoomChat({
  room,
  userId,
  draft,
  setDraft,
}: {
  room: Room;
  userId: string;
  /** Held by the room, so it outlives the player. */
  draft: string;
  setDraft: Dispatch<SetStateAction<string>>;
}) {
  const [shown, setShown] = useState(false);
  /** Rises when this person touches the box. */
  const [stir, setStir] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const toldAt = useRef(0);
  const list = useRef<HTMLUListElement>(null);
  const lastId = room.messages.at(-1)?.id;
  const wake = () => setStir((n) => n + 1);
  const writing = draft !== '';
  const heard = useRef(room.typed);
  const seen = useRef(lastId);

  // A message that lands while the chat is in the background is worth telling about.
  useEffect(() => {
    const message = room.messages.at(-1);
    if (!message || message.id === seen.current) return;
    seen.current = message.id;
    if (message.userId !== userId && (!shown || document.hidden)) void notify(message.displayName, message.text);
  }, [lastId]);

  useEffect(() => {
    const onlyTyping = heard.current !== room.typed;
    heard.current = room.typed;
    // Their typing keeps an open chat open; only a sent message brings it back.
    if (onlyTyping && !shown) return;
    if (!lastId && !room.typed && !stir && !writing) return;
    setShown(true);
    // Something half written stays put until it is sent or cleared.
    if (writing) return;
    const timer = setTimeout(() => {
      setShown(false);
      // So that space and the other player keys work again.
      input.current?.blur();
    }, HIDE_AFTER_MS);
    return () => clearTimeout(timer);
  }, [lastId, room.typed, stir, writing]);

  // The newest message is in view until someone scrolls back.
  useEffect(() => {
    list.current?.scrollTo(0, list.current.scrollHeight);
  }, [lastId]);

  // A new film brings a new player. Carry on writing, or the next keys would drive the film.
  useEffect(() => {
    if (draft) input.current?.focus();
  }, []);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const text = draft.trim();
    if (!text) return;
    setDraft('');
    // Put back if it did not get through, unless something else has been written since.
    if (!(await room.say(text))) setDraft((now) => now || text);
  };

  return (
    <div
      data-testid="room-chat"
      data-shown={shown}
      // Pressing anywhere on the chat starts writing.
      onClick={() => input.current?.focus()}
      className={`absolute top-2 right-2 flex w-[min(18rem,60%)] flex-col max-sm:z-10 gap-1 text-sm transition-[opacity,filter] ${shown ? '' : 'opacity-50 blur-[2px]'}`}
    >
      <form onSubmit={submit}>
        <input
          ref={input}
          aria-label="Chat message"
          placeholder="Say something"
          dir="auto"
          autoComplete="off"
          enterKeyHint="send"
          maxLength={500}
          value={draft}
          onFocus={wake}
          onPointerDown={wake}
          onChange={(e) => {
            // A space pressed to pause the film must not count as writing.
            setDraft(e.target.value.trimStart());
            wake();
            if (Date.now() - toldAt.current >= TYPING_EVERY_MS) {
              toldAt.current = Date.now();
              room.send('chat:typing');
            }
          }}
          onKeyDown={(e) => {
            // Enter that only finishes composing a word must not send it.
            if (e.key === 'Enter' && e.nativeEvent.isComposing) e.preventDefault();
            if (e.key === 'Escape') e.currentTarget.blur();
          }}
          className="w-full rounded-lg bg-black/70 px-2.5 py-1.5 text-base sm:text-sm ring-1 ring-white/20 placeholder:text-white/60 focus:ring-beam focus:outline-none"
        />
      </form>
      {/* Newest at the bottom; a long message can be scrolled back. */}
      <ul
        ref={list}
        role="log"
        aria-label="Chat"
        onScroll={wake}
        className={`max-h-20 space-y-1 overflow-y-auto overscroll-contain sm:max-h-32 ${shown ? '' : 'pointer-events-none'}`}
      >
        {room.messages.slice(-SHOWN_MESSAGES).map((m) => (
          <li key={m.id} dir="auto" className="rounded-lg bg-black/70 px-2.5 py-1 break-words">
            <bdi className="font-semibold text-beam">{m.userId === userId ? 'You' : m.displayName}</bdi>
            <span className="font-semibold text-beam">: </span>
            {m.text}
          </li>
        ))}
      </ul>
    </div>
  );
}
