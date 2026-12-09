import { useQuery } from '@tanstack/react-query';
import { api } from './lib/api';
import { Spinner } from './components/Icon';
import Welcome from './pages/Welcome';
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { parseHash } from './lib/format';
import { useHash, useLocalStorage } from './lib/hooks';
import { useTheme } from './lib/useTheme';
import { useAgentActions } from './lib/useAgentActions';
import { useAgentStatus } from './lib/useAgentStatus';
import type { Command } from './lib/commands';
import { ErrorBoundary } from './components/ErrorBoundary';
import { Drawer } from './components/Overlays';
import { Brand, NavList, Sidebar } from './components/Sidebar';
import { TopBar } from './components/TopBar';
import { CommandPalette, buildCommands } from './components/CommandPalette';
import Overview from './pages/Overview';
import Jobs from './pages/Jobs';
import JobDetail from './pages/JobDetail';
import Pipeline from './pages/Pipeline';
import Insights from './pages/Insights';
import Knowledge from './pages/Knowledge';
import Settings from './pages/Settings';

function Route({ parts }: { parts: string[] }): ReactNode {
  const [section, id] = parts;
  if (section === undefined || section === '') return <Overview />;
  if (section === 'jobs' && id) return <JobDetail id={id} />;
  if (section === 'jobs') return <Jobs />;
  if (section === 'pipeline') return <Pipeline />;
  if (section === 'insights') return <Insights />;
  if (section === 'knowledge') return <Knowledge />;
  if (section === 'settings') return <Settings />;
  return <p className="text-mute">Page not found.</p>;
}

export default function App() {
  const hash = useHash();
  const parts = useMemo(() => parseHash(hash), [hash]);
  const active = parts[0] ?? '';
  const { resolved, toggle } = useTheme();
  const [sidebar, setSidebar] = useLocalStorage<'open' | 'collapsed'>('jh-sidebar', 'open');
  const [menuOpen, setMenuOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const { run, pause } = useAgentActions();
  const { settings } = useAgentStatus();
  const paused = settings.data?.paused ?? false;
  const profile = useQuery({ queryKey: ['profile'], queryFn: api.profile });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((o) => !o);
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  // Scroll to top on page change.
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [active]);

  const commands = useMemo(() => buildCommands(paused, resolved === 'dark'), [paused, resolved]);
  const runCommand = useCallback(
    (c: Command) => {
      if (c.id.startsWith('nav:')) window.location.hash = `#/${c.id.slice(4)}`;
      else if (c.id.startsWith('run:')) run.mutate(c.id.slice(4));
      else if (c.id === 'pause') pause.mutate(!paused);
      else if (c.id === 'theme') toggle();
    },
    [run, pause, paused, toggle],
  );

  // Resume first: until one is on file the whole app is replaced by the upload screen.
  if (profile.isLoading)
    return (
      <div className="flex min-h-screen items-center justify-center" role="status">
        <Spinner size={24} />
      </div>
    );
  if (profile.data && !profile.data.hasResume) return <Welcome profile={profile.data} />;

  return (
    <div className="flex min-h-screen">
      <a
        href="#main"
        onClick={(e) => {
          e.preventDefault();
          document.getElementById('main')?.focus();
        }}
        className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[200] focus:rounded-lg focus:bg-surface focus:px-3 focus:py-2"
      >
        Skip to content
      </a>
      <Sidebar
        active={active}
        collapsed={sidebar === 'collapsed'}
        onToggle={() => setSidebar(sidebar === 'collapsed' ? 'open' : 'collapsed')}
      />
      <Drawer open={menuOpen} onClose={() => setMenuOpen(false)} title="Navigation" side="left">
        <div className="-mx-5 -mt-5">
          <Brand collapsed={false} />
          <NavList active={active} collapsed={false} onNavigate={() => setMenuOpen(false)} />
        </div>
      </Drawer>
      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar
          section={active}
          isDetail={active === 'jobs' && parts.length > 1}
          dark={resolved === 'dark'}
          onToggleTheme={toggle}
          onOpenPalette={() => setPaletteOpen(true)}
          onOpenMenu={() => setMenuOpen(true)}
        />
        <main
          id="main"
          tabIndex={-1}
          className="mx-auto w-full min-w-0 max-w-[1400px] flex-1 p-4 outline-none md:p-6"
        >
          {/* Keyed by route so navigating away clears a previous page's error. */}
          <ErrorBoundary key={parts.join('/')}>
            <Route parts={parts} />
          </ErrorBoundary>
        </main>
      </div>
      <CommandPalette
        open={paletteOpen}
        commands={commands}
        onClose={() => setPaletteOpen(false)}
        onRun={runCommand}
      />
    </div>
  );
}
