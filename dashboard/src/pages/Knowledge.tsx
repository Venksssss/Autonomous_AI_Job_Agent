import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../lib/api';
import { Icon, Spinner } from '../components/Icon';
import { useToast } from '../components/Toast';
import { ErrorBox, PageHeader, SkeletonRows } from '../components/ui';
import { ResumeCard } from '../components/knowledge/ResumeCard';
import { AddEntryDrawer } from '../components/knowledge/AddEntryDrawer';
import { DocumentList } from '../components/knowledge/DocumentList';

export default function Knowledge() {
  const qc = useQueryClient();
  const toast = useToast();
  const profile = useQuery({ queryKey: ['profile'], queryFn: api.profile });
  const kb = useQuery({ queryKey: ['knowledge'], queryFn: api.knowledge });
  const [drawer, setDrawer] = useState(false);

  const reindex = useMutation({
    mutationFn: () => api.reindexKnowledge(),
    onSuccess: () => {
      toast.success('Knowledge base re-indexed.');
      void qc.invalidateQueries({ queryKey: ['profile'] });
      void qc.invalidateQueries({ queryKey: ['knowledge'] });
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : 'Re-index failed.'),
  });

  return (
    <>
      <PageHeader
        title="Knowledge base"
        subtitle="Your resume and notes. Cover letters are grounded in these sources."
      >
        <button className="btn" onClick={() => setDrawer(true)}>
          <Icon name="plus" size={15} /> Add entry
        </button>
        <button className="btn" onClick={() => reindex.mutate()} disabled={reindex.isPending}>
          {reindex.isPending ? <Spinner size={14} /> : <Icon name="refresh" size={15} />}
          {reindex.isPending ? 'Re-indexing…' : 'Re-index'}
        </button>
      </PageHeader>

      {profile.isError && <ErrorBox error={profile.error} />}
      <div className="grid items-start gap-6 lg:grid-cols-5">
        <div className="lg:col-span-2">
          <ResumeCard profile={profile.data} />
        </div>
        <div className="lg:col-span-3">
          {kb.isPending && <SkeletonRows rows={4} />}
          {kb.isError && <ErrorBox error={kb.error} />}
          {kb.data && <DocumentList items={kb.data.items} onAdd={() => setDrawer(true)} />}
        </div>
      </div>
      <AddEntryDrawer open={drawer} onClose={() => setDrawer(false)} />
    </>
  );
}
