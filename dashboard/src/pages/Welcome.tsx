import { ResumeCard } from '../components/knowledge/ResumeCard';
import type { ProfileInfo } from '../lib/api';

// First-run screen: nothing else in the app is usable until a resume is on file.
export default function Welcome({ profile }: { profile: ProfileInfo | undefined }) {
  return (
    <div className="mx-auto flex min-h-screen w-full max-w-xl flex-col justify-center gap-6 p-4 md:p-6">
      <div>
        <p className="text-sm font-medium text-brand">Step 1 of 1</p>
        <h1 className="mt-1 text-2xl font-semibold">Start with your resume</h1>
        <p className="mt-2 text-sm text-mute">
          Job Hunt Agent scores every job against your resume and writes cover letters from it.
          Until you add one, nothing is collected, scored or sent to Telegram.
        </p>
      </div>
      <ResumeCard profile={profile} />
    </div>
  );
}
