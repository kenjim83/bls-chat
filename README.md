# BLS Labor Data Chat

[DEMO APP](https://bls-chat.fly.dev/)

A local, single-user chat app whose agent answers questions about U.S. labor force statistics
from the BLS Current Population Survey (`LN` database: employment, unemployment, participation,
by age, sex, race, education, occupation, industry and more).

Next.js 16 · AI SDK 7 · OpenRouter · SQLite (better-sqlite3 + Drizzle) · TanStack Query + Axios ·
shadcn/ui (Base UI) + AI Elements · Recharts. See [docs/PLAN.md](docs/PLAN.md) for the design.

## Setup

Requirements: Node 22+ (developed on Node 24).

```bash
npm install
cp .env.example .env   # then fill in OPENROUTER_API_KEY and BLS_CONTACT_EMAIL
npm run bls:import     # downloads ~425 MB from BLS and builds data/bls.db (~440 MB, ~1 min)
npm run dev            # http://localhost:3000
```

`BLS_CONTACT_EMAIL` is required because BLS rejects scripted downloads whose User-Agent has no
contact email. It is sent only to download.bls.gov.

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` / `build` / `start` | Next.js dev server / production build / serve the build |
| `npm run bls:import` | Download changed BLS files into `data/raw/ln/` and rebuild `data/bls.db` |
| `npm run bls:import -- --skip-download` | Rebuild `bls.db` from files already downloaded |
| `npm run bls:import -- --force` | Re-download every file |
| `npm test` | Unit tests (Vitest): importer, queries, stats, periods, persistence, search |
| `npm run test:e2e` | Playwright UI tests (first run `npx playwright install chromium`); `E2E_LLM=1` adds a live-model test |
| `npm run eval` | Agent evals against the real data (`-- --model <id>` or `-- --all`) |
| `npm run check` | Typecheck + lint + unit tests |
| `npm run db:generate` | Generate a Drizzle migration after changing `src/server/db/app/schema.ts` |

The BLS data refreshes monthly with the Employment Situation release; re-run `npm run bls:import`
afterwards. The running app picks up the new `bls.db` automatically.

## Deploy (Fly.io)

`fly.toml` and the `Dockerfile` run the app on one machine with a 3 GB volume at `/data` holding
both SQLite files. The app has no login: anyone with the URL can chat (on your OpenRouter key) and
read every conversation. Secrets are set on Fly, never committed:

```bash
fly apps create <app-name>
fly volumes create bls_data --region sjc --size 3
fly secrets set OPENROUTER_API_KEY=... BLS_CONTACT_EMAIL=...
fly deploy --ha=false
fly ssh console -C "npm run bls:import"   # first time, and after each monthly BLS release
```

Keep the app at a single machine (SQLite on one volume). Use a separate OpenRouter key with a
credit limit for the deployment.

## How it works

- **Data.** `scripts/bls-import.ts` streams the tab-separated BLS files into `data/bls.db`
  (read-only for the app): `series` (68k series, one column per attribute code), `observation`
  (9.3M rows), `dimension` (all 36 lookup files), `standard_error`, plus an FTS5 index over series
  titles and attribute text. Chat history lives separately in `data/app.db`.
- **Agent.** `POST /api/v1/chat` runs `streamText` with six read-only tools
  (`src/server/agent/tools.ts`): `search_series`, `list_dimension_values`, `get_series_info`,
  `get_observations`, `compute_stats` and `show_chart`. Math happens in code, never in the model.
  The system prompt restricts it to BLS labor data and requires series-ID citations.
- **API.** Versioned under `/api/v1` (`src/app/api/v1`); request/response schemas are shared in
  `src/lib/api/v1/schemas.ts`.
- **UI.** `useChat` streams the conversation; everything else (conversation list, search,
  rename/delete, model list) goes through Axios + TanStack Query. Tool calls collapse into a single
  "Used N data lookups" line, and `show_chart` results render as charts.
- **Models.** Three curated OpenRouter models in `src/lib/models.ts` (all support tool calling).
  Titles use `TITLE_MODEL` with minimal reasoning effort.

## Layout

```
scripts/            bls-import.ts, eval.ts
src/app/            pages (/, /c/[id]) and /api/v1 route handlers
src/components/     chat/, sidebar/, charts/, ui/ (shadcn), ai-elements/ (vendored)
src/lib/            env, models, API schemas, Axios client, TanStack Query hooks, chat instances
src/server/         agent/ (tools, prompt, titles), bls/ (import + queries), db/app (Drizzle)
drizzle/            app.db migrations (incl. FTS5 search triggers)
tests/              unit/ (Vitest), e2e/ (Playwright), fixtures/bls (small LN sample)
```
