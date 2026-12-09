import type { ReactNode } from 'react';
import { ApiError } from '../lib/api';
import { STATUS_LABELS, scoreTone } from '../lib/format';
import { Icon, type IconName } from './Icon';

export function PageHeader({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">
        <h1 className="truncate text-2xl font-semibold tracking-tight">{title}</h1>
        {subtitle && <p className="mt-0.5 text-sm text-mute">{subtitle}</p>}
      </div>
      {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
    </div>
  );
}

export function Skeleton({ className = 'h-4 w-full' }: { className?: string }) {
  return <div className={`skeleton ${className}`} aria-hidden="true" />;
}

export function SkeletonRows({
  rows = 5,
  className = 'h-12',
}: {
  rows?: number;
  className?: string;
}) {
  return (
    <div className="space-y-2" role="status" aria-label="Loading">
      {Array.from({ length: rows }, (_, i) => (
        <Skeleton key={i} className={`${className} w-full`} />
      ))}
    </div>
  );
}

export function Loading({ label = 'Loading…' }: { label?: string }) {
  return (
    <div role="status" aria-label={label} className="space-y-3 py-2">
      <Skeleton className="h-8 w-1/3" />
      <Skeleton className="h-32 w-full" />
      <Skeleton className="h-32 w-full" />
    </div>
  );
}

export function EmptyState({
  icon = 'sparkles',
  title,
  children,
  action,
}: {
  icon?: IconName;
  title: string;
  children?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center px-4 py-10 text-center">
      <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-brand/10 text-brand">
        <Icon name={icon} size={22} />
      </div>
      <p className="font-medium">{title}</p>
      {children && <p className="mt-1 max-w-sm text-sm text-mute">{children}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function ErrorBox({ error }: { error: unknown }) {
  const message =
    error instanceof ApiError
      ? `${error.message} (${error.status})`
      : error instanceof Error
        ? error.message
        : 'Something went wrong.';
  return (
    <div
      role="alert"
      className="flex items-start gap-2 rounded-lg border border-bad/30 bg-bad/10 px-4 py-3 text-sm text-bad"
    >
      <Icon name="alert" size={16} className="mt-0.5" />
      <span>{message}</span>
    </div>
  );
}

export function Callout({
  tone,
  icon = 'alert',
  title,
  children,
}: {
  tone: 'warn' | 'bad' | 'info' | 'ok';
  icon?: IconName;
  title?: string;
  children?: ReactNode;
}) {
  const cls = {
    warn: 'border-warn/30 bg-warn/10 text-warn',
    bad: 'border-bad/30 bg-bad/10 text-bad',
    info: 'border-info/30 bg-info/10 text-info',
    ok: 'border-ok/30 bg-ok/10 text-ok',
  }[tone];
  return (
    <div className={`flex items-start gap-3 rounded-xl border px-4 py-3 text-sm ${cls}`}>
      <Icon name={icon} size={18} className="mt-0.5" />
      <div className="min-w-0">
        {title && <p className="font-semibold">{title}</p>}
        {children && <div className="text-ink/90">{children}</div>}
      </div>
    </div>
  );
}

const TONE = {
  high: { text: 'text-ok', badge: 'bg-ok/10 text-ok' },
  mid: { text: 'text-warn', badge: 'bg-warn/10 text-warn' },
  low: { text: 'text-bad', badge: 'bg-bad/10 text-bad' },
  none: { text: 'text-mute', badge: 'bg-mute/10 text-mute' },
} as const;

export function ScoreBadge({ score }: { score: number | null }) {
  return (
    <span
      className={`inline-block min-w-[2.5rem] rounded-md px-2 py-0.5 text-center text-xs font-semibold tabular-nums ${TONE[scoreTone(score)].badge}`}
    >
      {score === null ? '—' : score}
    </span>
  );
}

export function ScoreRing({ score, size = 40 }: { score: number | null; size?: number }) {
  const stroke = Math.max(3, size / 11);
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const pct = score === null ? 0 : Math.max(0, Math.min(100, score));
  return (
    <div
      className={`relative shrink-0 ${TONE[scoreTone(score)].text}`}
      style={{ width: size, height: size }}
      role="img"
      aria-label={score === null ? 'Not scored' : `Score ${score} of 100`}
    >
      <svg width={size} height={size} className="-rotate-90">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke="currentColor"
          strokeOpacity={0.15}
          strokeWidth={stroke}
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke="currentColor"
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - pct / 100)}
          className="transition-[stroke-dashoffset] duration-500"
        />
      </svg>
      <span
        className="absolute inset-0 flex items-center justify-center font-semibold tabular-nums text-ink"
        style={{ fontSize: size * 0.32 }}
      >
        {score === null ? '—' : score}
      </span>
    </div>
  );
}

const STATUS_TONE: Record<string, string> = {
  new: 'border-mute/30 bg-mute/10 text-mute',
  filtered_out: 'border-mute/30 bg-mute/10 text-mute',
  eligible: 'border-info/30 bg-info/10 text-info',
  scored: 'border-brand/30 bg-brand/10 text-brand',
  notified: 'border-brand-violet/30 bg-brand-violet/10 text-brand-violet',
  saved: 'border-warn/30 bg-warn/10 text-warn',
  skipped: 'border-mute/30 bg-mute/10 text-mute',
  applied: 'border-ok/30 bg-ok/10 text-ok',
  interviewing: 'border-info/30 bg-info/10 text-info',
  offer: 'border-ok/40 bg-ok/15 text-ok',
  rejected: 'border-bad/30 bg-bad/10 text-bad',
};

export function StatusBadge({ status }: { status: string }) {
  return (
    <span className={`chip ${STATUS_TONE[status] ?? STATUS_TONE.new}`}>
      {STATUS_LABELS[status] ?? status}
    </span>
  );
}

// Column header accent dots for the board and filter chips.
export const STATUS_DOT: Record<string, string> = {
  scored: 'bg-brand',
  notified: 'bg-brand-violet',
  saved: 'bg-warn',
  applied: 'bg-ok',
  interviewing: 'bg-info',
  offer: 'bg-ok',
  rejected: 'bg-bad',
  skipped: 'bg-mute',
};

const SOURCE_COLORS: Record<string, string> = {
  greenhouse: 'bg-emerald-600',
  lever: 'bg-sky-600',
  ashby: 'bg-violet-600',
  arbeitnow: 'bg-orange-600',
  remoteok: 'bg-rose-600',
  remotive: 'bg-teal-600',
  adzuna: 'bg-blue-600',
  jooble: 'bg-fuchsia-600',
};

export function SourceAvatar({ source, size = 24 }: { source: string; size?: number }) {
  return (
    <span
      title={source}
      className={`inline-flex shrink-0 items-center justify-center rounded-md font-semibold uppercase text-white ${SOURCE_COLORS[source] ?? 'bg-slate-500'}`}
      style={{ width: size, height: size, fontSize: size * 0.45 }}
    >
      {source.slice(0, 2)}
    </span>
  );
}

export function Tooltip({ text, children }: { text: string; children: ReactNode }) {
  return (
    <span className="group relative inline-flex">
      {children}
      <span
        role="tooltip"
        className="pointer-events-none absolute left-1/2 top-full z-50 mt-1.5 -translate-x-1/2 whitespace-nowrap rounded-md bg-ink px-2 py-1 text-xs font-medium text-app opacity-0 shadow-pop transition-opacity group-focus-within:opacity-100 group-hover:opacity-100"
      >
        {text}
      </span>
    </span>
  );
}

export function Toggle({
  checked,
  onChange,
  label,
  disabled,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors disabled:opacity-50 ${checked ? 'bg-warn' : 'bg-mute/40'}`}
    >
      <span
        className={`inline-block h-5 w-5 rounded-full bg-white shadow transition-transform ${checked ? 'translate-x-[22px]' : 'translate-x-0.5'}`}
      />
    </button>
  );
}

export function ProgressBar({ percent, label }: { percent: number; label: string }) {
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={percent}
      className="h-2 overflow-hidden rounded-full bg-surface2"
    >
      <div
        className="h-full rounded-full bg-gradient-to-r from-brand-strong to-brand-violet transition-[width] duration-500"
        style={{ width: `${percent}%` }}
      />
    </div>
  );
}

export function SectionCard({
  title,
  action,
  children,
  className = '',
}: {
  title: string;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={`card ${className}`}>
      <div className="mb-4 flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}
