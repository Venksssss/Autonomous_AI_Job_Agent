import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, type Company } from '../../lib/api';
import { Spinner } from '../Icon';
import { ConfirmDialog } from '../Overlays';
import { useToast } from '../Toast';
import { EmptyState, ErrorBox, SectionCard, SkeletonRows, SourceAvatar } from '../ui';
import { Icon } from '../Icon';
import { relativeTime } from '../../lib/time';

export function CompanyBoards() {
  const qc = useQueryClient();
  const toast = useToast();
  const companies = useQuery({ queryKey: ['companies'], queryFn: api.companies });
  const [url, setUrl] = useState('');
  const [toRemove, setToRemove] = useState<Company | null>(null);

  const add = useMutation({
    mutationFn: (u: string) => api.addCompany(u),
    onSuccess: (c) => {
      setUrl('');
      toast.success(`Added ${c.name}.`);
      void qc.invalidateQueries({ queryKey: ['companies'] });
    },
  });
  const remove = useMutation({
    mutationFn: (id: string) => api.deleteCompany(id),
    onSuccess: () => {
      toast.success('Company board removed.');
      setToRemove(null);
      void qc.invalidateQueries({ queryKey: ['companies'] });
    },
    onError: (e) => {
      toast.error(e instanceof Error ? e.message : 'Could not remove the board.');
      setToRemove(null);
    },
  });

  return (
    <SectionCard title="Company boards">
      <p className="mb-3 text-sm text-mute">
        Paste a careers link from Greenhouse, Lever or Ashby (for example
        boards.greenhouse.io/acmelabs). The agent checks these boards directly, which gives the
        cleanest listings.
      </p>
      <form
        className="mb-4 flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          add.mutate(url.trim());
        }}
      >
        <input
          className="input"
          aria-label="Careers URL"
          placeholder="https://boards.greenhouse.io/…"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          required
          minLength={8}
        />
        <button className="btn btn-primary shrink-0" type="submit" disabled={add.isPending}>
          {add.isPending ? <Spinner size={14} /> : <Icon name="plus" size={15} />} Add
        </button>
      </form>
      {add.isError && (
        <div className="mb-3">
          <ErrorBox error={add.error} />
        </div>
      )}
      {companies.isPending && <SkeletonRows rows={2} className="h-12" />}
      {companies.isError && <ErrorBox error={companies.error} />}
      {companies.data && companies.data.items.length === 0 && (
        <EmptyState icon="briefcase" title="No company boards yet" />
      )}
      {companies.data && companies.data.items.length > 0 && (
        <ul className="divide-y divide-line">
          {companies.data.items.map((c) => (
            <li key={c.id} className="flex items-center gap-3 py-2.5 text-sm">
              <SourceAvatar source={c.platform} size={28} />
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium">{c.name}</p>
                <p className="truncate text-xs text-mute">
                  {c.boardToken} · checked {relativeTime(c.lastCheckedAt)}
                </p>
              </div>
              <span className="chip border-line text-mute">{c.platform}</span>
              <button
                className="btn btn-danger btn-sm"
                aria-label={`Remove ${c.name}`}
                onClick={() => setToRemove(c)}
              >
                <Icon name="trash" size={14} />
              </button>
            </li>
          ))}
        </ul>
      )}
      <ConfirmDialog
        open={!!toRemove}
        danger
        busy={remove.isPending}
        title="Remove this board?"
        message={`The agent will stop checking ${toRemove?.name ?? 'this company'} directly.`}
        confirmLabel="Remove"
        onCancel={() => setToRemove(null)}
        onConfirm={() => toRemove && remove.mutate(toRemove.id)}
      />
    </SectionCard>
  );
}
