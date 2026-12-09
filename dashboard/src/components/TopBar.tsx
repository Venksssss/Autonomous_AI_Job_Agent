import { useState, type FormEvent } from 'react';
import { Icon } from './Icon';
import { AgentStatusPill } from './AgentStatusPill';
import { NAV } from './nav';

export function TopBar({
  section,
  isDetail,
  dark,
  onToggleTheme,
  onOpenPalette,
  onOpenMenu,
}: {
  section: string;
  isDetail: boolean;
  dark: boolean;
  onToggleTheme: () => void;
  onOpenPalette: () => void;
  onOpenMenu: () => void;
}) {
  const [q, setQ] = useState('');
  const page = NAV.find((n) => n.key === section)?.label ?? 'Not found';

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const term = q.trim();
    window.location.hash = term ? `#/jobs?q=${encodeURIComponent(term)}` : '#/jobs';
    setQ('');
  };

  return (
    <header className="sticky top-0 z-30 flex h-14 items-center gap-3 border-b border-line bg-surface/80 px-4 backdrop-blur md:px-6">
      <button
        className="btn btn-ghost btn-sm md:hidden"
        aria-label="Open navigation"
        onClick={onOpenMenu}
      >
        <Icon name="menu" size={20} />
      </button>
      <nav aria-label="Breadcrumb" className="hidden min-w-0 items-center gap-1.5 text-sm sm:flex">
        <span className="text-mute">Agent</span>
        <Icon name="chevron" size={14} className="text-mute" />
        {isDetail ? (
          <>
            <a href="#/jobs" className="text-mute hover:text-ink">
              Jobs
            </a>
            <Icon name="chevron" size={14} className="text-mute" />
            <span className="font-medium">Job detail</span>
          </>
        ) : (
          <span className="truncate font-medium">{page}</span>
        )}
      </nav>
      <form onSubmit={submit} role="search" className="relative ml-auto w-full max-w-xs">
        <Icon
          name="search"
          size={16}
          className="absolute left-3 top-1/2 -translate-y-1/2 text-mute"
        />
        <input
          className="input pl-9"
          type="search"
          aria-label="Search jobs"
          placeholder="Search jobs…"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
      </form>
      <button
        className="btn hidden lg:inline-flex"
        onClick={onOpenPalette}
        aria-label="Open command palette"
      >
        <Icon name="command" size={14} />
        <span className="kbd">Ctrl K</span>
      </button>
      <AgentStatusPill />
      <button
        className="btn btn-ghost btn-sm"
        onClick={onToggleTheme}
        aria-label={dark ? 'Switch to light theme' : 'Switch to dark theme'}
        title={dark ? 'Light theme' : 'Dark theme'}
      >
        <Icon name={dark ? 'sun' : 'moon'} size={18} />
      </button>
    </header>
  );
}
