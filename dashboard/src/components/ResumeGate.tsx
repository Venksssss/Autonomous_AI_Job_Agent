import type { ProfileInfo } from '../lib/api';
import { Brand } from './Sidebar';
import { ResumeCard } from './knowledge/ResumeCard';

// Shown instead of the app until a resume exists. Nothing collects, scores or sends before then.
export function ResumeGate({ profile }: { profile: ProfileInfo | undefined }) {
  return (
    <div className="mx-auto flex min-h-screen w-full max-w-xl flex-col justify-center gap-6 p-4 md:p-6">
      <Brand collapsed={false} />
      <div className="space-y-2">
        <h1 className="text-2xl font-semibold">Start with your resume</h1>
        <p className="text-sm text-mute">
          The agent does nothing until it has your resume. It uses it to score jobs against your
          background and to write cover letters grounded in your real experience. Upload it once and
          the agent starts collecting jobs.
        </p>
      </div>
      <ResumeCard profile={profile} />
    </div>
  );
}
