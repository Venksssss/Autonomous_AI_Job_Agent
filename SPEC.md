AI Job Hunt Agent -- Problem Statement &
Build Spec

 Dec 8, 2026 · Prranith Swargam

How to use this spec with Claude Code

Save this doc as SPEC.md in an empty project folder, open Claude Code there, and give it
the prompt below. Build one milestone at a time; do not ask for the whole system in one
go.

  Read SPEC.md fully. We will build this project milestone by milestone (see
  "Build milestones").
  Start with Milestone 1 only. Before writing code, summarise your plan for
  this milestone and list any
  questions. After finishing, run the tests, show me how to verify it, and
  stop. Do not start the next
  milestone until I say so.

Rules for Claude Code while building:
     Follow this spec. If something here is unclear or conflicts with current API docs, stop
     and ask instead of guessing.
     Look up current docs for Gemini model names, the Gemini embeddings API and n8n
     node versions. Keep every model name and limit in environment variables, never hard-
     coded.
     Never commit secrets. Every key lives in .env ; ship a .env.example with
     placeholder values.
     Tests must never call real external APIs. Use the JSON fixtures in fixtures/ and
     mock HTTP clients.
     The project must run end to end in DEMO_MODE=true with no API keys at all, using
     fixtures and a fake LLM. Anyone who clones the repo can see it work.
     Prefer small, readable modules over clever abstractions. Add a short comment only
     where the logic is not obvious.
     Ask before adding a dependency that is not listed in the tech stack.

                                                                                                                                                                                                                                                          1 / 24
Problem statement and goals

Build a self-hosted agent that finds fresh entry-level tech jobs every morning, scores how
well each one fits the user's resume, writes a tailored cover letter grounded only in the
user's real experience, and lets the user approve or skip each job from Telegram. The
system must cost nothing to run and must never apply to a job without the user acting.

The problem. A final-year CS student applying in India spends 1 to 2 hours a day searching
several job sites, reading descriptions that mostly do not fit, and rewriting the same cover
letter. Good roles get missed because they were posted on a company careers page the
student never checks. There is no record of what was applied to, which skills keep coming
up as missing, or how the search is going overall.

Primary user. One person: a CS undergraduate (B.Tech, graduating 2027) in Hyderabad,
looking for internships and entry-level roles in software engineering, full-stack, and
AI/ML. Open to Hyderabad, Bengaluru, other Indian cities, and remote.

Goals.

  1. Collect new postings daily from free, official job APIs and company job boards, with
     no scraping of sites that forbid it.

  2. Remove duplicates and filter out roles that clearly do not fit (wrong seniority, location
     or role type).

  3. Score each remaining job against the resume from 0 to 100 and list matched and
     missing skills.

  4. For jobs above a threshold, retrieve the most relevant facts from a personal
     knowledge base (RAG) and generate a tailored cover letter and resume bullet
     suggestions.

  5. Send a daily Telegram digest with buttons to mark each job Applied, Saved or Skipped.
  6. Track every job through a status pipeline and show it in a local web dashboard.
  7. Send a weekly summary: jobs found, applied, response rate, and the skills that came

     up most often as missing.

Success measures.

Measure                                  Target
Daily run completes without manual help  95% of days over 2 weeks
Duplicate jobs shown to the user         0 within any 30-day window

                                                                     2 / 24
Measure                                      Target
Time from digest to decision per job         Under 1 minute
Cover letters containing a claim not in the  0, checked by the grounding validator
knowledge base
Monthly cost                                 0 within free tiers

Scope

Version 1 is a single-user system that runs on the user's laptop with Docker. Everything
below "Out of scope" must not be built, even if it seems easy.

In scope

     Fetching jobs from Adzuna, Jooble, Greenhouse, Lever and Ashby (plus Remotive as
     an optional source).
     Normalising all sources into one job format, deduplicating, and rule-based filtering.
     A personal knowledge base: resume, projects, achievements and past cover letters,
     chunked and embedded into Postgres with pgvector.
     LLM job-fit scoring and grounded cover letter generation with Gemini, validated with
     Zod.
     A Telegram bot for the daily digest, per-job buttons, and a few commands.
     n8n workflows for scheduling and orchestration.
     A local React dashboard for browsing jobs, changing status, editing settings and
     viewing insights.
     A weekly summary message.
     A demo mode that runs everything with fixture data and no API keys.

Out of scope

     Applying to jobs automatically or filling application forms. The system only prepares
     material; the user applies.
     Scraping LinkedIn, Naukri, Indeed, Glassdoor or any site whose terms forbid it.
     Multiple users, sign-up, or login. The dashboard runs on localhost only.
     Cloud deployment. A deployment note in the README is enough.
     Sending emails to recruiters.

                                                                                    3 / 24
     Paid APIs or paid LLM tiers.

