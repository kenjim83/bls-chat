# BLS Labor Data Chat Agent — Implementation Plan

A local, single-user Next.js chat app whose agent answers questions about US labor force
statistics from the BLS Current Population Survey (`LN` database).

## 1. Decisions

| Topic | Decision |
|---|---|
| Users / auth | Single user, no login |
| Hosting | Local only (`next dev` / `next start`) |
| Chat streaming | AI SDK `useChat` (fetch-based) |
| Other data fetching | Axios + TanStack Query |
| BLS data | Import all of `ln.data.1.AllData` + `ln.series` + all mapping files |
| Refresh | Manual import script |
| Models | 5 curated, tool-capable OpenRouter models |
| Features | Conversation history, search across conversations, rename/delete, auto titles, model picker |
| Agent scope | BLS labor data only; politely declines anything else |
| Cost controls | None for now |

## 2. Stack (versions current as of 2026-11-30)

| Layer | Package | Version |
|---|---|---|
| Framework | `next`, `react` | 16.4, 19.3 |
| Language | TypeScript (strict) | — |
| Agent / LLM | `ai`, `@ai-sdk/react`, `@openrouter/ai-sdk-provider` | 7.0, 4.0, 3.1 |
| Validation | `zod` | 4.6 |
| Env config | `@t3-oss/env-nextjs` | 0.13 |
| DB driver / ORM | `better-sqlite3`, `drizzle-orm`, `drizzle-kit` | 13.2, 0.45, 0.31 |
| Data fetching | `axios`, `@tanstack/react-query` | 1.21, 5.108 |
| UI | `tailwindcss`, shadcn/ui, AI Elements | 4.3 |
| Markdown streaming | `streamdown` | 2.8 |
| Charts | `recharts` (via shadcn chart) | 3.11 |
| Logging | `pino` | 10.4 |
| Scripts | `tsx` | 4.23 |
| Tests | `vitest`, `@playwright/test`, `msw` | 5.1, 1.65, 3.0 |

Notes
- `better-sqlite3` is a native module: add it to `serverExternalPackages` in `next.config.ts`
  and set `export const runtime = "nodejs"` on every route handler that touches the DB.
- AI SDK v7 APIs moved fast across majors — verify names (`streamText`, `stopWhen`,
  UI message stream response, `useChat` transport) against the v7 docs while building.

## 3. Architecture

```
Browser
 ├─ useChat ───────────────► POST /api/v1/chat  (stream)
 │                             └─ streamText(OpenRouter model, tools, system prompt)
 │                                  └─ tools ─► bls.db (read-only)
 │                             └─ onFinish ─► app.db (persist messages, maybe title)
 └─ Axios + TanStack Query ─► /api/v1/conversations, /api/v1/search, /api/v1/models
                                └─ app.db / OpenRouter /models (cached)
```

Two SQLite files under `data/` (git-ignored):
- `data/app.db` — conversations and messages (read/write, WAL mode).
- `data/bls.db` — BLS data (opened `readonly: true` by the app; written only by the import script).

Keeping them separate means a re-import never touches chat history, and the app can never
accidentally write BLS data.

## 4. Project layout

```
src/
  app/
    layout.tsx, providers.tsx          # QueryClientProvider, theme
    page.tsx                           # new chat
    c/[id]/page.tsx                    # existing conversation
    api/v1/
      chat/route.ts                    # POST: stream agent response
      conversations/route.ts           # GET list, POST create
      conversations/[id]/route.ts      # GET (with messages), PATCH rename, DELETE
      search/route.ts                  # GET ?q=
      models/route.ts                  # GET curated models + OpenRouter metadata
  components/
    chat/        # Chat, MessageList, Message, PromptInput, ModelPicker, ToolCallView
    charts/      # SeriesChart (renders show_chart tool output)
    sidebar/     # ConversationList, ConversationItem (rename/delete), SearchBox
    ui/          # shadcn + AI Elements
  lib/
    env.ts                             # @t3-oss/env-nextjs schema
    http.ts                            # Axios instance
    queries/                           # TanStack Query hooks + query keys
    models.ts                          # curated model list
  server/
    db/app/{client,schema}.ts          # Drizzle for app.db
    db/bls/client.ts                   # better-sqlite3 read-only handle for bls.db
    bls/                               # data-access functions (pure, unit-tested)
      search.ts, series.ts, observations.ts, stats.ts, periods.ts
    agent/
      system-prompt.ts
      tools.ts                         # AI SDK tool definitions (zod schemas → server/bls)
      title.ts                         # auto-title generation
scripts/
  bls-import.ts                        # download + build bls.db
drizzle/                               # app.db migrations
tests/
  unit/, e2e/, evals/
docs/PLAN.md
```

