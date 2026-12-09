import { useEffect, useMemo, useRef, useState } from 'react';
import { filterCommands, type Command } from '../lib/commands';
import { Icon } from './Icon';
import { NAV } from './nav';

export function buildCommands(paused: boolean, dark: boolean): Command[] {
  return [
    ...NAV.map<Command>((n) => ({
      id: `nav:${n.key}`,
      label: `Go to ${n.label}`,
      group: 'Navigate',
      keywords: n.key,
    })),
    {
      id: 'run:daily_pipeline',
      label: 'Run pipeline now',
      group: 'Workflows',
      keywords: 'collect score start',
    },
    { id: 'run:daily_digest', label: 'Send digest now', group: 'Workflows', keywords: 'telegram' },
    { id: 'run:weekly_summary', label: 'Send weekly summary', group: 'Workflows' },
    { id: 'pause', label: paused ? 'Resume the agent' : 'Pause the agent', group: 'Preferences' },
    {
      id: 'theme',
      label: dark ? 'Switch to light theme' : 'Switch to dark theme',
      group: 'Preferences',
      keywords: 'dark mode appearance',
    },
  ];
}

export function CommandPalette({
  open,
  commands,
  onClose,
  onRun,
}: {
  open: boolean;
  commands: Command[];
  onClose: () => void;
  onRun: (c: Command) => void;
}) {
  const [query, setQuery] = useState('');
  const [index, setIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const results = useMemo(() => filterCommands(commands, query), [commands, query]);

  useEffect(() => {
    if (open) {
      setQuery('');
      setIndex(0);
      inputRef.current?.focus();
    }
  }, [open]);

  if (!open) return null;

  const choose = (c: Command | undefined) => {
    if (!c) return;
    onClose();
    onRun(c);
  };
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') onClose();
    else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setIndex((i) => (results.length ? (i + 1) % results.length : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setIndex((i) => (results.length ? (i - 1 + results.length) % results.length : 0));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      choose(results[index]);
    }
  };

  return (
    <div className="fixed inset-0 z-[95] flex animate-fade-in items-start justify-center p-4 pt-[12vh]">
      <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" onClick={onClose} />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Command palette"
        onKeyDown={onKeyDown}
        className="relative w-full max-w-lg animate-slide-up overflow-hidden rounded-2xl border border-line bg-surface shadow-pop"
      >
        <div className="flex items-center gap-3 border-b border-line px-4">
          <Icon name="search" className="text-mute" />
          <input
            ref={inputRef}
            role="combobox"
            aria-expanded="true"
            aria-controls="palette-list"
            aria-activedescendant={results[index] ? `cmd-${results[index].id}` : undefined}
            className="w-full bg-transparent py-3.5 text-sm outline-none placeholder:text-mute"
            placeholder="Type a command or page…"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setIndex(0);
            }}
          />
          <span className="kbd">Esc</span>
        </div>
        <ul id="palette-list" role="listbox" className="max-h-80 overflow-y-auto p-2">
          {results.length === 0 && (
            <li className="px-3 py-6 text-center text-sm text-mute">No matching commands.</li>
          )}
          {results.map((c, i) => (
            <li
              key={c.id}
              id={`cmd-${c.id}`}
              role="option"
              aria-selected={i === index}
              onMouseMove={() => setIndex(i)}
              onClick={() => choose(c)}
              className={`flex cursor-pointer items-center justify-between rounded-lg px-3 py-2 text-sm ${
                i === index ? 'bg-brand/10 text-brand' : ''
              }`}
            >
              <span>{c.label}</span>
              <span className="text-xs text-mute">{c.group}</span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