System architecture and tech stack

Four services run in Docker Compose on the laptop. n8n decides when each step runs; the
core API does the work and is the only part that talks to the job APIs, Gemini and
Telegram.

architecture · 4 local services, 3 external APIs

The dashboard reads and writes through the core API, and its "Run now" buttons trigger
n8n's manual-run webhook.

Layer     Choice
Runtime
          Node.js 20 LTS, TypeScript 5 in strict mode, npm
Core API  workspaces
Database
          Express, Zod, pino logging

          Postgres 16 with pgvector
          ( pgvector/pgvector:pg16 image), Drizzle ORM
          and drizzle-kit migrations

                                                                                        4 / 24
Layer                Choice
LLM and embeddings
                     Gemini through Google's official Gen AI SDK for
Telegram             JavaScript; model names from env
Orchestration        grammY with long polling

Dashboard            n8n, official Docker image pinned to a specific
                     version
PDF text extraction
Testing              React 18, Vite, Tailwind CSS, TanStack Query,
Quality              Recharts

                     pdf-parse
                     Vitest, msw for HTTP mocks

                     ESLint, Prettier, GitHub Actions

Job data sources

All sources are free and official. Each source gets its own adapter module that turns the
raw response into the common NormalizedJob shape (see Data model). Claude Code
must check each provider's current docs and terms before writing its adapter, because
endpoints and limits change.

Source  Key needed                 Request                                           Coverage      Free limit and
Adzuna                                                                                             budget
        App ID + App Key, free at  GET                                               India ( in )
        developer.adzuna.com       https://api.adzuna.com/v1/api/jobs/in/search/                   About 1,000 calls a
                                   {page}?app_id=...&app_key=...&what=...&where=...                month. Budget: 9
                                   &results_per_page=50&max_days_old=2                             calls a day (3
                                                                                                   queries × 3
Jooble  Free key on request at     POST https://jooble.org/api/{key} with JSON       India and     locations, 1 page
        jooble.org/api/about       {"keywords": "...", "location": "...", "page":    60+           each)  270 a
                                   1}                                                countries     month
Greenhouse None
                                   GET https://boards-                               One           Not published.
                                   api.greenhouse.io/v1/boards/{token}/jobs?         company       Budget: 9 calls a
                                   content=true                                      per board     day, 1 page each

Lever   None                       GET                                               One           No key. Budget:
                                   https://api.lever.co/v0/postings/{company}?       company       each board once a
                                   mode=json                                         per board     day, 1 second
                                                                                                   between requests

                                                                                                   Same as
                                                                                                   Greenhouse

                                                                                                   5 / 24
Source      Key needed  Request                                       Coverage   Free limit and
Ashby       None                                                                 budget
                        GET https://api.ashbyhq.com/posting-api/job-  One
                        board/{board}                                 company    Same as
                                                                      per board  Greenhouse

Remotive    None        GET https://remotive.com/api/remote-jobs?     Remote     Respect their
(optional)              search=...                                    roles      stated rate limit;
                                                                      worldwide  once a day

Company boards. The user keeps a list of target companies in the companies table
(name, platform, board token). The token is the last part of the company's careers URL, for
example boards.greenhouse.io/{token} or jobs.lever.co/{token} . The dashboard
has a form to add one by pasting the careers URL; the backend parses the platform and
token and checks the board responds before saving.

Search queries. Stored in config, not code. Defaults: software engineer intern , full
stack developer fresher , AI engineer entry level , each for Hyderabad , Bengaluru
and India . Adzuna and Jooble spend calls per query, so the total must stay inside each
budget above.

Rules for every adapter.

     Set a timeout of 15 seconds and retry twice with backoff on 429 or 5xx errors.
     If one source fails, log it and carry on with the others. One broken source must never
     stop the daily run.
     Strip HTML from descriptions and keep the cleaned text.
     Keep the original raw payload in jobs.raw for debugging.
     Ship one fixture file per source in fixtures/sources/ with realistic sample
     responses, used by tests and demo mode.

Data model

Postgres 16 with the pgvector extension, managed with Drizzle ORM migrations. All
timestamps are timestamptz stored in UTC and shown in Asia/Kolkata . The embedding
dimension comes from EMBEDDING_DIM and must match the embedding model chosen.

Common job shape ( NormalizedJob , a Zod schema shared by all adapters)

                                                                                                     6 / 24
{

   source: "adzuna" | "jooble" | "greenhouse" | "lever" | "ashby" |

"remotive",

   externalId: string,        // the source's own job id

   title: string,

   company: string,

   location: string | null,

   isRemote: boolean,

   description: string,       // plain text, HTML stripped

   url: string,               // apply or listing link

   salaryMin: number | null, // INR per year when known

   salaryMax: number | null,

   postedAt: string | null,   // ISO date

   raw: unknown               // original payload

}

