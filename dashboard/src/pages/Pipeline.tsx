import { useState, type DragEvent } from 'react';
import { useMutation, useQueries, useQueryClient } from '@tanstack/react-query';
import { api, type JobList, type JobListItem, type JobStatus } from '../lib/api';
import { PIPELINE_COLUMNS, STATUS_LABELS, canMoveJob, columnCountLabel } from '../lib/format';
import { QUERY_KEYS, invalidateJobQueries } from '../lib/queries';
import { useToast } from '../components/Toast';
import { BoardCard } from '../components/BoardCard';
import { Icon } from '../components/Icon';
import { ErrorBox, PageHeader, STATUS_DOT, Skeleton } from '../components/ui';

// The API caps pageSize at 100, so each column is fetched on its own.
const COLUMN_PAGE_SIZE = 100;

export default function Pipeline() {
  const qc = useQueryClient();
  const toast = useToast();
  const [dragging, setDragging] = useState<JobListItem | null>(null);
  const [over, setOver] = useState<string | null>(null);

  const columnQueries = useQueries({
    queries: PIPELINE_COLUMNS.map((col) => ({
      queryKey: QUERY_KEYS.pipelineColumn(col),
      queryFn: () =>
        api.jobs(new URLSearchParams({ pageSize: String(COLUMN_PAGE_SIZE), status: col })),
    })),
  });

  // Optimistic move: the card jumps columns immediately and snaps back if the API refuses.
  const move = useMutation({
    mutationFn: ({ job, status }: { job: JobListItem; status: JobStatus }) =>
      api.setStatus(job.id, status),
    onMutate: async ({ job, status }) => {
      await qc.cancelQueries({ queryKey: QUERY_KEYS.pipelineJobs });
      const from = QUERY_KEYS.pipelineColumn(job.status);
      const to = QUERY_KEYS.pipelineColumn(status);
      const prevFrom = qc.getQueryData<JobList>(from);
      const prevTo = qc.getQueryData<JobList>(to);
      if (prevFrom)
        qc.setQueryData<JobList>(from, {
          ...prevFrom,
          items: prevFrom.items.filter((i) => i.id !== job.id),
          total: Math.max(0, prevFrom.total - 1),
        });
      if (prevTo)
        qc.setQueryData<JobList>(to, {
          ...prevTo,
          items: [{ ...job, status }, ...prevTo.items],
          total: prevTo.total + 1,
        });
      return { from, to, prevFrom, prevTo };
    },
    onError: (err, _v, ctx) => {
      if (ctx) {
        qc.setQueryData(ctx.from, ctx.prevFrom);
        qc.setQueryData(ctx.to, ctx.prevTo);
      }
      toast.error(
        err instanceof Error
          ? `Move rolled back: ${err.message}`
          : 'Move failed and was rolled back.',
      );
    },
    onSuccess: (_d, { status }) => toast.success(`Moved to ${STATUS_LABELS[status]}.`),
    onSettled: (_d, _e, { job }) => void invalidateJobQueries(qc, job.id),
  });

  const isPending = columnQueries.some((q) => q.isPending);
  const firstError = columnQueries.find((q) => q.isError)?.error;

  const onDrop = (target: string) => (e: DragEvent) => {
    e.preventDefault();
    setOver(null);
    const job = dragging;
    setDragging(null);
    if (!job || job.status === target) return;
    if (!canMoveJob(job, target)) {
      toast.error(
        `A job cannot move from ${STATUS_LABELS[job.status]} to ${STATUS_LABELS[target]}.`,
      );
      return;
    }
    move.mutate({ job, status: target as JobStatus });
  };

  return (
    <>
      <PageHeader
        title="Pipeline"
        subtitle="Drag a card to move it. Only the moves the agent allows are accepted."
      />
      {firstError && (
        <div className="mb-4">
          <ErrorBox error={firstError} />
        </div>
      )}
      {isPending ? (
        <div className="flex gap-3 overflow-hidden">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-72 w-64 shrink-0" />
          ))}
        </div>
      ) : (
        <div className="-mx-4 flex snap-x snap-mandatory gap-3 overflow-x-auto px-4 pb-4 md:mx-0 md:px-0">
          {PIPELINE_COLUMNS.map((col, idx) => {
            const data = columnQueries[idx]?.data;
            const items = data?.items ?? [];
            const total = data?.total ?? items.length;
            const more = columnCountLabel(items.length, total);
            const droppable = !!dragging && canMoveJob(dragging, col);
            const target = over === col && droppable;
            return (
              <div
                key={col}
                onDragOver={(e) => {
                  e.preventDefault();
                  setOver(col);
                }}
                onDragLeave={() => setOver((o) => (o === col ? null : o))}
                onDrop={onDrop(col)}
                className={`flex min-h-[320px] w-[78vw] shrink-0 snap-start flex-col rounded-2xl border-2 p-3 transition-colors sm:w-64 ${
                  target
                    ? 'border-dashed border-brand bg-brand/10'
                    : droppable
                      ? 'border-dashed border-brand/40 bg-surface2/60'
                      : 'border-transparent bg-surface2/60'
                }`}
              >
                <div className="mb-3 flex items-center justify-between px-1">
                  <span className="flex items-center gap-2 text-sm font-semibold">
                    <span className={`h-2.5 w-2.5 rounded-full ${STATUS_DOT[col] ?? 'bg-mute'}`} />
                    {STATUS_LABELS[col]}
                  </span>
                  <span className="chip border-line bg-surface text-mute">{total}</span>
                </div>
                {more && <p className="mb-2 px-1 text-xs text-mute">{more}</p>}
                <div className="flex-1 space-y-2">
                  {items.map((j) => (
                    <BoardCard
                      key={j.id}
                      job={j}
                      dragging={dragging?.id === j.id}
                      onDragStart={() => setDragging(j)}
                      onDragEnd={() => {
                        setDragging(null);
                        setOver(null);
                      }}
                    />
                  ))}
                  {items.length === 0 && (
                    <div className="flex h-24 flex-col items-center justify-center gap-1 rounded-xl border border-dashed border-line text-xs text-mute">
                      <Icon name="kanban" size={16} />
                      {droppable ? 'Drop here' : 'Nothing here yet'}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </>
  );
}
