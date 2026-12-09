import { useState } from 'react';
import type { JobDetail } from '../../lib/api';
import { useToast } from '../Toast';
import { Icon, Spinner } from '../Icon';
import { EmptyState, SectionCard } from '../ui';

export function notesToList(notes: string): string[] {
  return notes
    .split(/\n|;/)
    .map((s) => s.replace(/^[-*•\s]+/, '').trim())
    .filter(Boolean);
}

export function CoverLetterCard({
  materials,
  title,
  regenerating,
  onRegenerate,
}: {
  materials: JobDetail['materials'];
  title: string;
  regenerating: boolean;
  onRegenerate: () => void;
}) {
  const toast = useToast();
  const [sourcesOpen, setSourcesOpen] = useState(false);

  const copy = async () => {
    if (!materials) return;
    try {
      await navigator.clipboard.writeText(materials.coverLetter);
      toast.success('Cover letter copied.');
    } catch {
      toast.error('Could not access the clipboard.');
    }
  };
  const download = () => {
    if (!materials) return;
    const url = URL.createObjectURL(new Blob([materials.coverLetter], { type: 'text/plain' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `cover-letter-${title.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <SectionCard
      title="Cover letter"
      action={
        <div className="flex gap-2">
          <button className="btn btn-sm" onClick={copy} disabled={!materials}>
            <Icon name="copy" size={14} /> Copy
          </button>
          <button className="btn btn-sm" onClick={download} disabled={!materials}>
            <Icon name="download" size={14} /> Download
          </button>
          <button className="btn btn-sm" onClick={onRegenerate} disabled={regenerating}>
            {regenerating ? <Spinner size={14} /> : <Icon name="refresh" size={14} />} Regenerate
          </button>
        </div>
      }
    >
      {!materials ? (
        <EmptyState icon="file" title="No cover letter yet">
          It is generated for jobs at or above the generate threshold.
        </EmptyState>
      ) : (
        <div className="space-y-4">
          <div
            className={`flex items-start gap-2 rounded-lg px-3 py-2 text-sm ${
              materials.groundingPassed ? 'bg-ok/10 text-ok' : 'bg-warn/10 text-warn'
            }`}
          >
            <Icon
              name={materials.groundingPassed ? 'check' : 'alert'}
              size={16}
              className="mt-0.5"
            />
            <div>
              <p className="font-medium">
                {materials.groundingPassed ? 'Grounding passed' : 'Needs review'}
              </p>
              <p className="text-ink/80">
                {materials.groundingPassed
                  ? 'Every claim matches your resume or knowledge base.'
                  : 'Some claims could not be matched to your sources:'}
              </p>
              {!materials.groundingPassed && (
                <ul className="mt-1 list-inside list-disc text-ink/80">
                  {(notesToList(materials.groundingNotes).length > 0
                    ? notesToList(materials.groundingNotes)
                    : ['Review before sending.']
                  ).map((n) => (
                    <li key={n}>{n}</li>
                  ))}
                </ul>
              )}
            </div>
          </div>
          <article className="whitespace-pre-wrap rounded-xl border border-line bg-surface2 p-6 font-serif text-[15px] leading-7 shadow-inner">
            {materials.coverLetter}
          </article>
          {materials.tailoredBullets.length > 0 && (
            <div>
              <h3 className="label">Tailored resume bullets</h3>
              <ul className="list-inside list-disc space-y-1 text-sm">
                {materials.tailoredBullets.map((b, i) => (
                  <li key={i}>{b.text}</li>
                ))}
              </ul>
            </div>
          )}
          {materials.chunks.length > 0 && (
            <div>
              <button
                className="label flex items-center gap-1 hover:text-ink"
                aria-expanded={sourcesOpen}
                onClick={() => setSourcesOpen(!sourcesOpen)}
              >
                <Icon name="chevron" size={12} className={sourcesOpen ? 'rotate-90' : ''} />
                Sources used ({materials.chunks.length})
              </button>
              <ul className="space-y-2">
                {materials.chunks.map((c) => (
                  <li key={c.id} className="rounded-lg border border-line p-2.5 text-sm">
                    <span className="font-medium">{c.title}</span>{' '}
                    <span className="chip border-line text-mute">{c.sourceType}</span>
                    {sourcesOpen && (
                      <p className="mt-1.5 whitespace-pre-wrap text-xs text-mute">{c.content}</p>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </SectionCard>
  );
}
