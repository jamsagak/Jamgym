# Jamgym

A mobile-first, gamified gym companion with an AI coach. Log workouts with forms **or** by chatting with the coach ("hice press de banca 3x10 con 15 kg, la última costó"). Both paths call the same service functions and write to the same Postgres database, so the coach always knows what you logged manually.

- **Progression engine** — double progression for strength (increase / add reps / deload / decrease) and one-variable-at-a-time cardio progression. The coach never invents numbers: it reads them from the engine.
- **Game layer** — XP per muscle-group skill, player level, achievements (PRs, milestones, level-ups, weekly streaks) and weekly missions.
- **AI coach** — Claude (`claude-opus-5-5`) with tools over the service layer: read the athlete summary, find/create exercises, log workouts, read history, get recommendations, update the profile/coach notes, create routines, undo the last log.

- **Watch sync (Google Health)** — connect a Samsung Galaxy Watch (Samsung Health → Health Connect → Google Health app → Google Health API) from **Perfil**: cardio sessions become workouts (with a "Reloj" badge, XP and achievements), and steps, sleep, resting heart rate, active minutes and weight feed the **Cuerpo** screen, a daily "Recuperación" hint on Hoy, a weekly steps mission and the coach.

- **Multi-user, invite-only** — sign in with Google (Auth.js v5). The owner (ADMIN_EMAILS) invites friends by email from **Perfil → Invitaciones**; each person has their own profile, workouts, routines, achievements, chat and custom exercises, while the exercise library is shared.

The UI and the coach speak Spanish; code and docs are in English.

## Architecture

```
src/
  domain/      Pure TypeScript rules (no framework/DB): progression, oneRepMax, xp,
               achievements, missions, dates. Fully unit-tested.
  db/          Drizzle schema, lazy client singleton, idempotent seed.
  server/      Repositories + application services — the ONLY way to read/write data.
               exercises/ workouts/ progression/ gamification/ athlete/ routines/ coach/ users/
               body/ (weigh-ins, daily metrics, recovery) health/ (Google Health OAuth + sync)
               Every service takes the user id first; pages, server actions, /api/chat and
               the coach tools get it from the session (server/users/currentUser.ts), never
               from client input.
               schemas.ts holds the zod input schemas shared by server actions and AI tools.
  ai/          Coach system prompt (static, cached), tools (thin wrappers over services), chat handler.
  app/         Next.js App Router pages, server actions, /api/chat, /api/auth, /login.
  auth.ts      Auth.js config (Google, password fallback, dev test sign-in); auth.config.ts
               is the edge-safe part the middleware uses.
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
# Auth (all optional locally; see "Authentication" below)
AUTH_SECRET=                  # required whenever Google or APP_PASSWORD is set
AUTH_GOOGLE_ID=               # Google OAuth client id
AUTH_GOOGLE_SECRET=           # Google OAuth client secret
ADMIN_EMAILS=                 # comma-separated Google emails of the admins (you)
APP_PASSWORD=                 # fallback login as the owner when Google is not configured
# APP_URL=                    # optional public URL for the Google Health redirect URI (defaults to AUTH_URL / the request)
# COACH_DAILY_LIMIT=40        # coach messages per user and day (admins unlimited)
# APP_TIMEZONE=Europe/Madrid  # optional, defines "today" (also for the coach limit)
```

Without any auth variable the app runs as the owner user with no login, and `/login` offers a
development-only "usuario de prueba" sign-in (any email) to try the app as another person.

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

## Authentication and users

| Mode | When | Login |
| --- | --- | --- |
| Google | `AUTH_GOOGLE_ID` + `AUTH_GOOGLE_SECRET` set | "Continuar con Google", invite-only. The password form is hidden. |
| Password fallback | no Google, `APP_PASSWORD` set | The password signs in as the **owner** user, so a deploy without Google can never lock you out. |
| None | neither (local dev) | No login; requests act as the owner. Dev-only test sign-in on `/login`. |

Sessions are Auth.js JWT cookies (30 days), signed with `AUTH_SECRET`. Access is re-checked on every
request, so removing an invitation ends that person's access at once (their data is kept).

**Who can sign in with Google:** emails in `ADMIN_EMAILS` (admins), emails invited from
**Perfil → Invitaciones**, and the owner. Anyone else sees "Tu cuenta no tiene invitación".

**Owner and existing data.** Migration `0006_multi_user` creates one *owner* user and assigns every
existing row to it (profile, workouts, routines, achievements, chat, exercises you or the coach
created). The first person in `ADMIN_EMAILS` who signs in with Google *claims* that owner user
(its email, name and photo are filled in) instead of getting a new, empty account, so you keep all
your data. The password fallback always signs in as the owner too.

**Data model.** Every per-person table has `user_id` (`athlete_profile` is unique per user, achievement
codes are unique per user, one active routine per user). `strength_sets` and `cardio_logs` are not
denormalized: they belong to their workout's user and every query joins `workouts`. The exercise
library is shared (`owner_user_id` NULL, from the seed); exercises a user or the coach creates are
owned by that user and visible only to them. Only admins can edit guides of the shared library.

**Coach cost control.** Each non-admin user gets `COACH_DAILY_LIMIT` coach messages per day (default
40, app time zone) and a friendly message after that. Admins are unlimited and can switch the coach
off for a person in the invitations list.

**Provider tokens.** Sign-in stores no Google access/refresh tokens. `oauth_tokens` holds per-user
tokens for extra scopes (groundwork for a Google Health sync with the same OAuth client), encrypted
with AES-256-GCM using `TOKEN_ENCRYPTION_KEY` (or `AUTH_SECRET` when unset).

### Setting up Google sign-in