## 5. Environment (`.env`)

```
OPENROUTER_API_KEY=            # required
BLS_CONTACT_EMAIL=             # required by BLS for scripted downloads (sent in User-Agent)
APP_DB_PATH=./data/app.db
BLS_DB_PATH=./data/bls.db
TITLE_MODEL=z-ai/glm-5.3-flash # cheap model for auto titles
```

Validated at startup by `src/lib/env.ts`; missing keys fail fast with a clear error.

## 6. BLS data import (`npm run bls:import`)

### Source facts (from `ln.txt`)
- Tab-separated, header row first, ASCII.
- `ln.data.1.AllData` (~393 MB): `series_id, year, period, value, footnote_codes`.
- `ln.series` (~15 MB): series ID, title, one code column per dimension, begin/end year+period.
  Exact header names are not documented — the importer reads them from the header row.
- 36 mapping files (`ln.ages`, `ln.sexs`, `ln.race`, `ln.indy`, `ln.occupation`, `ln.lfst`,
  `ln.periodicity`, `ln.seasonal`, `ln.footnote`, …): code + text (some have extra columns).
- `ln.aspect`: standard errors, 2026 onward only. Imported, low priority for tools.
- Series ID prefix: `LNS` = seasonally adjusted, `LNU` = not. Nothing else is decodable.
- Periods: `M01–M12` monthly, `M13` annual avg of monthly series, `A01` annual-only series,
  `Q01–Q04` quarterly.
- BLS returns "Access Denied" without a User-Agent containing a contact email.

### Steps
1. Fetch the file list from `ln.txt` (hard-coded list as fallback) into `data/raw/<YYYY-MM-DD>/`,
   streaming to disk, with `User-Agent: bls-chat-local/1.0 (${BLS_CONTACT_EMAIL})`. Skip files whose
   size + `Last-Modified` match an existing download.
2. Build into `data/bls.tmp.db` with `journal_mode=OFF`, `synchronous=OFF`, large `cache_size`.
3. Create tables (below), stream-parse each TSV line by line (`readline`), insert via prepared
   statements in batched transactions (~50k rows).
4. Convert non-numeric values (`-`, blank) to `NULL`; trim all fields (BLS pads with spaces).
5. Create indexes and the FTS5 index after loading (much faster than before).
6. `ANALYZE`, `VACUUM`, then atomically rename `bls.tmp.db` → `bls.db`.
7. Write an `import_meta` row (source dates, row counts, duration) and print a summary.

### `bls.db` schema
```sql
CREATE TABLE dimension (            -- all mapping files in one table
  dimension TEXT NOT NULL,          -- 'ages', 'sexs', 'race', 'indy', ...
  code      TEXT NOT NULL,
  text      TEXT NOT NULL,
  extra     TEXT,                   -- JSON of any additional columns
  PRIMARY KEY (dimension, code)
) WITHOUT ROWID;

CREATE TABLE series (
  series_id     TEXT PRIMARY KEY,
  title         TEXT NOT NULL,
  seasonal      TEXT NOT NULL,      -- 'S' | 'U'
  periodicity   TEXT,               -- from periodicity code column
  dims          TEXT NOT NULL,      -- JSON {ages: '00', sexs: '2', ...} for every code column
  begin_year INT, begin_period TEXT, end_year INT, end_period TEXT,
  -- plus one real column per dimension code (ages_code, sexs_code, ...) generated from the header
  ...
) WITHOUT ROWID;
CREATE INDEX ... ON series(<each frequently filtered code column>);

CREATE VIRTUAL TABLE series_fts USING fts5(series_id UNINDEXED, title, dims_text);
-- dims_text = concatenated human-readable dimension texts, so "women" matches sexs=2

CREATE TABLE observation (
  series_id TEXT NOT NULL,
  year      INT  NOT NULL,
  period    TEXT NOT NULL,
  value     REAL,
  footnotes TEXT,
  PRIMARY KEY (series_id, year, period)
) WITHOUT ROWID;

CREATE TABLE standard_error (... same shape as observation ...) WITHOUT ROWID;
CREATE TABLE import_meta (key TEXT PRIMARY KEY, value TEXT);
```

Expect `bls.db` to be roughly 1 GB. Import target: under ~5 minutes on a laptop.

## 7. Agent design

### System prompt (summary)
- Role: analyst for US labor force data from the BLS CPS (`LN`) database, as imported on `<import date>`.
- Only answer questions about this data and how to interpret it (definitions, methodology,
  seasonal adjustment). Politely decline anything else in one sentence and suggest a relevant question.
