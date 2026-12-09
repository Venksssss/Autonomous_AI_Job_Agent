import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api, type KnowledgeItem } from '../../lib/api';
import { groupBy } from '../../lib/format';
import { Icon } from '../Icon';
import { ConfirmDialog } from '../Overlays';
import { useToast } from '../Toast';
import { EmptyState, SectionCard } from '../ui';

const GROUPS: { origin: string; title: string }[] = [
  { origin: 'resume', title: 'Resume' },
  { origin: 'file', title: 'Files' },
  { origin: 'manual', title: 'Manual entries' },
];

export function DocumentList({ items, onAdd }: { items: KnowledgeItem[]; onAdd: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [toDelete, setToDelete] = useState<KnowledgeItem | null>(null);

  const remove = useMutation({
    mutationFn: (id: string) => api.deleteKnowledge(id),
    onSuccess: () => {
      toast.success('Entry deleted.');
      setToDelete(null);
      void qc.invalidateQueries({ queryKey: ['knowledge'] });
      void qc.invalidateQueries({ queryKey: ['profile'] });
    },
    onError: (e) => {
      toast.error(e instanceof Error ? e.message : 'Delete failed.');
      setToDelete(null);
    },
  });

  const grouped = groupBy(items, (i) => i.origin);
  const known = new Set(GROUPS.map((g) => g.origin));
  const groups = [
    ...GROUPS,
    ...Object.keys(grouped)
      .filter((o) => !known.has(o))
      .map((o) => ({ origin: o, title: o })),
  ].filter((g) => grouped[g.origin]?.length);

  return (
    <SectionCard
      title="Indexed documents"
      action={
        <button className="btn btn-sm" onClick={onAdd}>
          <Icon name="plus" size={14} /> Add entry
        </button>
      }
    >
      {items.length === 0 ? (
        <EmptyState
          icon="book"
          title="Nothing indexed yet"
          action={
            <button className="btn btn-primary" onClick={onAdd}>
              Add your first entry
            </button>
          }
        >
          Upload a resume or add projects and achievements the agent can ground cover letters in.
        </EmptyState>
      ) : (
        <div className="space-y-4">
          {groups.map((g) => {
            const list = grouped[g.origin] ?? [];
            const closed = collapsed[g.origin];
            return (
              <div key={g.origin}>
                <button
                  className="mb-2 flex w-full items-center gap-2 text-left text-sm font-semibold"
                  aria-expanded={!closed}
                  onClick={() => setCollapsed({ ...collapsed, [g.origin]: !closed })}
                >
                  <Icon name="chevron" size={14} className={closed ? '' : 'rotate-90'} />
                  <span className="capitalize">{g.title}</span>
                  <span className="chip border-line text-mute">{list.length}</span>
                </button>
                {!closed && (
                  <ul className="divide-y divide-line rounded-xl border border-line">
                    {list.map((c) => {
                      const open = expanded[c.id];
                      return (
                        <li key={c.id} className="p-3">
                          <div className="flex items-start justify-between gap-3">
                            <button
                              className="min-w-0 text-left"
                              aria-expanded={!!open}
                              onClick={() => setExpanded({ ...expanded, [c.id]: !open })}
                            >
                              <span className="block truncate text-sm font-medium">{c.title}</span>
                              <span className="text-xs text-mute">
                                {c.sourceType} · {c.length} characters
                              </span>
                            </button>
                            {c.origin === 'manual' && (
                              <button
                                className="btn btn-danger btn-sm shrink-0"
                                aria-label={`Delete ${c.title}`}
                                onClick={() => setToDelete(c)}
                              >
                                <Icon name="trash" size={14} />
                              </button>
                            )}
                          </div>
                          <p
                            className={`mt-1.5 whitespace-pre-wrap text-sm text-mute ${open ? '' : 'line-clamp-2'}`}
                          >
                            {c.content}
                          </p>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            );
          })}
        </div>
      )}
      <ConfirmDialog
        open={!!toDelete}
        danger
        busy={remove.isPending}
        title="Delete this entry?"
        message={`Delete the whole entry that "${toDelete?.title ?? ''}" belongs to? Every section of it is removed.`}
        confirmLabel="Delete entry"
        onCancel={() => setToDelete(null)}
        onConfirm={() => toDelete && remove.mutate(toDelete.id)}
      />
    </SectionCard>
  );
}