Tables

Table                   Key columns                       Purpose
                                                          The single user's resume
profile                 id , full_name , resume_text ,    and preferences. One row.
knowledge_chunks        target_roles text[] ,
                        preferences jsonb , updated_at    RAG knowledge base.
companies                                                 HNSW index on embedding
                        id , source_type (resume,         with cosine distance.
                        project, achievement,
                        cover_letter), title , content ,  Target company boards.
                                                          Unique on ( platform ,
                        embedding                         board_token ).

                        vector(EMBEDDING_DIM) ,
                        metadata jsonb , created_at

                        id , name , platform
                        (greenhouse, lever, ashby),
                        board_token , active ,

                        last_checked_at

                                                                                     7 / 24
Table                Key columns                      Purpose
                                                      Every job seen. Unique on
jobs                 id , source , external_id ,      ( source , external_id )
                     title , company , location ,     and on fingerprint .
job_matches          is_remote , description , url ,
                     salary_min , salary_max ,        One LLM score per job.
generated_materials  posted_at , fetched_at ,
                     fingerprint , status ,           Cover letter and bullets,
status_events        filter_reason , raw jsonb        with the chunks they were
runs                                                  built from.
settings             id , job_id , score (0-100),
                     matched_skills text[] ,          Full history of status
                     missing_skills text[] ,          changes, used for the
                     experience_fit , summary ,       funnel and weekly summary.
                     red_flags text[] , model ,
                                                      One row per workflow run,
                     created_at                       shown on the dashboard
                                                      health panel.
                     id , job_id , cover_letter ,     Search queries, filters,
                     tailored_bullets jsonb ,         thresholds, digest time,
                     retrieved_chunk_ids uuid[] ,     paused flag.
                     grounding_passed boolean ,
                     grounding_notes , model ,

                     created_at

                     id , job_id , from_status ,
                     to_status , source (telegram,
                     dashboard, system), note ,

                     created_at

                     id , workflow , started_at ,
                     finished_at , counts jsonb ,

                     errors jsonb

                     key , value jsonb

Job status values (a Postgres enum): new  filtered_out or eligible  scored 
notified  saved / skipped / applied  interviewing  offer or rejected . A job
can also go from applied straight to rejected . Every change writes a status_events
row.

                                                                                  8 / 24
Fingerprint for deduplication. sha256(lower(company) + "|" + normalised(title) +
"|" + lower(city or "remote")) , where normalised(title) lowercases, removes
punctuation, collapses spaces, and drops words like "urgent", "hiring" and "2026". The
same role posted on Adzuna and on the company's Greenhouse board must collapse to
one row; keep the company-board version because it has the full description and a direct
link.

Functional requirements

Each requirement has an ID so Claude Code can reference it in commits and tests.
FR-1 Ingestion

     FR-1.1 Run every enabled source adapter, collect raw results, and convert them to
      NormalizedJob . Invalid items are logged and skipped, not fatal.
     FR-1.2 Insert new jobs with status new . Use ON CONFLICT DO NOTHING on ( source ,
      external_id ) and on fingerprint .
     FR-1.3 When a fingerprint collision involves a company-board source, keep or upgrade
     to the company-board record.
     FR-1.4 Ignore postings older than MAX_JOB_AGE_DAYS (default 7).
     FR-1.5 Record counts per source (fetched, new, duplicate, invalid, failed) in runs .
FR-2 Rule-based filtering (cheap, before any LLM call)
     FR-2.1 Mark a job filtered_out with a filter_reason if its title contains an
     excluded word. Defaults: senior, sr., lead, principal, staff, manager, head, director,
     architect.
     FR-2.2 Filter out jobs whose description asks for more than MAX_YEARS_EXPERIENCE
     years (default 2). Detect patterns like "3+ years", "minimum 4 years", "5-7 years".
     FR-2.3 Keep only jobs whose location matches the allowed list (default: Hyderabad,
     Bengaluru, Bangalore, Chennai, Pune, Mumbai, Gurugram, Noida, India, Remote) or
     that are remote.
     FR-2.4 Keep only jobs whose title or description contains at least one target keyword
     from settings.
     FR-2.5 Jobs that pass become eligible . All filter rules come from settings and are
     editable in the dashboard.