1. Google Cloud Console → APIs & Services → Credentials → **Create OAuth client ID** (type *Web application*).
2. **Authorized redirect URI:** `<APP_URL>/api/auth/callback/google`, e.g. `https://gym.example.com/api/auth/callback/google`
   (add `http://localhost:3000/api/auth/callback/google` for local testing).
3. Put the client id/secret in `AUTH_GOOGLE_ID` / `AUTH_GOOGLE_SECRET` and your Google email in `ADMIN_EMAILS`.
4. While the OAuth consent screen is in *Testing*, add your friends as test users there too.

### Google Health (watch sync)

Data path: Galaxy Watch → Samsung Health → Health Connect → **Google Health** app → **Google Health API**
(`https://health.googleapis.com/v4`). Each person connects their own Google account on **Perfil → Google
Health**. It uses the same OAuth client as sign-in, so it is only available when `AUTH_GOOGLE_ID` /
`AUTH_GOOGLE_SECRET` are set. The person must have signed in to the Google Health app on their phone first;
otherwise the card tells them to.

**Setup in Google Cloud** (same project and OAuth client as sign-in):

1. APIs & Services → Library → enable the **Google Health API**.
2. Credentials → your OAuth client → **Authorized redirect URIs**: add `<APP_URL>/api/health/callback`
   (e.g. `https://gym.example.com/api/health/callback`; `http://localhost:3000/api/health/callback` for local testing).
   The app builds it from `APP_URL`, else `AUTH_URL`, else the request host.
3. OAuth consent screen → **Data access**: add the three read-only scopes below.
4. While the app is unverified / in *Testing*: add every person as a **test user** (at most 100 users) and expect
   Google to expire refresh tokens after **7 days**: the card then shows **Reconectar** (nothing is lost).
   More than 100 users requires Google's app verification and security review.

| Scope (read-only) | Data |
| --- | --- |
| `https://www.googleapis.com/auth/googlehealth.activity_and_fitness.readonly` | exercise sessions, steps, active minutes |
| `https://www.googleapis.com/auth/googlehealth.health_metrics_and_measurements.readonly` | daily resting heart rate, weight |
| `https://www.googleapis.com/auth/googlehealth.sleep.readonly` | sleep |

The consent request uses `access_type=offline`, `prompt=consent`, `include_granted_scopes=true` and a signed
`state` bound to the session (plus an httpOnly nonce cookie). Tokens are stored encrypted in `oauth_tokens`
(provider `google_health`); **Desconectar** revokes them at Google and deletes them (imported data stays).

**Sync** (`src/server/health/sync.ts`): "Sincronizar ahora" (at most once a minute) and an automatic sync when the
app is opened (at most once an hour, fired from the client after load). The first sync reads the last 30 days;
afterwards each data type continues from its own cursor, so a failing type never blocks the others. It reads
`dataPoints:reconcile` (de-duplicated across sources) for exercise, sleep, resting HR and weight, and
`dataPoints:dailyRollUp` for steps and active minutes (moderate + vigorous), following `nextPageToken`,
retrying 429/503 with backoff and refreshing the token on expiry or 401.

- **Cardio sessions** (walking, treadmill, running, biking / stationary bike, elliptical, rowing, stair climber,
  jump rope) map to the seeded cardio exercises (outdoor runs and rides map to the library's only run and bike
  exercises) and become workouts with `source = google_health`: duration, distance, average speed and heart rate,
  through the same XP / achievement path as app logs. Unknown types are skipped and counted.
- **Strength sessions** become a note-only workout ("Fuerza (reloj)": duration and heart rate, no sets), so the day
  counts for the streak and missions without inventing sets or weights.
- **No double counting**: a watch session is linked instead of imported when the app already has a cardio log of
  the same exercise saved from 30 min before its start to 30 min after its end (strength: any app strength
  workout that day). Re-syncing never duplicates (unique `(user_id, source, external_id)`), and "deshacer" never
  removes watch imports.

### Inviting friends

Sign in as an admin → **Perfil → Invitaciones** → write their Google email → **Invitar**. They open the
app, press "Continuar con Google" and start with the onboarding questionnaire. The list shows who
joined; the bot chip turns their coach on/off; the bin removes the invitation (access ends, data stays).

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
   - `AUTH_SECRET` — a long random string (`openssl rand -hex 32`); keep the existing one
   - `AUTH_GOOGLE_ID`, `AUTH_GOOGLE_SECRET` — the Google OAuth client (see "Setting up Google sign-in")
   - `ADMIN_EMAILS` — your Google email (comma-separated for several admins)
   - `AUTH_URL` — the public URL, e.g. `https://gym.example.com` (behind Easypanel's proxy; or set `AUTH_TRUST_HOST=true`)
   - `APP_PASSWORD` — keep it: it is the fallback login (as the owner) if Google is not configured
   - `COACH_DAILY_LIMIT` — optional, default 40
   - `TOKEN_ENCRYPTION_KEY` — optional, encrypts stored OAuth tokens (defaults to `AUTH_SECRET`)
   - `APP_TIMEZONE` — optional, e.g. `Europe/Madrid`
   - `APP_URL` — optional public URL used for the Google Health redirect URI (falls back to `AUTH_URL`)
4. **Domain**: add your domain and point it to container **port 3000** (HTTPS is handled by Easypanel).
5. Deploy. On every start the container runs the migrations and the idempotent seed (which also
   ensures the owner user exists), then `node server.js`. Upgrading from the single-user version:
   deploy, then sign in with the Google account in `ADMIN_EMAILS` — it takes over the owner user and
   all existing data. Until Google is configured, `APP_PASSWORD` still signs you in as the owner.
