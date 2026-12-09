import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, type JobStatus } from '../lib/api';
import { STATUS_LABELS, formatDateTime } from '../lib/format';
import { QUERY_KEYS, invalidateJobQueries } from '../lib/queries';
import { relativeTime } from '../lib/time';
import { useToast } from '../components/Toast';
import { Icon, Spinner, type IconName } from '../components/Icon';
import { Callout, ErrorBox, Loading, ScoreRing, SourceAvatar, StatusBadge } from '../components/ui';
import { FitPanel } from '../components/job/FitPanel';
import { CoverLetterCard } from '../components/job/CoverLetterCard';
import { HistoryTimeline } from '../components/job/HistoryTimeline';

const QUICK: { status: JobStatus; label: string; icon: IconName }[] = [
  { status: 'saved', label: 'Save', icon: 'bookmark' },
  { status: 'applied', label: 'Applied', icon: 'check' },
  { status: 'skipped', label: 'Skip', icon: 'x' },
];

export default function JobDetail({ id }: { id: string }) {
  const qc = useQueryClient();
  const toast = useToast();
  const detail = useQuery({ queryKey: QUERY_KEYS.job(id), queryFn: () => api.job(id) });
  const [note, setNote] = useState('');

  const refresh = () => void invalidateJobQueries(qc, id);
  const fail = (err: unknown) =>
    toast.error(err instanceof Error ? err.message : 'Request failed.');

  const setStatus = useMutation({
    mutationFn: (status: JobStatus) => api.setStatus(id, status),
    onSuccess: (_d, status) => {
      toast.success(`Moved to ${STATUS_LABELS[status] ?? status}.`);
      refresh();
    },
    onError: fail,
  });
  const addNote = useMutation({
    mutationFn: (text: string) => api.addNote(id, text),
    onSuccess: () => {
      setNote('');
      toast.success('Note saved.');
      refresh();
    },
    onError: fail,
  });
  const regenerate = useMutation({
    mutationFn: () => api.regenerate(id),
    onSuccess: () => {
      toast.success('Cover letter regenerated.');
      refresh();
    },
    onError: fail,
  });
  const retryScore = useMutation({
    mutationFn: () => api.retryScore(id),
    onSuccess: () => {
      toast.info('Scoring error cleared. The next pipeline run will score this job again.');
      refresh();
    },
    onError: fail,
  });

  if (detail.isPending) return <Loading />;
  if (detail.isError) return <ErrorBox error={detail.error} />;

  const { job, match, materials, history } = detail.data;
  const allowedMoves = detail.data.allowedMoves ?? [];

  return (
    <div className="space-y-5">
      <a
        href="#/jobs"
        className="inline-flex items-center gap-1 text-sm text-mute hover:text-brand"
      >
        <Icon name="chevron" size={14} className="rotate-180" /> Back to jobs
      </a>

      <header className="flex flex-wrap items-start gap-4">
        <ScoreRing score={job.score} size={64} />
        <div className="min-w-0 flex-1">
          <h1 className="text-2xl font-semibold tracking-tight">{job.title}</h1>
          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-mute">
            <span className="flex items-center gap-1.5 font-medium text-ink">
              <SourceAvatar source={job.source} size={20} />
              {job.company}
            </span>
            <span>
              {job.location ?? 'Location n/a'}
              {job.isRemote ? ' · remote' : ''}
            </span>
            <span title={formatDateTime(job.fetchedAt)}>fetched {relativeTime(job.fetchedAt)}</span>
            <StatusBadge status={job.status} />
          </div>
        </div>
      </header>

      <div className="card sticky top-14 z-20 flex flex-wrap items-center gap-2 p-3">
        {QUICK.map((a) => (
          <button
            key={a.status}
            className="btn"
            disabled={!allowedMoves.includes(a.status) || setStatus.isPending}
            onClick={() => setStatus.mutate(a.status)}
          >
            <Icon name={a.icon} size={15} /> {a.label}
          </button>
        ))}
        <label className="sr-only" htmlFor="move-to">
          Move to
        </label>
        <select
          id="move-to"
          className="input w-auto"
          value=""
          disabled={allowedMoves.length === 0 || setStatus.isPending}
          onChange={(e) => e.target.value && setStatus.mutate(e.target.value as JobStatus)}
        >
          <option value="">{allowedMoves.length === 0 ? 'No further moves' : 'Move to…'}</option>
          {allowedMoves.map((s) => (
            <option key={s} value={s}>
              {STATUS_LABELS[s] ?? s}
            </option>
          ))}
        </select>
        {job.status === 'eligible' && (
          <button
            className="btn"
            disabled={retryScore.isPending}
            onClick={() => retryScore.mutate()}
          >
            {retryScore.isPending ? <Spinner size={14} /> : <Icon name="refresh" size={15} />} Retry
            scoring
          </button>
        )}
        <button className="btn" disabled={regenerate.isPending} onClick={() => regenerate.mutate()}>
          {regenerate.isPending ? <Spinner size={14} /> : <Icon name="sparkles" size={15} />}{' '}
          Regenerate
        </button>
        <a className="btn ml-auto" href={job.url} target="_blank" rel="noreferrer">
          <Icon name="external-link" size={15} /> Open posting
        </a>
      </div>

      {job.filterReason && (
        <Callout tone="info" icon="filter" title="Filtered out">
          {job.filterReason}
        </Callout>
      )}
      {job.lastError && (
        <Callout tone="warn" title="Last error">
          {job.lastError}
        </Callout>
      )}

      <div className="grid items-start gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <FitPanel match={match} />
          <CoverLetterCard
            materials={materials}
            title={job.title}
            regenerating={regenerate.isPending}
            onRegenerate={() => regenerate.mutate()}
          />
        </div>
        <div className="space-y-6">
          <section className="card space-y-3">
            <h2 className="text-sm font-semibold">Add a note</h2>
            <textarea
              className="input"
              rows={3}
              maxLength={500}
              aria-label="Note"
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
            <div className="flex items-center justify-between">
              <span className="text-xs text-mute">{note.length}/500</span>
              <button
                className="btn"
                disabled={!note.trim() || addNote.isPending}
                onClick={() => addNote.mutate(note.trim())}
              >
                Save note
              </button>
            </div>
          </section>
          <HistoryTimeline history={history} />
        </div>
      </div>
    </div>
  );
}