- Always look up data with tools — never state a number from memory.
- Always cite the series IDs and the latest period used; say whether data is SA or NSA.
- Default to seasonally adjusted monthly data when it exists; explain when only NSA or annual exists.
- Never compare series of different frequencies or SA status without saying so.
- Mention that SA history is revised annually for the prior 5 years when discussing recent changes.
- Prefer a chart (`show_chart`) when the answer is a trend over time.

### Tools (zod-typed, all read-only against `bls.db`)

| Tool | Input | Output |
|---|---|---|
| `search_series` | `query`, optional filters (`seasonal`, `periodicity`, any dimension code), `limit ≤ 25` | ranked `{series_id, title, seasonal, periodicity, begin, end}` |
| `list_dimension_values` | `dimension`, optional `query` | `{code, text}[]` — lets the agent discover valid filter codes |
| `get_series_info` | `series_ids[] ≤ 10` | title, decoded dimensions, coverage, footnote meanings |
| `get_observations` | `series_ids[] ≤ 6`, `start`, `end`, `frequency` (`monthly`/`quarterly`/`annual`) | rows `{date, period, value, footnotes}`; capped at ~600 points per series with a `truncated` flag |
| `compute_stats` | `series_id`, `start`, `end`, `metrics[]` (`change`, `pct_change`, `yoy`, `min`, `max`, `mean`, `latest`) | numbers computed in TypeScript, not by the model |
| `show_chart` | `series_ids[] ≤ 6`, `start`, `end`, `frequency`, `title`, `kind` (`line`/`bar`) | data payload the client renders as a Recharts chart |

Period handling lives in `server/bls/periods.ts` (one tested module): `M13` and `A01` map to
annual, `Q0n` to quarterly, `M01–M12` to monthly; dates are normalized to `YYYY-MM`.

### Loop
`streamText` with the selected OpenRouter model, the tools above, and a step limit of ~8.
Tool errors are returned to the model as structured messages, not thrown.

## 8. App database (`app.db`, Drizzle)

```ts
conversations: id (uuid), title (nullable), model, created_at, updated_at
messages:      id, conversation_id (FK, cascade delete), role, parts (JSON — AI SDK UIMessage parts),
               text (plain text extracted for search), model, created_at
messages_fts:  FTS5 over messages.text + conversations.title, kept in sync with triggers
```

## 9. API

| Route | Method | Purpose |
|---|---|---|
| `/api/v1/chat` | POST | `{conversationId, messages, model}` → streamed response; creates the conversation if new; persists user + assistant messages in `onFinish`; triggers auto-title on the first exchange |
| `/api/v1/conversations` | GET | list (id, title, updated_at), newest first |
| `/api/v1/conversations/:id` | GET / PATCH / DELETE | messages; rename `{title}`; delete |
| `/api/v1/search?q=` | GET | FTS5 match → `{conversation_id, title, snippet}` |
| `/api/v1/models` | GET | the 5 curated models enriched with name / context / pricing from OpenRouter `/api/v1/models` (cached 1 h in memory) |

All inputs validated with zod; errors returned as `{error: {code, message}}` with proper status codes.

### Versioning
- All routes live under `/api/v1/` (path versioning — simple, visible in logs and devtools,
  works with Next.js file-based routing with no middleware).
- The version is defined once: `API_BASE = "/api/v1"` in `src/lib/http.ts` is the Axios `baseURL`,
  and `useChat`'s transport points at `` `${API_BASE}/chat` ``. Nothing else hard-codes the prefix.
- Request/response zod schemas live in `src/lib/api/v1/` and are shared by route handlers and
  client hooks, so the types for a version are defined in one place.
- Breaking changes (removed/renamed fields, changed semantics) go in a new `api/v2/` folder;
  additive changes (new optional fields, new routes) stay in v1. v1 is removed once the client no
  longer calls it — with a single local client there is no long deprecation window.

## 10. Models

OpenRouter has no ranking API, so the list is a config file (`src/lib/models.ts`), seeded from the
openrouter.ai/rankings weekly top list on 2026-11-30 (near-duplicate DeepSeek variant dropped).
All five support tool calling (verified via `/api/v1/models` `supported_parameters`).

| # | Model ID | Context | $ / 1M in / out |
|---|---|---|---|
| 1 | `deepseek/deepseek-v4.1-flash-1017` (default) | 1M | 0.02 / 0.20 |
| 2 | `tencent/hy4-flash` | 1M | 0.07 / 0.28 |
| 3 | `z-ai/glm-5.3-flash` | 1M | 0.04 / 0.08 |
| 4 | `openai/gpt-6-luna` | 1.05M | 0.10 / 0.50 |
| 5 | `anthropic/claude-opus-5.5` | 1M | 4.00 / 20.00 |

