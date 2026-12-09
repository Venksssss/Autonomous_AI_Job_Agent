import { Icon, Spinner } from '../Icon';
import { useAgentActions } from '../../lib/useAgentActions';
import { useAgentStatus } from '../../lib/useAgentStatus';

function greeting(d = new Date()): string {
  const h = d.getHours();
  return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
}

export function Hero() {
  const { status, health } = useAgentStatus();
  const { run } = useAgentActions();
  const pendingName = run.isPending ? run.variables : null;
  const busy = run.isPending || status.state === 'running';
  const sub = {
    idle: 'The agent is idle and ready. Run the pipeline to collect and score new jobs.',
    running: `${status.label}. Progress updates below every few seconds.`,
    paused: 'The agent is paused. Scheduled runs are skipped until you resume it.',
    error: 'The API is not reachable right now. Check that core-api is running.',
  }[status.state];

  return (
    <section className="relative overflow-hidden rounded-2xl border border-line bg-gradient-to-br from-brand/15 via-surface to-brand-violet/10 p-6 shadow-card">
      <div className="flex flex-wrap items-center justify-between gap-5">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold tracking-tight">{greeting()}.</h1>
          <p className="mt-1 max-w-xl text-sm text-mute">{sub}</p>
          {health.data?.demo && (
            <p className="mt-2 inline-block rounded-md bg-warn/10 px-2 py-1 text-xs text-warn">
              Demo mode: fixtures and a fake LLM. Nothing is sent to real services.
            </p>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            className="btn btn-primary"
            disabled={busy}
            onClick={() => run.mutate('daily_pipeline')}
          >
            {pendingName === 'daily_pipeline' || status.state === 'running' ? (
              <Spinner />
            ) : (
              <Icon name="play" size={15} />
            )}
            Run pipeline
          </button>
          <button className="btn" disabled={busy} onClick={() => run.mutate('daily_digest')}>
            {pendingName === 'daily_digest' ? <Spinner /> : <Icon name="send" size={15} />}
            Send digest
          </button>
          <button
            className="btn btn-ghost"
            disabled={busy}
            onClick={() => run.mutate('weekly_summary')}
          >
            Weekly summary
          </button>
        </div>
      </div>
    </section>
  );
}
