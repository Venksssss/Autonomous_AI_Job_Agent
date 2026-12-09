import type { Insights, Run } from '../../lib/api';
import { Icon, type IconName } from '../Icon';
import { Skeleton } from '../ui';
import { Sparkline } from './Sparkline';

interface Kpi {
  label: string;
  value: number;
  icon: IconName;
  hint: string;
  delta: number | null;
  series: number[];
  tone: 'brand' | 'violet' | 'info' | 'ok';
}

// Total jobs fetched per day across sources, oldest first.
export function dailyTotals(rows: Insights['jobsPerSourcePerDay']): number[] {
  const byDay = new Map<string, number>();
  for (const r of rows) byDay.set(r.day, (byDay.get(r.day) ?? 0) + r.count);
  return [...byDay.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([, n]) => n);
}

function scoredPerRun(runs: Run[]): number[] {
  return runs
    .filter((r) => typeof r.counts.scored === 'number')
    .map((r) => r.counts.scored as number)
    .reverse();
}

function lastDelta(series: number[]): number | null {
  const [prev, last] = series.slice(-2);
  return prev === undefined || last === undefined ? null : last - prev;
}

export function KpiCards({ insights, runs }: { insights: Insights | undefined; runs: Run[] }) {
  if (!insights) {
    return (
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-32" />
        ))}
      </div>
    );
  }
  const count = (stage: string) => insights.funnel.find((f) => f.stage === stage)?.count ?? 0;
  const fetched = count('Fetched');
  const daily = dailyTotals(insights.jobsPerSourcePerDay);
  const scoredSeries = scoredPerRun(runs);
  const pct = (n: number) =>
    fetched > 0 ? `${Math.round((n / fetched) * 100)}% of fetched` : 'No jobs yet';
  const kpis: Kpi[] = [
    {
      label: 'Jobs fetched',
      value: fetched,
      icon: 'briefcase',
      hint: 'per day sparkline',
      delta: lastDelta(daily),
      series: daily,
      tone: 'brand',
    },
    {
      label: 'Scored',
      value: insights.totals.matches,
      icon: 'sparkles',
      hint: 'scored per run',
      delta: lastDelta(scoredSeries),
      series: scoredSeries,
      tone: 'violet',
    },
    {
      label: 'Notified',
      value: count('Notified'),
      icon: 'bell',
      hint: pct(count('Notified')),
      delta: null,
      series: [],
      tone: 'info',
    },
    {
      label: 'Applied',
      value: count('Applied'),
      icon: 'check',
      hint: 'You apply yourself',
      delta: null,
      series: [],
      tone: 'ok',
    },
  ];
  return (
    <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
      {kpis.map((k) => (
        <div key={k.label} className="card flex flex-col gap-1 p-4">
          <div className="flex items-center justify-between text-mute">
            <span className="text-xs font-medium uppercase tracking-wide">{k.label}</span>
            <Icon name={k.icon} size={16} />
          </div>
          <div className="flex items-baseline gap-2">
            <span className="text-3xl font-semibold tabular-nums">{k.value}</span>
            {k.delta !== null && k.delta !== 0 && (
              <span className={`text-xs font-medium ${k.delta > 0 ? 'text-ok' : 'text-bad'}`}>
                {k.delta > 0 ? '+' : ''}
                {k.delta}
              </span>
            )}
          </div>
          <div className="text-xs text-mute">{k.hint}</div>
          <div className="mt-1 h-8">
            <Sparkline data={k.series} tone={k.tone} />
          </div>
        </div>
      ))}
    </div>
  );
}