The selected model is stored per conversation and can be changed per message; the picker
remembers the last choice for new chats (localStorage).

## 11. Frontend

- **Layout:** collapsible left sidebar (new chat button, search box, conversation list) + main chat pane.
- **Chat:** AI Elements `Conversation` / `Message` / `PromptInput`; Streamdown for markdown;
  stop button while streaming; auto-scroll; empty state with 4 example questions.
- **Tool calls:** compact collapsible "Looked up 3 series…" rows; `show_chart` renders `SeriesChart`.
- **Sidebar:** TanStack Query `['conversations']`; inline rename; delete with confirm dialog;
  optimistic updates with rollback; invalidate after a chat finishes (new title / updated_at).
- **Search:** debounced (250 ms) `['search', q]` query; results show highlighted snippets and open the conversation.
- **Errors:** toast on API errors; inline retry on a failed stream.
- **Accessibility:** keyboard shortcuts (⌘K search, ⌘⇧O new chat), focus management, ARIA from shadcn.

## 12. Auto titles

After the first assistant response finishes, `server/agent/title.ts` calls `generateText` with
`TITLE_MODEL` on the first user message (≤ 6 words, no quotes). Runs after the stream closes so it
never delays the response; on failure, fall back to the first 50 characters of the user message.

## 13. Quality

- **Unit (Vitest):** period parsing, stats math, search ranking, TSV parser edge cases
  (padding, `-` values, missing footnotes), against a small fixture `bls.db` built by the importer
  from sample files in `tests/fixtures/`.
- **API (Vitest + MSW):** route handlers with OpenRouter mocked.
- **E2E (Playwright):** new chat → streamed answer → appears in sidebar → rename → search → delete.
- **Agent evals (`npm run eval`):** ~25 questions with known answers (e.g. "unemployment rate in
  April 2020, SA" → `LNS14000000`), scored on correct series ID, correct value, and refusal of off-topic
  prompts. Run per model to justify the default.
- **Tooling:** ESLint, Prettier, `tsc --noEmit`, Husky + lint-staged pre-commit.
- **Logging:** pino with request IDs; log every tool call (name, args, duration, row count).

## 14. Milestones

1. **Scaffold** — Next.js, Tailwind, shadcn, env validation, Drizzle + app.db migration, lint/test tooling.
2. **Import** — `scripts/bls-import.ts`, full import working, row-count summary, fixture DB for tests.
3. **Data layer** — `server/bls/*` functions with unit tests.
4. **Agent** — tools, system prompt, `/api/chat` streaming with persistence; manual check with curl.
5. **Chat UI** — chat pane, model picker, tool-call views, charts.
6. **History** — sidebar, rename/delete, auto titles, search.
7. **Hardening** — evals, E2E, error states, README with setup steps.

## 15. Open items to verify during build

- Exact `ln.series` header columns (read on first download).
- AI SDK v7 API names (see §2 notes).
- `bls.db` size and import time on real data; add indexes only where queries need them.

## 16. Implementation notes (2026-11-30)

Built as planned, with these changes found during implementation:

- **Next.js 16.4 Cache Components** is on by default. It forbids the `runtime` route export, so
  §2's `runtime = "nodejs"` note does not apply; GET handlers call `connection()` before reading
  SQLite, and components that read the URL or create random ids render inside `<Suspense>`.
- **AI Elements `prompt-input`** targets Radix and doesn't type-check against the Base UI
  primitives shadcn now installs, so `src/components/chat/prompt-input.tsx` is a small custom
  input. The other AI Elements components (conversation, message, tool, shimmer) are used as-is.
- **New chats** start the first request on a shared AI SDK `Chat` instance and navigate to
  `/c/<id>`, which picks up the live stream (`src/lib/chat-instances.ts`).
- **Search ranking** adds a `specificity` column (how many attributes narrow the population) so
  headline series rank above narrow breakdowns.
- **Agent loop** allows 12 steps and forces a text-only final step so it always answers.
- **Titles** use `reasoning.effort = "minimal"`: GLM 5.3 Flash always reasons and otherwise spends
  its token budget before writing anything.
- **`bls.db` reloads automatically** when the importer replaces the file.
- Raw downloads live in `data/raw/ln/` (one copy, with `.download-meta.json` for change detection)
  rather than dated folders.
- Husky/lint-staged are not set up: the project is not a git repository yet.
- Observability is structured pino logs (one line per tool call and per saved turn); Langfuse/OTel
  is not wired up.

Results: full import 68,626 series / 9,352,056 observations / 252,044 standard errors in ~45 s
(441 MB). Unit tests 31/31. `npm run eval` on the default model: 12/12.
