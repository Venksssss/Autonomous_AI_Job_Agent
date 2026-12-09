import { useState, type FormEvent } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '../../lib/api';
import { Spinner } from '../Icon';
import { Drawer } from '../Overlays';
import { useToast } from '../Toast';
import { ErrorBox } from '../ui';

const SOURCE_TYPES = ['project', 'achievement', 'cover_letter'] as const;

export function AddEntryDrawer({ open, onClose }: { open: boolean; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [sourceType, setSourceType] = useState<(typeof SOURCE_TYPES)[number]>('project');
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');

  const add = useMutation({
    mutationFn: () => api.addKnowledge(sourceType, title, content),
    onSuccess: () => {
      setTitle('');
      setContent('');
      toast.success('Entry added to the knowledge base.');
      void qc.invalidateQueries({ queryKey: ['knowledge'] });
      onClose();
    },
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    add.mutate();
  };

  return (
    <Drawer open={open} onClose={onClose} title="Add a manual entry">
      <form className="space-y-4" onSubmit={submit}>
        <div>
          <label className="label" htmlFor="kb-type">
            Type
          </label>
          <select
            id="kb-type"
            className="input"
            value={sourceType}
            onChange={(e) => setSourceType(e.target.value as (typeof SOURCE_TYPES)[number])}
          >
            {SOURCE_TYPES.map((t) => (
              <option key={t} value={t}>
                {t.replace('_', ' ')}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="label" htmlFor="kb-title">
            Title
          </label>
          <input
            id="kb-title"
            className="input"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            required
          />
        </div>
        <div>
          <label className="label" htmlFor="kb-content">
            Content (Markdown)
          </label>
          <textarea
            id="kb-content"
            className="input font-mono text-xs"
            rows={10}
            value={content}
            onChange={(e) => setContent(e.target.value)}
            required
            minLength={10}
            aria-describedby="kb-hint"
          />
          <p id="kb-hint" className="mt-1 text-xs text-mute">
            Markdown works: use <code className="kbd">## Heading</code> to split sections,{' '}
            <code className="kbd">- item</code> for bullets, and concrete numbers for impact.
          </p>
        </div>
        {add.isError && <ErrorBox error={add.error} />}
        <div className="flex justify-end gap-2">
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button className="btn btn-primary" type="submit" disabled={add.isPending}>
            {add.isPending && <Spinner size={14} />} Add entry
          </button>
        </div>
      </form>
    </Drawer>
  );
}
