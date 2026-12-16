'use client';

import { Check } from 'lucide-react';
import type { SubtitleDto, SubtitleStyle } from '@wt/shared';

const colors = [
  { value: '#ffffff', name: 'White' },
  { value: '#ffe45c', name: 'Yellow' },
  { value: '#7fe3ff', name: 'Blue' },
  { value: '#9dffa0', name: 'Green' },
];

function Choice<T extends string>({ label, options, value, onChange }: { label: string; options: T[]; value: T; onChange(v: T): void }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="text-muted">{label}</span>
      <div className="flex gap-1">
        {options.map((option) => (
          <button
            key={option}
            onClick={() => onChange(option)}
            aria-pressed={option === value}
            className={`rounded-md px-2 py-1 capitalize ${option === value ? 'bg-beam text-beam-ink' : 'bg-raised'}`}
          >
            {option}
          </button>
        ))}
      </div>
    </div>
  );
}

export function SubtitleMenu({
  subtitles,
  selected,
  style,
  onSelect,
  onStyle,
}: {
  subtitles: SubtitleDto[];
  selected: string | null;
  style: SubtitleStyle;
  onSelect(id: string | null): void;
  onStyle(style: SubtitleStyle): void;
}) {
  const current = subtitles.find((s) => s.id === selected);
  const item = (id: string | null, label: string) => (
    <li key={id ?? 'off'}>
      <button
        role="menuitemradio"
        aria-checked={id === (current?.id ?? null)}
        onClick={() => onSelect(id)}
        className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left hover:bg-raised"
      >
        <Check aria-hidden className={`size-4 shrink-0 text-beam ${id === (current?.id ?? null) ? '' : 'invisible'}`} />
        <span dir="auto" className="truncate">
          {label}
        </span>
      </button>
    </li>
  );

  return (
    <div className="max-h-[55vh] w-72 max-w-[85vw] space-y-3 overflow-y-auto rounded-xl bg-surface p-3 text-sm ring-1 ring-line">
      <ul role="menu" aria-label="Subtitles">
        {item(null, 'Off')}
        {subtitles.map((s) => item(s.id, s.displayName))}
      </ul>
      {subtitles.length === 0 && <p className="px-2 text-muted">Add subtitles from the film’s page.</p>}
      {current?.format === 'vtt' && (
        <div className="space-y-2 border-t border-line px-2 pt-3">
          <Choice label="Size" options={['small', 'medium', 'large']} value={style.size} onChange={(size) => onStyle({ ...style, size })} />
          <Choice label="Background" options={['none', 'semi', 'solid']} value={style.background} onChange={(background) => onStyle({ ...style, background })} />
          <div className="flex items-center justify-between gap-3">
            <span className="text-muted">Color</span>
            <div className="flex gap-2">
              {colors.map((c) => (
                <button
                  key={c.value}
                  aria-label={c.name}
                  aria-pressed={style.color === c.value}
                  onClick={() => onStyle({ ...style, color: c.value })}
                  className={`size-6 rounded-full ${style.color === c.value ? 'ring-2 ring-beam ring-offset-2 ring-offset-surface' : ''}`}
                  style={{ background: c.value }}
                />
              ))}
            </div>
          </div>
        </div>
      )}
      {current?.format === 'ass' && <p className="border-t border-line px-2 pt-3 text-muted">This subtitle keeps its own styling.</p>}
    </div>
  );
}
