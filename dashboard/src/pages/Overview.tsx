import { useQuery } from '@tanstack/react-query';
import { api } from '../lib/api';
import { DEFAULT_BATCH_SIZE } from '../lib/settingsDraft';
import { useTabVisible } from '../lib/hooks';
import { ErrorBox } from '../components/ui';
import { Icon } from '../components/Icon';
import { Hero } from '../components/overview/Hero';
import { KpiCards } from '../components/overview/KpiCards';
import { PipelineStepper } from '../components/overview/PipelineStepper';
import { TopMatches } from '../components/overview/TopMatches';
import { RunTimeline } from '../components/overview/RunTimeline';

export default function Overview() {
  const visible = useTabVisible();
  const insights = useQuery({ queryKey: ['insights'], queryFn: api.insights });
  const runs = useQuery({
    queryKey: ['runs'],
    queryFn: () => api.runs(10),
    refetchInterval: visible ? 5000 : false,
  });
  const profile = useQuery({ queryKey: ['profile'], queryFn: api.profile });
  const settings = useQuery({ queryKey: ['settings'], queryFn: api.settings });
  const top = useQuery({
    queryKey: ['jobs', 'overview-top'],
    queryFn: () => api.jobs(new URLSearchParams({ pageSize: '50', minScore: '50' })),
  });

  const runItems = runs.data?.items ?? [];
  const latest = runItems.find((r) => r.workflow === 'daily_pipeline') ?? runItems[0];

  return (
    <div className="space-y-6">
      <Hero />
      {profile.data && !profile.data.hasResume && (
        <a
          href="#/knowledge"
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-brand/30 bg-brand/10 p-5 transition hover:bg-brand/15"
        >
          <span className="flex items-center gap-3">
            <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-brand text-white">
              <Icon name="upload" size={20} />
            </span>
            <span>
              <span className="block font-semibold">Upload your resume to start scoring</span>
              <span className="text-sm text-mute">
                Scoring and cover letters need a resume on file.
              </span>
            </span>
          </span>
          <span className="btn btn-primary">Go to Knowledge base</span>
        </a>
      )}
      {insights.isError && <ErrorBox error={insights.error} />}
      <KpiCards insights={insights.data} runs={runItems} />
      {runs.isError && <ErrorBox error={runs.error} />}
      <PipelineStepper run={latest} batchSize={settings.data?.batchSize ?? DEFAULT_BATCH_SIZE} />
      <div className="grid gap-6 lg:grid-cols-5">
        <div className="lg:col-span-3">
          <TopMatches items={top.data?.items} loading={top.isPending} />
        </div>
        <div className="lg:col-span-2">
          <RunTimeline runs={runItems} />
        </div>
      </div>
    </div>
  );
}