FR-3 Knowledge base (RAG)

                                                                                                                                                                                                                                                          9 / 24
     FR-3.1 Accept the resume as a PDF upload or pasted text, and projects, achievements
     and past cover letters as Markdown files in knowledge/ or via the dashboard.
     FR-3.2 Split text into chunks of 300 to 500 tokens with about 50 tokens of overlap.
     Each resume project and each achievement becomes at least one chunk of its own.
     FR-3.3 Embed each chunk with the Gemini embeddings API and store it in
      knowledge_chunks . Re-embedding only happens for changed content (compare a
     content hash).
     FR-3.4 Retrieval: embed the job's requirements summary, return the top RAG_TOP_K
     chunks (default 5) by cosine similarity, dropping any below RAG_MIN_SIMILARITY
     (default 0.55).
     FR-3.5 Provide a CLI command npm run kb:ingest and a dashboard button that do
     the same thing.

FR-4 Job-fit scoring
     FR-4.1 For each eligible job, call the LLM with the resume and the job description.
     The response must parse against the JobMatch Zod schema (see AI prompts).
     FR-4.2 On a parse failure, retry once with the validation error appended to the prompt.
     If it fails again, mark the job with an error and move on.
     FR-4.3 Score at most MAX_SCORES_PER_RUN jobs per run (default 40), newest first, to
     stay within free LLM limits.
     FR-4.4 Never score the same fingerprint twice. Cache results by fingerprint.
     FR-4.5 Set status to scored and store the result in job_matches .

FR-5 Material generation

     FR-5.1 For scored jobs with score  GENERATE_THRESHOLD (default 70), retrieve
     knowledge chunks (FR-3.4) and generate a cover letter of 180 to 250 words plus 3
     tailored resume bullets.
     FR-5.2 The prompt may only use facts from the retrieved chunks and the resume. It
     must cite the chunk IDs it used for each paragraph and bullet.
     FR-5.3 Run a grounding check: a second, cheaper LLM call lists any claim not
     supported by the cited chunks. Set grounding_passed to false if any are found, and
     show a warning in Telegram and the dashboard.
     FR-5.4 Store everything in generated_materials .

FR-6 Notification and approval

                                                                                                                                                                                                                                                        10 / 24
     FR-6.1 Each day at DIGEST_TIME (default 08:30 IST), send a digest of scored jobs with
     score  DIGEST_THRESHOLD (default 60) not yet notified, best first, at most
      DIGEST_MAX_JOBS (default 10).
     FR-6.2 Each job is its own message with buttons (see Telegram bot). Set status to
      notified .
     FR-6.3 Button presses update status immediately and write status_events .
     FR-6.4 If no job qualifies, send one short line saying so, with the count of jobs
     checked.
FR-7 Tracking and insights
     FR-7.1 The user can move a job through statuses from Telegram or the dashboard, and
     add a note.
     FR-7.2 Every Sunday at 19:00 IST, send a weekly summary: jobs fetched, eligible,
     scored, notified, applied, interviews, offers; average score of applied jobs; the top 5
     missing skills across all scored jobs; and the 3 best unapplied matches still open.
     FR-7.3 The dashboard shows the same numbers as a funnel and a missing-skills chart.
FR-8 Control
     FR-8.1 A paused setting stops all scheduled runs. Toggle from Telegram ( /pause ,
      /resume ) or the dashboard.
     FR-8.2 Any workflow can be run on demand from the dashboard.

AI prompts and output schemas

All LLM calls go through one llm module with a provider interface, so Gemini can be
swapped for another model and a FakeLLM can be used in tests and demo mode. Prompts
live as versioned text files in core-api/src/prompts/ , not inline strings. Every call asks
for JSON only and uses the provider's structured-output or JSON mode where available.
Temperature: 0.2 for scoring and grounding, 0.6 for writing.
1. Job-fit scoring ( score_job.v1.txt )

                                                                                                                                                                                                                                                        11 / 24
You are a strict technical recruiter screening for an entry-level role in
India.
Compare the CANDIDATE RESUME with the JOB DESCRIPTION.
Score fit from 0 to 100 using: required skills (50%), role type and seniority
(25%),
location and work mode (10%), nice-to-have skills (15%).
Only count a skill as matched if it clearly appears in the resume.
Return JSON only, matching the schema. No extra text.

CANDIDATE RESUME:
{{resume_text}}

JOB:
Title: {{title}}
Company: {{company}}
Location: {{location}}
Description:
{{description}}

const JobMatch = z.object({

score: z.number().int().min(0).max(100),

matchedSkills: z.array(z.string()).max(20),

missingSkills: z.array(z.string()).max(20),

experienceFit: z.enum(["good", "stretch", "too_senior"]),

requirementsSummary: z.string().max(600), // used as the RAG query

summary: z.string().max(400),             // 2 sentences for the digest

redFlags: z.array(z.string()).max(5)      // e.g. unpaid, bond, vague role

});

