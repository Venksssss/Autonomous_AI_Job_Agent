import { useRef, useState, type DragEvent } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api, type ProfileInfo } from '../../lib/api';
import { Icon, Spinner } from '../Icon';
import { useToast } from '../Toast';
import { ErrorBox, SectionCard } from '../ui';

export function ResumeCard({ profile }: { profile: ProfileInfo | undefined }) {
  const qc = useQueryClient();
  const toast = useToast();
  const fileRef = useRef<HTMLInputElement>(null);
  const [text, setText] = useState('');
  const [over, setOver] = useState(false);
  const [justSaved, setJustSaved] = useState(false);

  const done = (msg: string) => {
    toast.success(msg);
    setJustSaved(true);
    setTimeout(() => setJustSaved(false), 3000);
    void qc.invalidateQueries({ queryKey: ['profile'] });
    void qc.invalidateQueries({ queryKey: ['knowledge'] });
  };
  const upload = useMutation({
    mutationFn: (file: File) => api.uploadResumePdf(file),
    onSuccess: () => {
      if (fileRef.current) fileRef.current.value = '';
      done('Resume uploaded and indexed.');
    },
  });
  const saveText = useMutation({
    mutationFn: () => api.saveResumeText(text),
    onSuccess: () => {
      setText('');
      done('Resume saved.');
    },
  });

  const take = (file: File | undefined) => {
    if (!file) return;
    if (file.type !== 'application/pdf' && !file.name.toLowerCase().endsWith('.pdf')) {
      toast.error('Please choose a PDF file, or paste your resume text below.');
      return;
    }
    upload.mutate(file);
  };
  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setOver(false);
    take(e.dataTransfer.files[0]);
  };

  return (
    <SectionCard title="Resume">
      <div className="space-y-4">
        <p className="flex items-center gap-2 text-sm text-mute">
          <span className={`h-2 w-2 rounded-full ${profile?.hasResume ? 'bg-ok' : 'bg-warn'}`} />
          {profile
            ? profile.hasResume
              ? `Resume on file (${profile.characters} characters).`
              : 'No resume yet. Scoring and cover letters need one.'
            : 'Checking…'}
        </p>
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setOver(true);
          }}
          onDragLeave={() => setOver(false)}
          onDrop={onDrop}
          className={`flex flex-col items-center rounded-xl border-2 border-dashed px-4 py-8 text-center transition-colors ${
            over
              ? 'border-brand bg-brand/10'
              : justSaved
                ? 'border-ok bg-ok/5'
                : 'border-line bg-surface2/50'
          }`}
        >
          {upload.isPending ? (
            <>
              <Spinner size={24} />
              <p className="mt-2 text-sm">Reading and indexing your PDF…</p>
              <div
                className="mt-3 h-1.5 w-48 overflow-hidden rounded-full bg-line"
                role="progressbar"
                aria-label="Uploading resume"
              >
                <div className="h-full w-1/3 animate-pulse rounded-full bg-brand" />
              </div>
            </>
          ) : justSaved ? (
            <>
              <Icon name="check" size={28} className="text-ok" />
              <p className="mt-2 text-sm font-medium text-ok">Resume saved</p>
            </>
          ) : (
            <>
              <Icon name="upload" size={28} className="text-brand" />
              <p className="mt-2 text-sm font-medium">Drag your resume PDF here</p>
              <p className="text-xs text-mute">or</p>
              <button className="btn mt-2" onClick={() => fileRef.current?.click()}>
                Choose a PDF
              </button>
            </>
          )}
          <input
            ref={fileRef}
            type="file"
            accept="application/pdf"
            className="sr-only"
            aria-label="Upload resume PDF"
            onChange={(e) => take(e.target.files?.[0])}
          />
        </div>
        {upload.isError && <ErrorBox error={upload.error} />}
        <div className="space-y-2">
          <label className="label" htmlFor="resume-text">
            Or paste resume text
          </label>
          <textarea
            id="resume-text"
            className="input font-mono text-xs"
            rows={6}
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Paste your resume as plain text or Markdown (at least 50 characters)."
          />
          <button
            className="btn btn-primary"
            disabled={text.trim().length < 50 || saveText.isPending}
            onClick={() => saveText.mutate()}
          >
            {saveText.isPending && <Spinner size={14} />} Save resume
          </button>
          {saveText.isError && <ErrorBox error={saveText.error} />}
        </div>
      </div>
    </SectionCard>
  );
}
