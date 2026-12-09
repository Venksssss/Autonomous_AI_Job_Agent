import { Area, AreaChart, ResponsiveContainer } from 'recharts';
import { useChartColors, type ChartColors } from '../../lib/chartTheme';

export function Sparkline({
  data,
  tone = 'brand',
}: {
  data: number[];
  tone?: 'brand' | 'violet' | 'info' | 'ok';
}) {
  const colors: ChartColors = useChartColors();
  const color = colors[tone];
  if (data.length < 2) return <div className="h-8" />;
  const rows = data.map((v, i) => ({ i, v }));
  const id = `spark-${tone}`;
  return (
    <div className="h-8 w-full" aria-hidden="true">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={rows} margin={{ top: 2, right: 0, bottom: 0, left: 0 }}>
          <defs>
            <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={color} stopOpacity={0.4} />
              <stop offset="100%" stopColor={color} stopOpacity={0} />
            </linearGradient>
          </defs>
          <Area
            type="monotone"
            dataKey="v"
            stroke={color}
            strokeWidth={1.8}
            fill={`url(#${id})`}
            isAnimationActive={false}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}
