export function Funnel({ stages }: { stages: { stage: string; count: number }[] }) {
  const max = Math.max(1, ...stages.map((s) => s.count));
  return (
    <ol className="space-y-2">
      {stages.map((s, i) => {
        const prev = stages[i - 1]?.count;
        const conv = prev ? Math.round((s.count / prev) * 100) : null;
        return (
          <li key={s.stage} className="flex items-center gap-3 text-sm">
            <span className="w-24 shrink-0 text-mute">{s.stage}</span>
            <div className="h-7 flex-1 rounded-lg bg-surface2">
              <div
                className="flex h-full items-center rounded-lg bg-gradient-to-r from-brand-strong to-brand-violet px-2 text-xs font-semibold text-white transition-[width] duration-500"
                style={{ width: `${Math.max(6, (s.count / max) * 100)}%`, opacity: 1 - i * 0.07 }}
              >
                {s.count}
              </div>
            </div>
            <span className="w-12 shrink-0 text-right text-xs text-mute">
              {conv === null ? '' : `${conv}%`}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
