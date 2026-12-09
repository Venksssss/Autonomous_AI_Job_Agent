import { Icon } from './Icon';
import { NAV } from './nav';

export function NavList({
  active,
  collapsed,
  onNavigate,
}: {
  active: string;
  collapsed: boolean;
  onNavigate?: () => void;
}) {
  return (
    <nav aria-label="Main" className="flex flex-col gap-1 px-3">
      {NAV.map((item) => {
        const current = active === item.key;
        return (
          <a
            key={item.key}
            href={`#/${item.key}`}
            title={collapsed ? item.label : undefined}
            aria-current={current ? 'page' : undefined}
            onClick={onNavigate}
            className={`relative flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
              current ? 'bg-brand/10 text-brand' : 'text-mute hover:bg-surface2 hover:text-ink'
            } ${collapsed ? 'justify-center' : ''}`}
          >
            {current && (
              <span className="absolute -left-3 top-1/2 h-5 w-1 -translate-y-1/2 rounded-r bg-brand" />
            )}
            <Icon name={item.icon} />
            {!collapsed && <span className="truncate">{item.label}</span>}
          </a>
        );
      })}
    </nav>
  );
}

export function Brand({ collapsed }: { collapsed: boolean }) {
  return (
    <div className={`flex items-center gap-3 px-4 py-5 ${collapsed ? 'justify-center' : ''}`}>
      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-brand-strong to-brand-violet text-white shadow-md">
        <Icon name="sparkles" size={18} />
      </div>
      {!collapsed && (
        <div className="min-w-0">
          <div className="truncate font-semibold leading-tight">Job Hunt Agent</div>
          <div className="truncate text-xs text-mute">You apply, the agent prepares</div>
        </div>
      )}
    </div>
  );
}

export function Sidebar({
  active,
  collapsed,
  onToggle,
}: {
  active: string;
  collapsed: boolean;
  onToggle: () => void;
}) {
  return (
    <aside
      className={`sticky top-0 hidden h-screen shrink-0 flex-col border-r border-line bg-surface transition-[width] duration-200 md:flex ${
        collapsed ? 'w-[68px]' : 'w-60'
      }`}
    >
      <Brand collapsed={collapsed} />
      <NavList active={active} collapsed={collapsed} />
      <button
        onClick={onToggle}
        aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
        aria-expanded={!collapsed}
        className="btn btn-ghost mx-3 mt-auto mb-4 justify-start text-mute"
      >
        <Icon name="chevron" className={`transition-transform ${collapsed ? '' : 'rotate-180'}`} />
        {!collapsed && <span>Collapse</span>}
      </button>
    </aside>
  );
}
