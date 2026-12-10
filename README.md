# AI Job Hunt Agent 

A local agent that finds entry-level tech jobs, ranks them against your resume, drafts a cover letter grounded in your own projects, and sends you a Telegram digest with **Applied / Save / Skip** buttons.

It never applies to jobs for you. You decide, you apply, the agent keeps the paper trail.

- **No database server, no Docker, no setup step.** An embedded Postgres (PGlite) keeps the data in a local folder and prepares itself on first start.
- **Runs its own schedule.** No n8n or cron needed (n8n is optional).
- **Keyless job sources.** Greenhouse, Lever and Ashby company boards, Arbeitnow and RemoteOK feeds. Nothing to sign up for.
- **One required key:** Gemini (free, no card). A Telegram bot (free) is optional but recommended.
- **Demo mode.** `npm run demo` runs the whole pipeline on fixtures with a built-in test model, in its own data folder. No keys needed.

## What it does

| Step        | Description                                                                                                                                                          |
| ----------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Collect     | Pulls jobs on a schedule from company boards and public remote feeds.                                                                                                |
| Deduplicate | The same role from two sources becomes one row. Company-board copies win.                                                                                            |
| Filter      | Drops senior roles, roles asking for more than N years, roles restricted to other regions, stale postings and off-target titles. Every dropped job keeps its reason. |
| Score       | Gemini rates the fit against your resume (0–100) and lists matched and missing skills.                                                                               |
| Retrieve    | Your projects and achievements are embedded and stored locally. The best matches for each job are retrieved.                                                         |
| Write       | A cover letter is drafted only from retrieved chunks. A second check flags any claim not found in your sources.                                                      |
| Notify      | A Telegram digest with buttons to mark each job Applied, Save or Skip.                                                                                               |
| Track       | A status machine (`new → scored → notified → applied → interviewing → offer`) records every change.                                                                  |
| Review      | A local dashboard shows jobs, a pipeline board, insights and the knowledge base.                                                                                     |

## Architecture

```
  Telegram (grammY, long polling)          Dashboard (React + Vite, :5173)
              │                                      │ /api proxy
              ▼                                      ▼
┌──────────────────────── core-api (Express + TypeScript, :4000) ───────────────┐
│ sources/   Greenhouse · Lever · Ashby · Arbeitnow · RemoteOK (keyless)         │
│ services/  ingest · filter · score · generate · digest · insights · status     │
│ rag/       chunker · embeddings · vector search                                │
│ llm/       Gemini client · rate limiter · validated JSON answers               │
│ pipeline/  daily pipeline · built-in scheduler · one-at-a-time workflow runner │
│ db/        PGlite (embedded Postgres + pgvector) in a local data folder        │
└──────────────────────────────────────────────────────────────────────────────┘
```

## Setup

Requires Node 20+. The commands work the same in PowerShell, cmd and bash.

```bash
npm install
cp .env.example .env     # PowerShell: Copy-Item .env.example .env   — then fill in the keys below
npm run dev              # API on :4000, bot, scheduler, dashboard on http://127.0.0.1:5173
```

There is no separate database step: the API creates the data folder, applies migrations and adds the starter company boards on its first start.

Try it first without any keys:

```bash
npm run demo             # fixtures + built-in test model, in a separate demo data folder
```

To browse the demo in the dashboard, set `DEMO_MODE=true` in `.env` and run `npm run dev`. Set it back to `false` for your real data; the two never mix.

### Keys

1. **Gemini (free, no card, required):** create a key in Google AI Studio and set `GEMINI_API_KEY`. Keep billing disabled on the project so it stays on the free tier. The default models are in `.env.example`; check https://ai.google.dev/gemini-api/docs/models if they change.
2. **Telegram (optional):** message @BotFather, run `/newbot`, copy the token into `TELEGRAM_BOT_TOKEN`, leave `TELEGRAM_CHAT_ID` empty and start the app. Send `/start` to your bot: it replies with your chat ID. Put it in `TELEGRAM_CHAT_ID` and restart. From then on the bot answers only that chat. Without a token, digests are written to `demo-output/telegram.log`.
3. **Core API token:** `CORE_API_TOKEN` is a long random string that protects the API. Generate one with `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`.

Job sources need no keys. Add more company boards in the dashboard's Settings page by pasting a careers link (for example `https://boards.greenhouse.io/acmelabs`), or add them to `config/boards.json`.

**Then upload your resume** (Knowledge base page, PDF or pasted text) and add your projects and achievements as entries or Markdown files in `knowledge/`. Scoring and cover letters need the resume; until then the pipeline only collects and filters jobs, and the run shows why.

### Where the data is

Leave `DATA_DIR` empty to use the local app-data folder:

| OS      | Folder                                              |
| ------- | --------------------------------------------------- |
| Windows | `%LOCALAPPDATA%\job-hunt-agent\data`                |
| macOS   | `~/Library/Application Support/job-hunt-agent/data` |
| Linux   | `~/.local/share/job-hunt-agent/data`                |

Demo mode uses a `demo` folder next to it. Delete a folder to start over.

**Never put the data folder in OneDrive, Dropbox, iCloud or Google Drive.** Sync clients turn the database files into cloud placeholders and lock them, and the database then cannot open. The app refuses such a `DATA_DIR` with an explanation.

