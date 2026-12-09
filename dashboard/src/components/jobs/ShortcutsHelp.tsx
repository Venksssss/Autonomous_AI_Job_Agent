import { useState } from 'react';
import { Icon } from '../Icon';

const KEYS: [string, string][] = [
  ['j / k', 'Next / previous job'],
  ['Enter', 'Open job'],
  ['s', 'Save'],
  ['a', 'Mark applied'],
  ['x', 'Skip'],
];

export function ShortcutsHelp() {
  const [open, setOpen] = useState(false);
  return (
    <div className="relative">
      <button
        className="btn"
        aria-expanded={open}
        aria-haspopup="true"
        onClick={() => setOpen(!open)}
        onBlur={() => setOpen(false)}
      >
        <Icon name="help" size={15} /> Shortcuts
      </button>
      {open && (
        <div
          role="dialog"
          aria-label="Keyboard shortcuts"
          className="absolute right-0 top-full z-40 mt-2 w-60 animate-fade-in rounded-xl border border-line bg-surface p-3 shadow-pop"
        >
          <ul className="space-y-1.5 text-sm">
            {KEYS.map(([k, d]) => (
              <li key={k} className="flex items-center justify-between">
                <span className="text-mute">{d}</span>
                <span className="kbd">{k}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