2. Cover letter and bullets ( write_materials.v1.txt )

                                                                            12 / 24
Write a cover letter (180-250 words) and 3 resume bullets for this job.
Use ONLY facts found in the CONTEXT chunks and the RESUME. Do not invent
projects, numbers, employers, dates or skills. If the context lacks evidence
for a requirement, do not claim it.
Tone: confident, specific, plain English, no clichés.
For every paragraph and bullet, list the chunk ids it relies on.
Return JSON only.

JOB: {{title}} at {{company}}
REQUIREMENTS: {{requirements_summary}}
RESUME: {{resume_text}}
CONTEXT CHUNKS:
{{#each chunks}}[{{id}}] {{content}}
{{/each}}

  const Materials = z.object({
      coverLetter: z.array(z.object({
         paragraph: z.string(),
         chunkIds: z.array(z.string().uuid()).min(1)
      })).min(3).max(5),
      bullets: z.array(z.object({
         text: z.string().max(220),
         chunkIds: z.array(z.string().uuid()).min(1)
      })).length(3)

  });

After parsing, reject the output if any chunkIds entry was not in the retrieved set.

3. Grounding check ( grounding_check.v1.txt )

  You are a fact checker. For each SENTENCE, decide if it is fully supported
  by the SOURCES. List every unsupported claim. Return JSON only.

const Grounding = z.object({              sentence:  z.string(),  reason:
   unsupportedClaims: z.array(z.object({

z.string() }))
});

grounding_passed is true only when unsupportedClaims is empty.

                                                                                      13 / 24
Prompt-injection safety. Job descriptions are untrusted text. Wrap them in clear
delimiters, tell the model to ignore any instructions inside them, and never let LLM output
trigger actions other than writing to the database.

n8n workflows

n8n owns scheduling, ordering, retries and alerting. The core API owns business logic, so
it can be unit-tested. Every n8n step is an HTTP Request node calling the core API at
http://core-api:4000 on the Docker network, with header x-api-token:
{{$env.CORE_API_TOKEN}} . Set GENERIC_TIMEZONE=Asia/Kolkata and
N8N_BLOCK_ENV_ACCESS_IN_NODE=false on the n8n container.
Export each workflow as JSON into n8n/workflows/ , and provide npm run n8n:import ,
which runs n8n import:workflow --separate --input=/workflows inside the
container. Workflows must import and run without any manual credential setup.
WF-1 Daily pipeline -- Schedule Trigger, 07:30 IST every day

  1. GET /settings/paused . If paused, stop.
  2. POST /runs with {"workflow": "daily_pipeline"} and keep the returned runId .
  3. In parallel branches, one per enabled source: POST /ingest/{source} . Each node has

     "Retry on fail" (2 tries, 30 seconds apart) and "Continue on fail", so one source failing
     does not stop the others.
  4. Merge the branches, then POST /filter .
  5. POST /score?limit=10 in a loop until the response says remaining: 0 or 4 batches
     have run.
  6. POST /generate .
  7. PATCH /runs/{runId} with the collected counts and any errors.
WF-2 Daily digest -- Schedule Trigger, 08:30 IST every day
  1. Check paused, then POST /digest/send .
WF-3 Weekly summary -- Schedule Trigger, Sunday 19:00 IST
  1. Check paused, then POST /summary/weekly/send .
WF-4 Error handler -- Error Trigger, set as the error workflow on WF-1 to WF-3
  1. POST /notify/error with the workflow name, failed node and message. The core API
     forwards it to Telegram.

                                                                                                                                                                                                                                                        14 / 24
WF-5 Manual run -- Webhook Trigger at /webhook/run/{workflow} , called by the
dashboard's "Run now" buttons, which executes WF-1, WF-2 or WF-3 by name.

Core API endpoints

Node.js + Express + TypeScript on port 4000. Every request and response body is
validated with Zod. Every route except /health requires the x-api-token header. Errors
return { "error": { "code": string, "message": string } } with a proper HTTP
status.

Method and path                     Called by  Does
                                    Docker,
GET /health                         dashboard  Returns DB, n8n and Telegram
                                    Dashboard  status
GET /settings , PUT /settings       n8n
                                    n8n,       Read and update all settings
GET /settings/paused                dashboard
                                    n8n        Returns { paused: boolean }
POST /runs , PATCH /runs/:id , GET
                                               Start, finish and list workflow
/runs                                          runs
POST /ingest/:source
                                               Fetch, normalise, dedupe and
POST /filter                        n8n        store jobs from one source;
                                               returns counts
POST /score?limit=N                 n8n
                                               Apply rules to all new jobs;
POST /generate                      n8n        returns counts

POST /digest/send                   n8n        Score up to N eligible jobs;
                                               returns { scored, failed,
POST /summary/weekly/send           n8n
                                               remaining }
POST /notify/error                  n8n
                                               Create materials for jobs above
                                               the threshold that have none

                                               Send the daily Telegram digest

                                               Send the weekly summary

                                               Forward a workflow error to
                                               Telegram

                                                                                15 / 24
Method and path                     Called by  Does
                                    Dashboard
GET /jobs                                      List jobs; query by status ,
                                               minScore , source , q , page ,
GET /jobs/:id                       Dashboard
                                               pageSize
PATCH /jobs/:id/status              Dashboard
                                               Job with its match, materials and
POST /jobs/:id/regenerate           Dashboard  status history

GET /companies , POST /companies ,  Dashboard  Change status with an optional
                                    Dashboard  note
DELETE /companies/:id               Dashboard
                                               Rebuild the cover letter and
GET /knowledge , POST /knowledge ,             bullets
DELETE /knowledge/:id , POST
                                               Manage company boards; POST
/knowledge/reindex                             takes { careersUrl }

POST /profile/resume                           Manage and re-embed the
                                               knowledge base
GET /insights                       Dashboard
                                               Upload a resume PDF or text;
                                               extracts text and re-chunks it

                                               Funnel counts, score
                                               distribution, top missing skills,
                                               per-source counts

The dashboard calls the API through a Vite dev proxy, so the token stays in the server-
side .env and is injected by the proxy, not shipped to the browser.

Telegram bot

The bot runs inside the core API using the grammY library with long polling, so it works on
a laptop with no public URL, tunnel or webhook. Create the bot with @BotFather and put
the token in TELEGRAM_BOT_TOKEN .

Security. The bot only responds to TELEGRAM_CHAT_ID . Messages and button presses
from any other chat are ignored and logged. /start from an unknown chat replies with
that chat's ID once, so the user can copy it into .env during setup.

Daily digest format. One header message, then one message per job:

                                                                                         16 / 24
  Good morning! 6 new matches today (from 143 jobs checked).

  87/100 · Software Engineer Intern -- Acme (Hyderabad)
  Matched: React, TypeScript, REST APIs, PostgreSQL
  Missing: Docker, AWS
  Why: Strong full-stack fit; asks for 0-1 years.
   Grounding check flagged 1 claim -- review before using.
  [Open job]

The warning line only appears when grounding_passed is false.

Buttons under each job (inline keyboard; callback data {action}:{jobId}, e.g. ap:
<uuid> , under Telegram's 64-byte limit):

Button        Effect
Applied
              Status  applied ; edits the message to show
Save          "Marked applied"
Skip
              Status  saved
Cover letter
              Status  skipped ; asks for an optional one-tap
              reason: Not interested, Too senior, Wrong location

              Sends the cover letter as a message and as a .txt
              file; offers "Regenerate"

Commands

Command                   Reply
                          Welcome text and setup check
/start                    Re-sends today's digest
/today                    Lists saved jobs with links
/saved                    This week's funnel numbers
/stats                    Changes a status, e.g. after an interview
/status <jobId> <status>  Toggle scheduled runs

/pause , /resume

                                                                                   17 / 24
Messages use Telegram HTML parse mode, and all job text is HTML-escaped before
sending. Respect Telegram's rate limit by waiting at least 50 ms between messages.

Dashboard

React 18 + Vite + TypeScript + Tailwind CSS on port 5173, using TanStack Query for data
fetching and Recharts for charts. It is for one user on localhost, so it has no login. Use a
clean, simple layout with a left sidebar, and make every page usable on a laptop screen of
1366 px wide.

Page            Contents
Overview
Jobs            Today's numbers (fetched, eligible, scored,
                notified), last run status per workflow with "Run
Job detail      now" buttons, and the 5 best open matches

Pipeline        Table with search and filters (status, min score,
Insights        source, remote). Columns: score, title, company,
Knowledge base  location, source, posted, status. Clicking a row
Settings        opens Job detail

                Description, score breakdown, matched and
                missing skills, red flags, cover letter and bullets
                with a copy button and a "Regenerate" button, the
                chunks used (expandable), grounding result,
                status selector with notes, and status history

                Columns for Saved, Applied, Interviewing, Offer
                and Rejected; drag a card to change status

                Funnel from fetched to offer, score distribution,
                top 10 missing skills as a bar chart, jobs per source
                per day

                Upload resume, add or edit Markdown chunks, see
                each chunk's type and length, "Reindex" button

                Search queries, location list, excluded title words,
                max years, thresholds, digest time, company
                boards (paste a careers URL to add), pause toggle

                                                                                    18 / 24
Every page needs loading, empty and error states. An empty Jobs page should explain
how to run the pipeline for the first time.

Configuration and environment variables

Secrets and infrastructure settings live in .env , validated at startup with Zod; the app
refuses to start with a clear message if a required value is missing (unless
DEMO_MODE=true ). User-editable behaviour (queries, filters, thresholds) lives in the
settings table, seeded from config/defaults.json .

# Mode                   # true = fixtures + FakeLLM, no keys needed
DEMO_MODE=false
TZ=Asia/Kolkata

# Database
DATABASE_URL=postgres://jobagent:jobagent@db:5432/jobagent

# Core API
CORE_API_PORT=4000
CORE_API_TOKEN=change-me-long-random-string

# Job sources
ADZUNA_APP_ID=
ADZUNA_APP_KEY=
JOOBLE_API_KEY=
ENABLED_SOURCES=adzuna,jooble,greenhouse,lever,ashby

# LLM (check current Gemini docs for model names)

GEMINI_API_KEY=

GEMINI_MODEL=            # a current fast Gemini model

GEMINI_GROUNDING_MODEL=  # can be the same or a cheaper     model

GEMINI_EMBEDDING_MODEL=

EMBEDDING_DIM=768

LLM_MAX_REQUESTS_PER_MINUTE=10

# Telegram
TELEGRAM_BOT_TOKEN=
TELEGRAM_CHAT_ID=

                                                                                           19 / 24
  # n8n
  N8N_HOST_PORT=5678
  GENERIC_TIMEZONE=Asia/Kolkata
  N8N_BLOCK_ENV_ACCESS_IN_NODE=false

Defaults in config/defaults.json : MAX_JOB_AGE_DAYS 7, MAX_YEARS_EXPERIENCE 2,
MAX_SCORES_PER_RUN 40, DIGEST_THRESHOLD 60, GENERATE_THRESHOLD 70,
DIGEST_MAX_JOBS 10, DIGEST_TIME 08:30, RAG_TOP_K 5, RAG_MIN_SIMILARITY 0.55, plus
the default queries, locations and excluded words from Functional requirements.

Non-functional requirements

Free-tier limits. A central rate limiter in the llm module enforces
LLM_MAX_REQUESTS_PER_MINUTE . On a 429 it waits with exponential backoff (2 s, 4 s, 8 s,
then gives up for that job). Job-source calls are counted per day in runs.counts so the
budgets in Job data sources can be checked.
Reliability. Every pipeline step is idempotent: running WF-1 twice in a row must not create
duplicates, re-score jobs or re-send digests. A failed step leaves data in a state the next
run can continue from.

Logging. Structured JSON logs with pino, including runId , jobId and source where
relevant. Never log API keys, the full resume, or full LLM prompts at info level.
Security. All secrets in .env , which is in .gitignore . Core API accepts requests only
with the token. Postgres and n8n ports bind to 127.0.0.1 only. The Telegram bot answers
only the configured chat. Job text is treated as untrusted (escaping for Telegram, prompt-
injection delimiters for the LLM).

Privacy. The resume and knowledge base stay in the local database. Only the text needed
for each call is sent to the LLM provider.

Testing. Vitest for the core API and dashboard. Required coverage:
     Every source adapter, against its fixture file.
     Fingerprinting and dedupe, including the Adzuna-versus-Greenhouse duplicate case.
     Every filter rule, including experience-year patterns.
     Chunking, and retrieval ranking against a small fixed set of vectors.
     Zod parsing of LLM output, including retry on invalid JSON and rejection of unknown
     chunk IDs.
     Telegram message formatting and callback handling, with a mocked bot API.

                                                                                                                                                                                                                                                        20 / 24
     An end-to-end test in demo mode: seed, ingest, filter, score, generate, digest, then
     assert database state.

Target at least 80% line coverage on core-api/src/services . npm test must pass with
no network access.

Code quality. TypeScript strict mode, ESLint and Prettier, no any without a comment
explaining why. A GitHub Actions workflow runs lint, type-check and tests on every push.

Repository structure

An npm workspaces monorepo. docker compose up starts everything; npm run dev
runs the core API and dashboard outside Docker for faster development, with only
Postgres and n8n in Docker.

ai-job-hunt-agent/

 SPEC.md                         #  this document
                                    setup, demo, screenshots, architecture
 README.md                       #  db (pgvector/pgvector:pg16), n8n, core-api,

 docker-compose.yml              #  seed settings
                                    user's Markdown chunks (gitignored except
dashboard
 .env.example                       one sample response per job source
 config/                            FakeLLM canned responses

  defaults.json      #              Express app + bot start
                                    Zod-validated env
 knowledge/                      #  Drizzle schema, migrations, seed
                                    ingest, filter, score, generate, digest,
examples/)                          adzuna.ts, jooble.ts, greenhouse.ts,
                                    chunker, embedder, retriever
  examples/                         provider interface, gemini.ts, fake.ts,

 fixtures/

  sources/                       #

  llm/                           #

  demo-resume.md

 core-api/

  src/

   index.ts                      #

   env.ts                        #

   db/                           #

   routes/

   services/                     #

summary

   sources/                      #

lever.ts, ashby.ts, remotive.ts

   rag/                          #

   llm/                          #

                                                                                  21 / 24
rateLimiter.ts             # *.v1.txt
   prompts/                # bot, handlers, formatters
   telegram/               # fingerprint, html, logger, errors
   lib/
  test/                    # pages/, components/, api/
 dashboard/                # wf1-daily-pipeline.json ... wf5-manual-
  src/
 n8n/                      # seeds demo data and runs the full pipeline
  workflows/
run.json
 scripts/
  demo.ts
once
  n8n-import.sh
 .github/workflows/ci.yml

Scripts in the root package.json : dev , build , test , lint , typecheck , db:migrate ,
db:seed , kb:ingest , n8n:import , demo .

Build milestones and acceptance criteria

Build in this order. Each milestone ends with passing tests and a short "how to verify"
note from Claude Code. Do not start the next one until the current one is accepted.

  1. Foundation. Monorepo, Docker Compose, env validation, Drizzle schema and
     migrations, seed, /health , CI.
            docker compose up starts db, n8n, core-api and dashboard with no errors.
            GET /health returns OK for the database; migrations create every table and the
           vector extension.

  2. Ingestion and filtering. All source adapters, normalisation, fingerprinting, dedupe,
     filter rules, fixtures.
            POST /ingest/{source} in demo mode stores fixture jobs; running it twice adds
           0 new rows.
           The Adzuna-and-Greenhouse duplicate in the fixtures collapses to one
           Greenhouse row.
           A job titled "Senior Engineer" or asking for "4+ years" ends as filtered_out with
           a reason.

  3. Knowledge base. Resume upload and text extraction, chunker, Gemini embedder,
     FakeLLM embedder, retriever, kb:ingest .

                                                                                         22 / 24
           Ingesting the demo resume creates one or more chunks per project.
           For a fixture job about React, retrieval returns the React project chunk first.
  4. Scoring and generation. LLM provider interface, rate limiter, the three prompts, Zod
     schemas, grounding check.
           Scoring a fixture job stores a job_matches row with a valid score.
           Invalid LLM JSON triggers exactly one retry; unknown chunk IDs are rejected.
           A fake cover letter containing an invented employer fails the grounding check.
  5. Telegram bot. Bot, digest, buttons, commands, chat-ID lock.
           With a real token, /start works and the digest arrives with working buttons.
           Pressing Applied changes the status and writes a status_events row.
           A message from a different chat gets no reply.
  6. n8n workflows. WF-1 to WF-5 as JSON, import script, error workflow.
           After npm run n8n:import , all five workflows appear in n8n, active, with no
           credential prompts.
           Running WF-1 manually completes and writes a runs row with counts.
           Stopping one source's API (wrong key) still lets WF-1 finish, with that error
           recorded.
  7. Dashboard. All seven pages with loading, empty and error states.
           Changing a status on Job detail shows up in Pipeline and Insights without a page
           reload.
           Adding a company by pasting a Greenhouse careers URL saves the right token.
  8. Weekly summary, demo and polish. Weekly summary, npm run demo , README with
     screenshots, architecture diagram and a 2-minute demo script.
           A fresh clone with DEMO_MODE=true runs npm run demo and shows populated
           dashboard pages with no API keys.
           The README lets a new developer reach a working setup in under 15 minutes.

Definition of done

The project is done when all eight milestones pass their acceptance criteria and every
item below is true.

      npm test , npm run lint and npm run typecheck pass locally and in CI, with no
     network access.

                                                                                                                                                                                                                                                        23 / 24
docker compose up followed by npm run demo works on a fresh clone with no API
keys.
With real keys, the system runs unattended for 7 days in a row, sending a digest each
morning and a summary on Sunday.
No job is shown twice in Telegram within 30 days.
Every generated cover letter is linked to the knowledge chunks it used, and
grounding failures are visible to the user.
No secret appears in the repository, logs or Git history.
README includes: what it does, an architecture diagram, setup steps, how to get
each free API key, demo mode, screenshots of the dashboard and Telegram,
limitations, and future ideas.
Nothing in the system applies to a job or contacts anyone on the user's behalf.

                                                                                                                                                                                                                                             24 / 24