Only one process can open the data folder at a time. While the API runs, use the dashboard (for example "Re-index" instead of `npm run kb:ingest`). Stop the app with Ctrl+C so it closes the database cleanly.

## Schedule

With `SCHEDULER=builtin` (the default) the API runs, in your `TZ`:

| Workflow       | When         | What                                                            |
| -------------- | ------------ | --------------------------------------------------------------- |
| daily pipeline | 06:00 daily  | collect, filter, score (up to `maxScoresPerRun`), write letters |
| daily digest   | 08:30 daily  | Telegram cards for the best new matches                         |
| weekly summary | Sunday 09:00 | the funnel for the week                                         |

If the laptop was off at that time, the missed run happens when the app next starts (the same day for the daily ones, within three days for the weekly one). It never runs the same slot twice. `/pause` in Telegram, or the switch on the Settings page, skips scheduled runs. The dashboard's "Run now" buttons run any workflow immediately, one at a time.

## Commands

| Command              | What it does                                                                                      |
| -------------------- | ------------------------------------------------------------------------------------------------- |
| `npm run dev`        | Build watcher, API and dashboard. The API restarts cleanly after each successful compile.         |
| `npm start`          | Build and run the API only (no watcher, no dashboard).                                            |
| `npm run demo`       | Run the demo pipeline once, in the demo data folder.                                              |
| `npm run kb:ingest`  | Re-embed the resume and `knowledge/` (stop the API first); unchanged content is skipped.          |
| `npm run db:migrate` | Optional: create the data folder and apply migrations without starting the API. Needs no keys.    |
| `npm run db:seed`    | Optional: add default settings and the starter company boards (safe to repeat).                   |
| `npm run build`      | Build core-api and the dashboard.                                                                 |
| `npm test`           | Unit and database tests. They use in-memory and temporary databases, so nothing needs setting up. |
| `npm run typecheck`  | `tsc --noEmit` for both workspaces.                                                               |
| `npm run lint`       | ESLint and a Prettier check.                                                                      |

## Telegram commands

`/today` resends today's matches · `/saved` lists saved jobs · `/stats` shows the funnel · `/status <jobId> <status>` changes a status · `/pause` and `/resume` control scheduled runs. Job cards have Applied / Save / Skip / Cover letter buttons.

## Optional: n8n scheduling

Set `SCHEDULER=n8n` to let n8n run the schedule instead (the built-in scheduler then stays off, and "Run now" goes through n8n). Install n8n separately (for example `npx n8n`), then import the workflows from `n8n/workflows` (Workflows → Import from file). They call the API at `http://127.0.0.1:4000` with the `x-api-token` header, which needs `CORE_API_TOKEN` set in n8n's environment. WF-1 ingests every source in `ENABLED_SOURCES` with one call and scores the whole per-run budget with one call.

Two things to check on first import: the error workflow setting in WF-1 to WF-3 refers to WF-4 by name, and n8n may ask you to link it by ID.

## Safety and privacy

- The agent never submits applications and never logs in to job sites.
- Job descriptions are treated as data, wrapped in delimiters, and the prompts tell the model to ignore instructions inside them.
- Cover letters are built only from your resume and knowledge base. The grounding check flags anything else.
- Secrets live only in `.env`. Logs redact keys, tokens, resume text and prompts.
- The API and the dashboard listen on `127.0.0.1` only, so other machines on your network cannot reach them.
- The dashboard's `/api` proxy adds the API token only for requests from the dashboard itself; requests from other websites get 403.

## Limitations

- Free Gemini limits are low. `LLM_MAX_REQUESTS_PER_MINUTE` and `maxScoresPerRun` keep usage inside them. When the daily quota runs out, the run stops scoring and the rest waits for the next run; no job is blamed for it.
- A job whose scoring fails three times (or whose answer cannot be parsed) is parked; the job page has a "Retry scoring" button.
- Scoring is only as good as the resume and knowledge base you give it.
- India coverage comes from company boards. Arbeitnow and RemoteOK are mostly Europe and US, so they mainly add remote roles that the location filter allows.
- The location filter uses a fixed list of regions and cities. A remote role limited to a place not on that list can still get through; scoring ranks it lower.
- RemoteOK's terms ask for a link back and the name "Remote OK". The digest card shows the source name and links to the job.
- Scraping LinkedIn, Naukri or Indeed is not included. Their terms forbid it and they block automated access.
- Adzuna and Jooble are supported in code but off by default until their keys are approved. Add `adzuna` or `jooble` to `ENABLED_SOURCES` once you have them.
- Single user. There is no login beyond the API token.

## Project layout

```
core-api/     Express API, services, pipeline, Telegram bot, migrations (drizzle/)
dashboard/    React dashboard (Vite)
n8n/workflows Optional n8n workflow exports (WF-1..WF-5)
config/       default settings and starter company boards
fixtures/     demo source responses, demo resume, test-model answers
knowledge/    your projects and achievements in Markdown (examples/ has samples)
scripts/      dev runner
```

The database is not in the repository folder; see [Where the data is](#where-the-data-is).

The full spec is in `AI Job Hunt Agent — Problem Statement & Build Spec.pdf`; `SPEC.md` is the extracted text.
#   A I _ J O B _ H U N T _ A G E N T 
 
 
