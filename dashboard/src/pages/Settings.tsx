import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, type Settings as SettingsT } from '../lib/api';
import { formatList, parseList } from '../lib/format';
import { type Draft, toDraft, toPatch, validateDraft } from '../lib/settingsDraft';
import { Icon, Spinner } from '../components/Icon';
import { useToast } from '../components/Toast';
import { ErrorBox, Loading, PageHeader, SectionCard, Toggle } from '../components/ui';
import { CompanyBoards } from '../components/settings/CompanyBoards';
import { NumberField } from '../components/settings/NumberField';
import { TagInput } from '../components/settings/TagInput';

export default function Settings() {
  const qc = useQueryClient();
  const toast = useToast();
  const settings = useQuery({ queryKey: ['settings'], queryFn: api.settings });
  const [draft, setDraft] = useState<Draft | null>(null);
  const [baseline, setBaseline] = useState<Draft | null>(null);
  const [showErrors, setShowErrors] = useState(false);

  // Seed the form once. Later refetches (e.g. after toggling Pause) must not wipe unsaved edits.
  useEffect(() => {
    const data = settings.data;
    if (data && !draft) {
      const d = toDraft(data);
      setDraft(d);
      setBaseline(d);
    }
  }, [settings.data, draft]);

  const save = useMutation({
    mutationFn: (patch: Partial<SettingsT>) => api.saveSettings(patch),
    onSuccess: (s) => {
      const d = toDraft(s);
      setDraft(d);
      setBaseline(d);
      setShowErrors(false);
      toast.success('Settings saved.');
      void qc.invalidateQueries({ queryKey: ['settings'] });
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : 'Could not save settings.'),
  });
  const togglePause = useMutation({
    mutationFn: (paused: boolean) => api.saveSettings({ paused }),
    onSuccess: (s) => {
      toast.info(s.paused ? 'Agent paused.' : 'Agent resumed.');
      void qc.invalidateQueries({ queryKey: ['settings'] });
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : 'Could not change pause.'),
  });

  const errors = useMemo(() => (draft ? validateDraft(draft) : {}), [draft]);
  const dirty = !!draft && !!baseline && JSON.stringify(draft) !== JSON.stringify(baseline);

  if (settings.isPending) return <Loading />;
  if (settings.isError) return <ErrorBox error={settings.error} />;
  if (!draft) return <Loading />;

  const setField = (key: keyof Draft, v: string) => setDraft({ ...draft, [key]: v });
  const err = (k: keyof Draft) => (showErrors ? errors[k] : undefined);
  const num = (
    name: Parameters<typeof NumberField>[0]['name'],
    label: string,
    help?: string,
    step?: string,
  ) => (
    <NumberField
      name={name}
      label={label}
      help={help}
      step={step}
      value={draft[name]}
      error={err(name)}
      onChange={setField}
    />
  );
  const tags = (
    key: 'queries' | 'locations' | 'allowedLocations' | 'keywords' | 'excludedTitleWords',
    label: string,
    help: string,
  ) => (
    <TagInput
      id={`s-${key}`}
      label={label}
      help={help}
      values={parseList(draft[key])}
      onChange={(v) => setField(key, formatList(v))}
    />
  );

  const onSave = (e: FormEvent) => {
    e.preventDefault();
    setShowErrors(true);
    if (Object.keys(errors).length > 0) return;
    const result = toPatch(draft);
    if (!result.ok) {
      toast.error(result.error);
      return;
    }
    save.mutate(result.patch);
  };

  return (
    <form onSubmit={onSave} className="pb-24">
      <PageHeader
        title="Settings"
        subtitle="Control what the agent searches for, how much it analyses and when it messages you."
      />

      <div className="space-y-6">
        <SectionCard title="Agent behaviour">
          <div className="grid gap-5 md:grid-cols-2">
            <div className="flex items-center justify-between gap-4 rounded-xl border border-line p-4 md:col-span-2">
              <div>
                <p className="font-medium">Pause the agent</p>
                <p className="text-sm text-mute">
                  While paused, scheduled runs are skipped. Manual runs still work.
                </p>
              </div>
              <Toggle
                label="Pause the agent"
                checked={settings.data.paused}
                disabled={togglePause.isPending}
                onChange={(v) => togglePause.mutate(v)}
              />
            </div>
            <div>
              <label className="label" htmlFor="s-digestTime">
                Digest time (IST)
              </label>
              <input
                id="s-digestTime"
                className={`input ${err('digestTime') ? 'input-invalid' : ''}`}
                value={draft.digestTime}
                placeholder="09:00"
                onChange={(e) => setField('digestTime', e.target.value)}
                aria-invalid={!!err('digestTime')}
              />
              <p className={`mt-1 text-xs ${err('digestTime') ? 'text-bad' : 'text-mute'}`}>
                {err('digestTime') ?? 'Daily digest, HH:MM 24-hour.'}
              </p>
            </div>
            {num('digestMaxJobs', 'Digest max jobs', 'Most jobs listed in one digest.')}
            {num(
              'digestThreshold',
              'Digest minimum score',
              'Only jobs at or above this score appear in the digest.',
            )}
          </div>
        </SectionCard>

        <SectionCard title="Scoring & limits">
          <div className="grid gap-5 md:grid-cols-2">
            {num(
              'maxScoresPerRun',
              'Jobs analysed per run',
              'Cap on jobs scored in one run (1–50).',
            )}
            {num(
              'batchSize',
              'Telegram update every N jobs',
              'Send a Telegram message after every N scored jobs (1–20).',
            )}
            {num(
              'generateThreshold',
              'Write cover letters at score ≥',
              'Letters are generated for jobs at or above this score.',
            )}
            {num('maxJobAgeDays', 'Max job age (days)', 'Ignore postings older than this.')}
            {num(
              'maxYearsExperience',
              'Max years of experience asked',
              'Filter out roles asking for more.',
            )}
            {num('ragTopK', 'Knowledge chunks per letter', 'How many sources ground each letter.')}
            {num(
              'ragMinSimilarity',
              'Minimum similarity (0–1)',
              'Higher means stricter source matching.',
              '0.01',
            )}
          </div>
        </SectionCard>

        <SectionCard title="Locations & keywords">
          <div className="grid gap-5 md:grid-cols-2">
            {tags('queries', 'Search queries', 'Job titles to search for.')}
            {tags('keywords', 'Target keywords', 'Skills and terms that boost a match.')}
            {tags('locations', 'Locations', 'Where to search.')}
            {tags('allowedLocations', 'Allowed locations', 'Jobs outside these are filtered out.')}
            {tags(
              'excludedTitleWords',
              'Excluded title words',
              'Titles containing these are skipped.',
            )}
          </div>
        </SectionCard>

        <CompanyBoards />
      </div>

      {dirty && (
        <div
          role="region"
          aria-label="Unsaved changes"
          className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-surface/95 px-4 py-3 shadow-pop backdrop-blur md:left-[68px]"
        >
          <div className="mx-auto flex max-w-[1400px] flex-wrap items-center justify-between gap-3">
            <span className="flex items-center gap-2 text-sm">
              <span className="h-2 w-2 animate-pulse rounded-full bg-warn" /> You have unsaved
              changes
              {showErrors && Object.keys(errors).length > 0 && (
                <span className="text-bad">· fix the highlighted fields</span>
              )}
            </span>
            <div className="flex gap-2">
              <button
                type="button"
                className="btn"
                onClick={() => {
                  setDraft(baseline);
                  setShowErrors(false);
                }}
              >
                Discard
              </button>
              <button type="submit" className="btn btn-primary" disabled={save.isPending}>
                {save.isPending ? <Spinner size={14} /> : <Icon name="check" size={15} />} Save
                settings
              </button>
            </div>
          </div>
        </div>
      )}
    </form>
  );
}
