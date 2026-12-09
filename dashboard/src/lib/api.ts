// Typed client for the core API. Requests go to /api, which the dev/preview proxy forwards with the token.

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body && !headers.has('content-type')) headers.set('content-type', 'application/json');
  const res = await fetch(`/api${path}`, { ...init, headers });
  if (!res.ok) {
    let code = 'HTTP_ERROR';
    let message = `Request failed (${res.status})`;
    try {
      const body = (await res.json()) as { error?: { code?: string; message?: string } };
      code = body.error?.code ?? code;
      message = body.error?.message ?? message;
    } catch {
      // Non-JSON error body: keep the generic message.
    }
    throw new ApiError(res.status, code, message);
  }
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

const json = (body: unknown): RequestInit => ({ method: 'POST', body: JSON.stringify(body) });

export type JobStatus =
  | 'new'
  | 'filtered_out'
  | 'eligible'
  | 'scored'
  | 'notified'
  | 'saved'
  | 'skipped'
  | 'applied'
  | 'interviewing'
  | 'offer'
  | 'rejected';

interface JobBase {
  id: string;
  title: string;
  company: string;
  location: string | null;
  isRemote: boolean;
  source: string;
  postedAt: string | null;
  fetchedAt: string;
  status: JobStatus;
  url: string;
  score: number | null;
  filterReason: string | null;
  lastError: string | null;
}

export interface JobListItem extends JobBase {
  // Statuses the server will accept for this job right now.
  allowedMoves: JobStatus[];
}

export interface JobList {
  items: JobListItem[];
  total: number;
  page: number;
  pageSize: number;
}

export interface JobDetail {
  job: JobBase & { description?: string; notes?: string | null };
  allowedMoves: JobStatus[];
  match: {
    score: number;
    matchedSkills: string[];
    missingSkills: string[];
    experienceFit: string;
    summary: string;
    redFlags: string[];
    requirementsSummary: string;
  } | null;
  materials: {
    coverLetter: string;
    tailoredBullets: { text: string; chunkIds: string[] }[];
    groundingPassed: boolean;
    groundingNotes: string;
    model: string;
    chunks: { id: string; title: string; sourceType: string; content: string }[];
  } | null;
  history: {
    id: string;
    fromStatus: JobStatus | null;
    toStatus: JobStatus;
    source: string;
    note: string | null;
    createdAt: string;
  }[];
}

export interface Settings {
  queries: string[];
  locations: string[];
  excludedTitleWords: string[];
  keywords: string[];
  allowedLocations: string[];
  maxJobAgeDays: number;
  maxYearsExperience: number;
  maxScoresPerRun: number;
  // Send a Telegram message after every N scored jobs. Older APIs omit it: treat as 5.
  batchSize?: number;
  digestThreshold: number;
  generateThreshold: number;
  digestMaxJobs: number;
  digestTime: string;
  ragTopK: number;
  ragMinSimilarity: number;
  sourceBudgets: Record<string, number>;
  paused: boolean;
}

export interface Run {
  id: string;
  workflow: string;
  startedAt: string;
  finishedAt: string | null;
  counts: Record<string, unknown>;
  errors: unknown[];
}

export interface Company {
  id: string;
  name: string;
  platform: string;
  boardToken: string;
  active: boolean;
  lastCheckedAt: string | null;
}

export interface KnowledgeItem {
  id: string;
  sourceType: string;
  title: string;
  length: number;
  content: string;
  // 'resume' | 'file' | 'manual'; only manual entries can be deleted.
  origin: string;
}

export interface Insights {
  funnel: { stage: string; count: number }[];
  scoreDistribution: { bucket: string; count: number }[];
  topMissingSkills: { skill: string; count: number }[];
  jobsPerSourcePerDay: { day: string; source: string; count: number }[];
  totals: { jobs: number; filteredOut: number; matches: number };
}

export interface Health {
  status: string;
  db: string;
  n8n: string;
  telegram: string;
  // 'builtin' | 'n8n' | 'off' | 'off (demo mode)'
  scheduler: string;
  // Name of the workflow running right now, if any.
  running: string | null;
  demo: boolean;
}

export interface WorkflowRunResponse {
  started: boolean;
  workflow: string;
  mode: 'in-process' | 'n8n';
}

export interface ProfileInfo {
  hasResume: boolean;
  characters: number;
  updatedAt: string | null;
}

export const api = {
  health: () => request<Health>('/health'),
  jobs: (params: URLSearchParams) => request<JobList>(`/jobs?${params.toString()}`),
  job: (id: string) => request<JobDetail>(`/jobs/${id}`),
  setStatus: (id: string, status: JobStatus, note?: string) =>
    request<unknown>(`/jobs/${id}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status, note }),
    }),
  addNote: (id: string, note: string) => request<unknown>(`/jobs/${id}/note`, json({ note })),
  regenerate: (id: string) =>
    request<{ outcome: unknown }>(`/jobs/${id}/regenerate`, { method: 'POST' }),
  retryScore: (id: string) => request<{ ok: true }>(`/jobs/${id}/retry-score`, { method: 'POST' }),
  settings: () => request<Settings>('/settings'),
  saveSettings: (patch: Partial<Settings>) =>
    request<Settings>('/settings', { method: 'PUT', body: JSON.stringify(patch) }),
  runs: (limit = 20) => request<{ items: Run[] }>(`/runs?limit=${limit}`),
  runWorkflow: (name: string) =>
    request<WorkflowRunResponse>(`/workflows/${name}/run`, { method: 'POST' }),
  companies: () => request<{ items: Company[] }>('/companies'),
  addCompany: (careersUrl: string) => request<Company>('/companies', json({ careersUrl })),
  deleteCompany: (id: string) => request<null>(`/companies/${id}`, { method: 'DELETE' }),
  profile: () => request<ProfileInfo>('/profile'),
  saveResumeText: (text: string) => request<unknown>('/profile/resume', json({ text })),
  uploadResumePdf: (file: File) =>
    request<unknown>('/profile/resume', {
      method: 'POST',
      headers: { 'content-type': 'application/pdf' },
      body: file,
    }),
  knowledge: () => request<{ items: KnowledgeItem[] }>('/knowledge'),
  addKnowledge: (sourceType: string, title: string, content: string) =>
    request<unknown>('/knowledge', json({ sourceType, title, content })),
  deleteKnowledge: (id: string) => request<null>(`/knowledge/${id}`, { method: 'DELETE' }),
  reindexKnowledge: () => request<unknown>('/knowledge/reindex', { method: 'POST' }),
  insights: () => request<Insights>('/insights'),
};
