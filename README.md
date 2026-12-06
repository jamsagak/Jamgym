# Jamgym

A mobile-first, gamified gym companion with an AI coach. Log workouts with forms **or** by chatting with the coach ("hice press de banca 3x10 con 15 kg, la última costó"). Both paths call the same service functions and write to the same Postgres database, so the coach always knows what you logged manually.

- **Progression engine** — double progression for strength (increase / add reps / deload / decrease) and one-variable-at-a-time cardio progression. The coach never invents numbers: it reads them from the engine.
- **Game layer** — XP per muscle-group skill, player level, achievements (PRs, milestones, level-ups, weekly streaks) and weekly missions.
- **AI coach** — Claude (`claude-opus-5-5`) with tools over the service layer: read the athlete summary, find/create exercises, log workouts, read history, get recommendations, update the profile/coach notes, create routines, undo the last log.

The UI and the coach speak Spanish; code and docs are in English.

## Architecture

```
src/
  domain/      Pure TypeScript rules (no framework/DB): progression, oneRepMax, xp,
               achievements, missions, dates. Fully unit-tested.
  db/          Drizzle schema, lazy client singleton, idempotent seed.
  server/      Repositories + application services — the ONLY way to read/write data.
               exercises/ workouts/ progression/ gamification/ athlete/ routines/ coach/
               schemas.ts holds the zod input schemas shared by server actions and AI tools.
  ai/          Coach system prompt (static, cached), tools (thin wrappers over services), chat handler.
  app/         Next.js App Router pages, server actions, /api/chat, /login.
  components/  UI (game, training, exercises, coach, profile, charts, nav, toast).
drizzle/       Generated SQL migrations (committed).
scripts/       migrate.mjs (plain JS, also used in the container).
tests/         Integration tests against a real Postgres.
```

## Local setup

Requirements: Node 22.9+, Docker.

```bash
npm install
docker compose up -d          # Postgres 17 on localhost:5433 (also creates jamgym_test)
```

Create `.env.local` (see `.env.example`):

```bash
DATABASE_URL=postgres://jamgym:jamgym@localhost:5433/jamgym
ANTHROPIC_API_KEY=            # optional, enables the coach
APP_PASSWORD=                 # empty = auth disabled (local dev)
AUTH_SECRET=                  # required when APP_PASSWORD is set
# APP_TIMEZONE=Europe/Madrid  # optional, defines "today"
```

Then:

```bash
npm run db:migrate
npm run db:seed               # ~95 exercises with Spanish guides + empty profile; safe to re-run
npm run dev                   # http://localhost:3000
```

### Claude credentials

- Set `ANTHROPIC_API_KEY` in `.env.local`, **or**
- run `ant auth login` and set `COACH_USE_ANT_PROFILE=true` (local development only).

Without credentials the chat answers with a friendly message and the rest of the app works normally. The deployed server always needs `ANTHROPIC_API_KEY`.

## Scripts

| Script | What it does |
| --- | --- |
| `npm run dev` / `build` / `start` | Next.js |
| `npm run lint` / `typecheck` | ESLint / `tsc --noEmit` |
| `npm test` | Vitest (unit tests; integration tests run when `TEST_DATABASE_URL` is set) |
| `npm run db:generate` | Generate a SQL migration from `src/db/schema.ts` |
| `npm run db:migrate` | Apply migrations in `drizzle/` |
| `npm run db:seed` | Seed exercises and the profile (idempotent) |

Integration tests wipe their database, so they use a separate one:

```bash
TEST_DATABASE_URL=postgres://jamgym:jamgym@localhost:5433/jamgym_test npm test
```

## Deploying on Easypanel

1. **Postgres service**: create a Postgres service in the project and copy its internal connection string.
2. **App service**: create an App from the GitHub repo `jamsagak/Jamgym`, build type **Dockerfile** (path `Dockerfile`).
3. **Environment variables**:
   - `DATABASE_URL` — the internal Postgres URL from step 1
   - `ANTHROPIC_API_KEY` — your Claude API key
   - `APP_PASSWORD` — the password for the app
   - `AUTH_SECRET` — a long random string (`openssl rand -hex 32`)
   - `APP_TIMEZONE` — optional, e.g. `Europe/Madrid`
4. **Domain**: add your domain and point it to container **port 3000** (HTTPS is handled by Easypanel).
5. Deploy. On every start the container runs the migrations and the idempotent seed, then `node server.js`.
