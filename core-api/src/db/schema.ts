import {
  boolean,
  customType,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
  primaryKey,
} from 'drizzle-orm/pg-core';

// The vector column size, fixed by the migrations (vector(768)). env.ts refuses any other
// EMBEDDING_DIM, so the model's output always fits the column.
export const EMBEDDING_DIM = 768;

export const vector = customType<{
  data: number[];
  driverData: string;
  config: { dimensions: number };
}>({
  dataType(config) {
    return `vector(${config?.dimensions ?? EMBEDDING_DIM})`;
  },
  toDriver(value) {
    return `[${value.join(',')}]`;
  },
  fromDriver(value) {
    return JSON.parse(value) as number[];
  },
});

export const jobStatus = pgEnum('job_status', [
  'new',
  'filtered_out',
  'eligible',
  'scored',
  'notified',
  'saved',
  'skipped',
  'applied',
  'interviewing',
  'offer',
  'rejected',
]);

export const jobSource = pgEnum('job_source', [
  'adzuna',
  'jooble',
  'greenhouse',
  'lever',
  'ashby',
  'remotive',
  'arbeitnow',
  'remoteok',
]);

export const companyPlatform = pgEnum('company_platform', ['greenhouse', 'lever', 'ashby']);

export const knowledgeSourceType = pgEnum('knowledge_source_type', [
  'resume',
  'project',
  'achievement',
  'cover_letter',
]);

export const statusEventSource = pgEnum('status_event_source', ['telegram', 'dashboard', 'system']);

export const profile = pgTable('profile', {
  id: uuid('id').primaryKey().defaultRandom(),
  fullName: text('full_name').notNull().default(''),
  resumeText: text('resume_text').notNull().default(''),
  targetRoles: text('target_roles').array().notNull().default([]),
  preferences: jsonb('preferences').notNull().default({}),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const knowledgeChunks = pgTable(
  'knowledge_chunks',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    sourceType: knowledgeSourceType('source_type').notNull(),
    title: text('title').notNull(),
    content: text('content').notNull(),
    embedding: vector('embedding', { dimensions: EMBEDDING_DIM }).notNull(),
    contentHash: text('content_hash').notNull(),
    metadata: jsonb('metadata').notNull().default({}),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('knowledge_chunks_embedding_hnsw').using('hnsw', t.embedding.op('vector_cosine_ops')),
  ],
);

export const companies = pgTable(
  'companies',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    name: text('name').notNull(),
    platform: companyPlatform('platform').notNull(),
    boardToken: text('board_token').notNull(),
    active: boolean('active').notNull().default(true),
    lastCheckedAt: timestamp('last_checked_at', { withTimezone: true }),
  },
  (t) => [unique('companies_platform_board_token').on(t.platform, t.boardToken)],
);

export const jobs = pgTable(
  'jobs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    source: jobSource('source').notNull(),
    externalId: text('external_id').notNull(),
    title: text('title').notNull(),
    company: text('company').notNull(),
    location: text('location'),
    isRemote: boolean('is_remote').notNull().default(false),
    description: text('description').notNull(),
    url: text('url').notNull(),
    salaryMin: integer('salary_min'),
    salaryMax: integer('salary_max'),
    postedAt: timestamp('posted_at', { withTimezone: true }),
    fetchedAt: timestamp('fetched_at', { withTimezone: true }).notNull().defaultNow(),
    fingerprint: text('fingerprint').notNull(),
    status: jobStatus('status').notNull().default('new'),
    filterReason: text('filter_reason'),
    // Set when scoring gave up on this job (unparseable output, or too many failed attempts).
    // Such jobs are not retried automatically; "Retry scoring" in the dashboard clears it.
    lastError: text('last_error'),
    // Failed scoring attempts so far; after MAX_SCORE_ATTEMPTS the job gets lastError.
    scoreAttempts: integer('score_attempts').notNull().default(0),
    raw: jsonb('raw'),
  },
  (t) => [
    unique('jobs_source_external_id').on(t.source, t.externalId),
    unique('jobs_fingerprint').on(t.fingerprint),
    index('jobs_status_idx').on(t.status),
  ],
);

export const jobMatches = pgTable('job_matches', {
  id: uuid('id').primaryKey().defaultRandom(),
  jobId: uuid('job_id')
    .notNull()
    .unique()
    .references(() => jobs.id, { onDelete: 'cascade' }),
  score: integer('score').notNull(),
  matchedSkills: text('matched_skills').array().notNull().default([]),
  missingSkills: text('missing_skills').array().notNull().default([]),
  experienceFit: text('experience_fit').notNull(),
  requirementsSummary: text('requirements_summary').notNull().default(''),
  summary: text('summary').notNull().default(''),
  redFlags: text('red_flags').array().notNull().default([]),
  model: text('model').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const generatedMaterials = pgTable('generated_materials', {
  id: uuid('id').primaryKey().defaultRandom(),
  jobId: uuid('job_id')
    .notNull()
    .unique()
    .references(() => jobs.id, { onDelete: 'cascade' }),
  coverLetter: text('cover_letter').notNull(),
  // [{ paragraph, chunkIds }] so each paragraph links to the chunks it used.
  paragraphSources: jsonb('paragraph_sources').notNull().default([]),
  tailoredBullets: jsonb('tailored_bullets').notNull().default([]),
  retrievedChunkIds: uuid('retrieved_chunk_ids').array().notNull().default([]),
  groundingPassed: boolean('grounding_passed').notNull(),
  groundingNotes: text('grounding_notes').notNull().default(''),
  model: text('model').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const statusEvents = pgTable('status_events', {
  id: uuid('id').primaryKey().defaultRandom(),
  jobId: uuid('job_id')
    .notNull()
    .references(() => jobs.id, { onDelete: 'cascade' }),
  fromStatus: jobStatus('from_status'),
  toStatus: jobStatus('to_status').notNull(),
  source: statusEventSource('source').notNull(),
  note: text('note'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const runs = pgTable('runs', {
  id: uuid('id').primaryKey().defaultRandom(),
  workflow: text('workflow').notNull(),
  startedAt: timestamp('started_at', { withTimezone: true }).notNull().defaultNow(),
  finishedAt: timestamp('finished_at', { withTimezone: true }),
  counts: jsonb('counts').notNull().default({}),
  errors: jsonb('errors').notNull().default([]),
});

export const settings = pgTable(
  'settings',
  {
    key: text('key').notNull(),
    value: jsonb('value').notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.key] })],
);

export type JobRow = typeof jobs.$inferSelect;
export type JobMatchRow = typeof jobMatches.$inferSelect;
export type GeneratedMaterialRow = typeof generatedMaterials.$inferSelect;
export type KnowledgeChunkRow = typeof knowledgeChunks.$inferSelect;
export type CompanyRow = typeof companies.$inferSelect;
export type RunRow = typeof runs.$inferSelect;
export type JobStatus = (typeof jobStatus.enumValues)[number];
export type JobSource = (typeof jobSource.enumValues)[number];
