import type { JobDetail } from '../../lib/api';
import { Callout, EmptyState, ScoreRing, SectionCard } from '../ui';
import { Icon } from '../Icon';

function Chips({ items, tone }: { items: string[]; tone: 'ok' | 'bad' }) {
  if (items.length === 0) return <p className="text-sm text-mute">None.</p>;
  const cls = tone === 'ok' ? 'border-ok/30 bg-ok/10 text-ok' : 'border-bad/30 bg-bad/10 text-bad';
  return (
    <div className="flex flex-wrap gap-1.5">
      {items.map((s) => (
        <span key={s} className={`chip ${cls}`}>
          <Icon name={tone === 'ok' ? 'check' : 'x'} size={11} />
          {s}
        </span>
      ))}
    </div>
  );
}

export function FitPanel({ match }: { match: JobDetail['match'] }) {
  if (!match) {
    return (
      <SectionCard title="Fit">
        <EmptyState icon="sparkles" title="Not scored yet">
          The agent scores eligible jobs on its next run.
        </EmptyState>
      </SectionCard>
    );
  }
  return (
    <SectionCard title="Fit">
      <div className="space-y-5">
        <div className="flex items-center gap-5">
          <ScoreRing score={match.score} size={96} />
          <div className="min-w-0">
            <p className="text-sm">{match.summary}</p>
            <p className="mt-1 text-xs text-mute">Experience: {match.experienceFit}</p>
          </div>
        </div>
        {match.redFlags.length > 0 && (
          <Callout tone="bad" title="Red flags">
            <ul className="list-inside list-disc">
              {match.redFlags.map((f) => (
                <li key={f}>{f}</li>
              ))}
            </ul>
          </Callout>
        )}
        <div>
          <h3 className="label">Matched skills</h3>
          <Chips items={match.matchedSkills} tone="ok" />
        </div>
        <div>
          <h3 className="label">Missing skills</h3>
          <Chips items={match.missingSkills} tone="bad" />
        </div>
        {match.requirementsSummary && (
          <div>
            <h3 className="label">Requirements</h3>
            <p className="text-sm text-mute">{match.requirementsSummary}</p>
          </div>
        )}
      </div>
    </SectionCard>
  );
}
