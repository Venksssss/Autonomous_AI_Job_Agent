import { useQuery } from '@tanstack/react-query';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { api } from '../lib/api';
import { useChartColors } from '../lib/chartTheme';
import { Funnel } from '../components/Funnel';
import { GradientDef, ThemedTooltip, axisProps } from '../components/ChartParts';
import { EmptyState, ErrorBox, Loading, PageHeader, SectionCard } from '../components/ui';

export default function Insights() {
  const q = useQuery({ queryKey: ['insights'], queryFn: api.insights });
  const c = useChartColors();

  if (q.isPending) return <Loading />;
  if (q.isError) return <ErrorBox error={q.error} />;
  const data = q.data;

  // Pivot [{day, source, count}] into [{day, <source>: count}] for a stacked chart.
  const sources = [...new Set(data.jobsPerSourcePerDay.map((r) => r.source))];
  const days = [...new Set(data.jobsPerSourcePerDay.map((r) => r.day))].sort();
  const perDay = days.map((day) => {
    const row: Record<string, string | number> = { day };
    for (const s of sources)
      row[s] = data.jobsPerSourcePerDay.find((r) => r.day === day && r.source === s)?.count ?? 0;
    return row;
  });

  const totals = [
    ['Jobs stored', data.totals.jobs],
    ['Filtered out', data.totals.filteredOut],
    ['Scored', data.totals.matches],
  ] as const;
  const grid = <CartesianGrid stroke={c.grid} strokeDasharray="3 3" vertical={false} />;

  return (
    <>
      <PageHeader title="Insights" subtitle="How jobs flow through the agent." />
      {data.totals.jobs === 0 && (
        <div className="card mb-6">
          <EmptyState icon="chart" title="No data yet">
            Run the pipeline to see charts.
          </EmptyState>
        </div>
      )}
      <div className="mb-6 grid grid-cols-3 gap-4">
        {totals.map(([label, value]) => (
          <div key={label} className="card p-4">
            <div className="text-xs font-medium uppercase tracking-wide text-mute">{label}</div>
            <div className="mt-1 text-3xl font-semibold tabular-nums">{value}</div>
          </div>
        ))}
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <SectionCard title="Funnel">
          <Funnel stages={data.funnel} />
        </SectionCard>

        <SectionCard title="Score distribution">
          <div className="h-64" role="img" aria-label="Histogram of job scores">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.scoreDistribution}>
                <defs>
                  <GradientDef id="g-score" color={c.violet} />
                </defs>
                {grid}
                <XAxis dataKey="bucket" {...axisProps(c)} />
                <YAxis allowDecimals={false} {...axisProps(c)} width={32} />
                <Tooltip content={<ThemedTooltip />} cursor={{ fill: c.grid, opacity: 0.4 }} />
                <Bar dataKey="count" name="Jobs" fill="url(#g-score)" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </SectionCard>

        <SectionCard title="Most common missing skills">
          {data.topMissingSkills.length === 0 ? (
            <EmptyState icon="book" title="No skill gaps recorded yet" />
          ) : (
            <div className="h-64" role="img" aria-label="Most common missing skills">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data.topMissingSkills} layout="vertical" margin={{ left: 8 }}>
                  <defs>
                    <GradientDef id="g-skill" color={c.warn} />
                  </defs>
                  <CartesianGrid stroke={c.grid} strokeDasharray="3 3" horizontal={false} />
                  <XAxis type="number" allowDecimals={false} {...axisProps(c)} />
                  <YAxis type="category" dataKey="skill" width={110} {...axisProps(c)} />
                  <Tooltip content={<ThemedTooltip />} cursor={{ fill: c.grid, opacity: 0.4 }} />
                  <Bar dataKey="count" name="Jobs" fill="url(#g-skill)" radius={[0, 6, 6, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </SectionCard>

        <SectionCard title="Jobs per source per day (IST)">
          {perDay.length === 0 ? (
            <EmptyState icon="briefcase" title="No jobs fetched yet" />
          ) : (
            <div className="h-64" role="img" aria-label="Jobs fetched per source per day">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={perDay}>
                  {grid}
                  <XAxis dataKey="day" {...axisProps(c)} />
                  <YAxis allowDecimals={false} {...axisProps(c)} width={32} />
                  <Tooltip content={<ThemedTooltip />} cursor={{ fill: c.grid, opacity: 0.4 }} />
                  <Legend wrapperStyle={{ fontSize: 12, color: c.text }} />
                  {sources.map((s, i) => (
                    <Bar
                      key={s}
                      dataKey={s}
                      stackId="a"
                      fill={c.series[i % c.series.length]}
                      radius={i === sources.length - 1 ? [4, 4, 0, 0] : 0}
                    />
                  ))}
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </SectionCard>
      </div>
    </>
  );
}
