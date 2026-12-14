# TNT Deluxe Gym

The app of [TNT Deluxe Gym](https://tntdeluxe.com) ("Detona tu potencial"), live at https://app.tntdeluxe.com: a mobile-first, gamified gym companion with an AI coach (Coach TNT). The codebase is white-label (see "Branding"); internal identifiers (package, database, storage keys) keep the original `jamgym` name so no user data or state is lost.

Log workouts with forms **or** by chatting with the coach ("hice press de banca 3x10 con 15 kg, la última costó"). Both paths call the same service functions and write to the same Postgres database, so the coach always knows what you logged manually.

- **Progression engine** — double progression for strength (increase / add reps / deload / decrease) and one-variable-at-a-time cardio progression. The coach never invents numbers: it reads them from the engine.
- **Game layer** — XP per muscle-group skill, player level, achievements (PRs, milestones, level-ups, weekly streaks) and weekly missions. Logs must be plausible (`src/domain/logRules.ts`): at most 7 days back, up to 100 reps (600 s for holds) and 500 kg per set, no jump over 2.5× the previous best; the first log of an exercise is its baseline (not a record), record weights are floored to the exercise step, cardio under 3 minutes earns nothing, weekly achievements count training days, and a log reaching several skill levels earns one achievement for the highest.
- **Guided training offline** — the player keeps the session on the phone and saves each exercise with a session id and per-set keys (migration 0021), so retries never duplicate sets or XP. A session ended offline waits in an outbox and is saved when the connection is back; one left open on an earlier day can be saved under its real date from Hoy.
- **AI coach** — Claude with tools over the service layer: read the athlete summary, find/create exercises, log workouts, read history, get recommendations, update the profile/coach notes, create routines, undo the last log. Each message is routed between a fast, cheap model (Claude Haiku 5.5) and a stronger one (Claude Sonnet 5.5) to keep the cost per gym member low (see "Coach models and cost").

- **Watch sync (Google Health)** — turned off by the gym (`GOOGLE_HEALTH_ENABLED=true` turns it back on; the code and tables stay). When on: connect a Samsung Galaxy Watch (Samsung Health → Health Connect → Google Health app → Google Health API) from **Perfil**: cardio sessions become workouts (with a "Reloj" badge, XP and achievements), and steps, sleep, resting heart rate, active minutes and weight feed the **Cuerpo** screen, a daily "Recuperación" hint on Hoy, a weekly steps mission and the coach.

- **Friends** — usernames, mutual friend requests (search by exact username, or a 5+ character prefix, rate-limited and with an "Aparecer en la búsqueda" opt-out; or a personal link/QR at `/amigos/agregar/<token>`; people who turn off "Aparecer en la búsqueda" can only be requested through that link, never by username, and their profile is not found by typing the username), blocking, friend profiles (`/amigos/<username>`), copying a friend's routine (custom exercises are duplicated, weights never), in-app notifications (bell on Hoy and Perfil) and "Amigos que entrenan hoy". Privacy is decided in one place (`src/domain/privacy.ts` via `src/server/social/access.ts`): friends see routine, achievements and workouts by default; the body weight trend only with an explicit opt-in; body fat, injuries, sleep, heart rate, sex, birth year and coach chat are never shared. The coach only knows the number of friends.

- **Multi-user, invite-only** — sign in with Google (Auth.js v5). The owner (ADMIN_EMAILS) invites friends by email from **Perfil → Invitaciones**; each person has their own profile, workouts, routines, achievements, chat and custom exercises, while the exercise library is shared.

The UI and the coach speak Spanish; code and docs are in English.

## Branding (white-label)

Everything that identifies the gym lives in **`src/brand/index.ts`**: name, short name, tagline,
description, coach persona name, website, logo paths, icon colors, theme color, fonts and the color
palette. The root layout puts the colors on `<html>` as `--brand-*` CSS variables and
`src/app/globals.css` maps them to semantic Tailwind tokens, so components never use raw palette
classes:

| Token | Use |
| --- | --- |
| `brand`, `brand-strong`, `brand-deep` + `text-on-brand` | Fills: primary buttons, active tabs, progress bars, badges |
| `accent`, `accent-soft` | Brand-colored text and icons on dark surfaces |
| `canvas`, `surface`, `raised`, `line`, `line-strong` | Page, cards, controls, borders |
| `ink`, `ink-2`, `muted`, `faint`, `dim` | Text from primary to decorative (`dim`: placeholders/disabled only) |
| `success`, `warning`, `danger`, `info` | Status: done/completed, attention, errors, neutral info |

Fonts: Archivo (variable, semi-condensed and heavy for headings; regular for body text) and Space
Mono for numbers (`font-mono` or the `.num` utility). Both are self-hosted by `next/font` (`src/app/fonts.ts`).

Contrast and color decisions (checked by `src/brand/brand.test.ts`):

- The brand red `#cc0107` is a **fill**: white text on it is 5.9:1, but as text on the dark
  surfaces it is only ~3.1:1, so red text and icons use `accent` `#ff5a4f` (≥5.5:1) and chip text
  `accent-soft`.
- `success` is a calm green so "done/completed" never reads as an error or as a brand highlight.
- `danger` is a pink-magenta `#ff5c93`, a different hue from the brand red, and error messages
  also show an icon (`FormError`, error toasts), so errors never look like branded UI.
- `warning` is amber (e.g. missed days, "go lighter" recovery hints).

To rebrand for another gym:

1. Edit `src/brand/index.ts` (texts, colors, fonts) and put the logos in `public/brand/<gym>/`
   (wordmark for dark backgrounds, optional secondary marks, a single-color mark for the icon).
2. If the fonts change, update `src/app/fonts.ts`.
3. Run `node scripts/generate-icons.mjs` (Node 22.18+): it regenerates `src/app/icon.svg` and
   `public/icons/*` (192/512 "any", maskable 512 with the mark inside the safe zone, apple-touch 180).
4. Update the offline page texts/colors in `public/sw.js` (static file) and its version line.
5. `npm test` checks the color contrast and that no old product name is left in the UI.

The manifest keeps `id: "/"`, so installed apps update their name and icons in place.

## Architecture

```
src/
  domain/      Pure TypeScript rules (no framework/DB): progression, oneRepMax, xp,
               achievements, missions, dates. Fully unit-tested.
  db/          Drizzle schema, lazy client singleton, idempotent seed.
  server/      Repositories + application services — the ONLY way to read/write data.
               exercises/ workouts/ progression/ gamification/ athlete/ routines/ coach/ users/
               social/ (usernames, friendships, blocks, privacy, notifications, routine copy)
               tnt/ (TntGateway port + HTTP/dev-fake adapters, identity gate, linking, membership, QR)
               trainer/ (trainer role, scope + audit, member view, templates, proposals)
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
e2e/           Playwright smoke tests and their database fixture.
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
# COACH_DAILY_LIMIT=20        # coach messages per user and day (admins unlimited)
# COACH_DAILY_USD_CAP=0.5     # estimated coach spend per member and day in USD ("off" = no cap)
# COACH_MONTHLY_USD_CAP=5     # estimated coach spend per member and calendar month in USD ("off" = no cap)
# COACH_CAPS_INCLUDE_ADMINS=false  # true = the USD caps apply to admins too
# GOOGLE_HEALTH_ENABLED=false # Google Health watch sync is off; true turns it back on
# COACH_MODEL_MODE=auto       # auto (route per message) | fast | smart
# COACH_FAST_MODEL=claude-haiku-5-5
# COACH_SMART_MODEL=claude-sonnet-5-5
# APP_TIMEZONE=America/Lima  # optional, defaults to America/Lima; defines "today" (also for the coach limit)
# VAPID_PUBLIC_KEY=           # optional, Web Push (phone reminders): all three on, or push stays off
# VAPID_PRIVATE_KEY=          #   generate the pair with: npx web-push generate-vapid-keys
# VAPID_SUBJECT=              #   contact for the push services: mailto:<address> or https://<site>
# PUSH_SCHEDULER=off          # optional, keeps the reminder scheduler off on this instance
```

Without any auth variable **in development** (`npm run dev`) the app runs as the owner user with no
login, and `/login` offers a development-only "usuario de prueba" sign-in (any email) to try the app as
another person. Outside development a missing auth config fails closed: every page answers a 503
"Estamos en mantenimiento" page and every API route a JSON 503, never the app as the owner.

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

### Coach models and cost

Every member talks to the coach, so each message is routed to one of two models
(`src/domain/coachRouting.ts`, pure and unit-tested):

| Tier | Default model | Used for |
| --- | --- | --- |
| Rápido (`fast`) | `claude-haiku-5-5` ($0.10 / $0.50 per MTok) | logging sets, quick questions, what's today, how to do an exercise, motivation |
| Avanzado (`smart`) | `claude-sonnet-5-5` ($2 / $10 per MTok) | the first routine after onboarding; creating, redesigning or editing a routine or plan, periodization, swapping, adding or removing exercises; pain, injury, illness or medical topics (matched by stem: duele / doliendo / me torcí / me mareé / fiebre …); long (> 500 characters) or multi-question (3+ "?") messages; "no entendiste" / "está mal" corrections; the turn after a failed one; a pure confirmation ("sí, créala", "dale") right after a smart onboarding / design / health turn (never chained) |

Matching is accent- and case-insensitive; the module comment lists every rule and keyword.

**Escalation.** If a fast turn ends in a refusal, an empty reply, the tool-loop cap (12 calls), a reply cut off by
`max_tokens` / the context window (its tool call is lost, so the text is never shown as the answer) or an API
error other than a rate limit / bad credentials, the same message is retried **once** on the smart model
(the message is saved only once). The retry happens only when no data-changing tool ran in the failed
attempt (log a workout, create/edit a routine, update the profile, …), so nothing is ever logged twice;
otherwise the coach answers with what was already done.

**Request settings.** Both models run at effort `medium` (on Haiku, `low` makes skipping a required tool
call more likely with this long system prompt, and its extra thinking costs fractions of a cent).
Sonnet requests add Anthropic's server-side refusal fallback (`fallbacks: "default"`); Haiku has none, so
it is not sent. The system prompt is one static block shared by both models and cached together with the
tools (caches are per model) with an explicit breakpoint; top-level automatic caching covers the growing
tail (history + tool results), so each tool-loop iteration after the first reads it from cache. The chat
history is sent as plain text.

| Variable | Default | Meaning |
| --- | --- | --- |
| `COACH_MODEL_MODE` | — | ignored: the coach always runs on Claude Haiku (owner decision, 2026-12-13) |
| `COACH_FAST_MODEL` | — | ignored (always `claude-haiku-5-5`) |
| `COACH_SMART_MODEL` | — | ignored (the smart tier also runs on `claude-haiku-5-5`) |

**Cost tracking.** Every attempt writes a row to `coach_usage_events` (user, model, tier, routing reason,
escalated, outcome, input / output / cache-read / cache-write tokens summed over every API call of the tool
loop, iterations, estimated USD). Prices live in `src/domain/coachPricing.ts` with their source date
(2026-11-03); unknown model ids are priced at the most expensive known model. The daily message limit is
unchanged (it counts chat messages).

**Reading Perfil → Coste del coach** (admins): figures cover the last 30 days and are **estimates** from the
token counts the API returns — check Anthropic's invoice for real amounts.

- *Total estimado*, *Mensajes* and *Por mensaje*: spend, coach messages answered and the average per message.
- *Por miembro al mes*: the period's spend of non-admin members divided by the members who used the coach,
  scaled to 30 days (admins are left out when at least one member used it). Multiply by the gym's expected
  active members to size an offer, and leave margin: heavy users and routine design cost more.
- *Modelo que respondió*: share of messages answered by each tier (a retried message counts as smart) and
  how many were retried; below it, attempts and spend per model id.
- *Por persona*: messages and estimated spend per person, highest first.

## Authentication and users

| Mode | When | Login |
| --- | --- | --- |
| Google | `AUTH_GOOGLE_ID` + `AUTH_GOOGLE_SECRET` set | "Continuar con Google", invite-only. The password form is hidden. |
| Password fallback | no Google, `APP_PASSWORD` set | The password signs in as the **owner** user, so a deploy without Google can never lock you out. |
| None | neither, `NODE_ENV=development` only | No login; requests act as the owner. Dev-only test sign-in on `/login`. |
| Misconfigured | neither, any other `NODE_ENV` (e.g. production lost its env vars) | Nothing is served: 503 maintenance page (API: JSON 503) until auth is configured again. |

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
20, app time zone), at most `COACH_DAILY_USD_CAP` (default 0.5) and `COACH_MONTHLY_USD_CAP` (default 5)
of estimated spend from `coach_usage_events`, and one turn at a time, with a friendly message after
that. The check and the saved message happen in one transaction under a per-user lock, so parallel
requests cannot get past it. Admins are unlimited (unless `COACH_CAPS_INCLUDE_ADMINS=true`) and can
switch the coach off for a person in the invitations list.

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

**Turned off by the gym.** The Perfil row, the automatic sync and the Cuerpo call to connect a watch
are hidden, and `/api/health/connect`, `/api/health/callback` and `/api/health/sync` answer 404.
Set `GOOGLE_HEALTH_ENABLED=true` (with the Google OAuth client) to turn it back on.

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
| `npm run test:integration` | Only the integration tests (`tests/integration`, needs `TEST_DATABASE_URL`) |
| `npm run test:e2e` | Playwright smoke tests (`e2e/`, see "End-to-end smoke tests") |
| `npm run test:e2e:fixture` | Prepares a local e2e database: seed + an onboarded owner with a routine |
| `npm run db:generate` | Generate a SQL migration from `src/db/schema.ts` |
| `npm run db:migrate` | Apply migrations in `drizzle/` |
| `npm run db:seed` | Seed exercises and the profile (idempotent) |

Integration tests wipe their database, so they use a separate one:

```bash
TEST_DATABASE_URL=postgres://jamgym:jamgym@localhost:5433/jamgym_test npm test
```

### End-to-end smoke tests

`e2e/smoke.spec.ts` checks, on a phone-sized screen, that the login page renders, Hoy renders, the tab
bar moves between Hoy, Rutina, Ejercicios and Perfil, a routine day opens with its exercises, and Perfil
renders. They only read (nothing is logged or changed), so they are safe against the local dev server.

Against the dev server you already have running (open access, no login), using the installed Microsoft
Edge (no browser download):

```bash
E2E_BASE_URL=http://localhost:3000 npm run test:e2e
```

Without `E2E_BASE_URL`, Playwright starts the production standalone server (`node .next/standalone/server.js`)
on port 3100, so build and assemble it first, as the Dockerfile does. Use a separate, local database:
`npm run test:e2e:fixture` refuses any non-local host and leaves an owner who already finished onboarding alone.

```bash
npm run build
cp -r .next/static .next/standalone/.next/static && cp -r public .next/standalone/public
DATABASE_URL=postgres://… npm run db:migrate && DATABASE_URL=postgres://… npm run test:e2e:fixture
DATABASE_URL=postgres://… AUTH_SECRET=any-local-value APP_PASSWORD=any-local-value npm run test:e2e
```

**How the tests sign in.** A production server with no auth configured fails closed (503 on every page),
and the development open-access mode and test sign-in only exist with `NODE_ENV=development`. So the
tests use the existing **password fallback**: with `APP_PASSWORD` set, `e2e/auth.setup.ts` fills the
password form on `/login` once (signing in as the owner user) and every test reuses that session. When the
server shows no password form (open-access development), it skips the login. The password comes from
`E2E_APP_PASSWORD`, else `APP_PASSWORD`. One sign-in per run stays well under the password rate limit.

`E2E_BROWSER_CHANNEL` picks another installed browser (for example `chrome`); with `CI` set, Playwright's own
Chromium is used (`npx playwright install chromium`). Failures keep a screenshot and a trace in `test-results/`.

### CI

`.github/workflows/ci.yml` runs on every push and pull request, in three jobs:

| Job | What it runs |
| --- | --- |
| Lint, types and unit tests | `npm ci`, `npm run lint`, `npm run typecheck`, `npm test` (integration tests skip without a database) |
| Integration tests | `npm run test:integration` against a `postgres:17` service container |
| Production build and e2e | `npm run build` with **no environment at all** (like the Dockerfile), the standalone server assembled as in the Dockerfile, migrations + `e2e/fixture.ts` on a `postgres:17` container, then `npm run test:e2e` on Chromium |

The repository is public, so the workflow holds no secrets: the database user and password, `AUTH_SECRET`
and `APP_PASSWORD` in it are throwaway values that only exist inside that job's container and server.
Never add real keys to it; the build needs none (no `DATABASE_URL`, auth or Anthropic key). On failure
the Playwright report and traces are uploaded as the `playwright-report` artifact.

## TNT integration (membership, access QR, trainers)

The app talks to TNT (the gym's member system) through one port, `TntGateway`
(`src/server/tnt/port.ts`), so services never depend on HTTP details:

| Adapter | When | File |
| --- | --- | --- |
| `HttpTntGateway` | `TNT_API_URL` **and** `JAMGYM_INTEGRATION_SECRET` set | `src/server/tnt/httpGateway.ts` |
| `DisabledTntGateway` | either variable missing: every call is `disabled` and the UI says the connection is not active (the rest of the app keeps working) | `src/server/tnt/port.ts` |
| `DevFakeTntGateway` | **local development only**: `NODE_ENV=development` + `TNT_DEV_FAKE=true` + no `TNT_API_URL` (its constructor refuses production) | `src/server/tnt/devFakeGateway.ts` |

Contract: `${TNT_API_URL}/api/integrations/jamgym/v1/…` (TNT's documented base URL
`https://<tnt-api host>/api/integrations/jamgym/v1`) with header `x-tnt-jamgym-secret` —
`members/resolve-email`, `members/:id/summary`, `link/challenge`, `link/verify`, `staff/resolve-email`,
`trainer/member-lookup`, `members/:id/access-events/latest`, `members/:id/visits?from=YYYY-MM-DD`. The HTTP adapter uses a 4 s timeout, retries idempotent GETs once, opens a circuit
breaker after 5 consecutive failures (30 s), validates every response with zod (`src/server/tnt/schemas.ts`)
and maps failures to typed errors (`disabled`, `unavailable`, `not_found`, `rate_limited`, `invalid`, plus
`forbidden`, `no_contact`, `otp_invalid`, `unsupported`). Only a 404 with the contract body `{"error":"not_found"}` is
`not_found`; any other 404 (wrong base URL, routes not deployed, a proxy page) is `unavailable`, so it never
revokes trainers, clears caches or the offline QR. The one exception is the newer, optional
`access-events/latest` and `visits` routes: there a plain 404 means a TNT deployed before them, so it is `unsupported` (no
retry, never counted by the breaker) and the welcome / attendance simply do not appear or update. Logs carry the operation and error kind only. Everything under
`src/server/tnt/` is server-only; the secret never reaches the browser.

**Environment** (app service on Easypanel):

| Variable | Example | Notes |
| --- | --- | --- |
| `TNT_API_URL` | `http://tnt-api:3000` | Use the **internal** Easypanel hostname of the TNT API service (same project network: `<service-name>:<port>`, no public domain). Only the host: the app appends `/api/integrations/jamgym/v1` (a value already ending in `/api` is accepted; `/api` is never doubled). |
| `JAMGYM_INTEGRATION_SECRET` | long random string | Must match the value configured in the TNT API. Never exposed to the client. |

**What it enables**

- **Invite gate**: a Google email that TNT resolves to an active member or active staff counts as invited
  (besides `invites`, `ADMIN_EMAILS` and the owner). Answers are cached 10 min in `tnt_identity_checks`;
  when TNT is down an unknown email is denied (fail closed, "No pudimos comprobar tu membresía"), a positive
  answer from the last 7 days still counts, and invited / linked people and trainers never depend on TNT.
- **Account linking** (`/vincular`, `tnt_member_links`): (A) after sign-in, if the verified email matches a
  member, Hoy opens "¿Eres tú? {nombre} · {sede}" once per device; (C) member code + document → TNT emails a
  6-digit code → link. The document number is only forwarded to TNT: never stored or logged (tested). Unlink
  in Perfil (history kept in `revoked_at`; one active link per user and per member).
- **Membership** (`/membresia`, card on Hoy): plan, sede, TNT's status (translated, never re-decided), dates,
  days left, scheduled plan and freeze, with a stale-while-revalidate cache (`tnt_membership_cache`, 12 min).
  When TNT is down the cached data is shown with a warning.
- **Access QR** (`/acceso`): full-screen, white, QR generated on the device (`qrcode`, error correction M,
  4-module quiet zone), member code below, Screen Wake Lock. TNT is asked on every online open; the device
  keeps an offline copy in `localStorage` (`jamgym.access.v1`, shown by `public/sw.js` when offline, and on the
  `/membresia-no-vigente` screen when TNT could not be reached past the grace window) that is
  cleared on sign-out, unlink, or when TNT says the member is gone. The payload is never stored server-side
  or sent to the coach, friends, notifications or logs.
- **Door welcome** (`/acceso`): while the QR is on screen and the page is visible, the page polls
  `GET /api/access-events/latest` every 3 s for the first minute, then every 10 s (at most 3 min, about 32 polls; a
  `Retry-After` on 429/503 is honoured up to 30 s; only 401/403 end it). The endpoint takes no member id: it asks TNT
  for the session user's own link and answers `{ supported, event }` with `Cache-Control: no-store` (503 when
  TNT or the database cannot answer, so the page polls again). The server shares one TNT answer per member while
  it is in flight and for 3 s after (in memory, never logged), so extra tabs or a loop cost TNT at most one call
  per member per 3 s. **TNT has a single rate limit per secret (default 600/min) for every Jamgym call**, shared
  with the QR summary, the membership gate, sign-in codes and linking, so the welcome has a global cap of 240 TNT
  calls per minute for all members together (`ACCESS_EVENT_TNT_CALLS_PER_MINUTE`): past it the endpoint answers 503
  with `Retry-After: 10` without calling TNT, and the rest of the limit stays free for everything else. The
  first answer is the baseline; only a different, newer event id opens a full-screen "¡Hola, {nombre}!" (neutral
  wording; with today's session and "Empezar entrenamiento") or "Acceso denegado" with TNT's reason. A
  denial keeps the watch going (the member can fix it at reception and scan again); a granted event ends it.
  Closing either returns focus to the QR screen. Events are never stored or logged (a granted one only records
  that day's date in `gym_visits`, see attendance below). Unlinked, TNT off or an older
  TNT: `supported: false` and the QR screen works as before. With the fake TNT a new check-in arrives about 6 s
  into each visit; `/acceso?demo=denegado` makes it a denial.
- **Attendance** (Hoy, Perfil): `gym_visits` keeps only the calendar dates (America/Lima) of GRANTED entries,
  imported from `members/:id/visits` after the page responds (`after()`), at most once per 10 min per user
  (`users.visits_synced_at`), incrementally (a week before the last answered sync, `users.visits_synced_through`; 400 days until TNT first answers). A week
  meets the goal when its distinct visit dates reach the member's weekly goal (`attendance_goals`, history: a
  change applies from the current ISO week on; the first goal is the active routine's days clamped to 1..6, or 3).
  The attendance streak counts consecutive met weeks (the current week only once met); one missed week per
  calendar month (the week's Monday) is covered by the "comodín". Visit (10…500) and streak (4…52 weeks)
  milestones are achievements; each visit date adds 10 XP to the player level (computed, not stored). The coach
  sees counts only. Logic: `src/domain/attendance.ts`, `src/server/attendance/`; the fake TNT has demo visits.
- **Trainers** (`trainer_profiles`): granted when the email resolves to an active TNT staff user with role
  `trainer`, re-verified at sign-in and every 24 h (72 h grace while TNT is down), revoked when TNT says
  inactive. Admins can grant/revoke by hand in Perfil → Entrenadores (testing); an admin revoke is final
  (stored as source `admin`, the TNT sync never re-grants it — only an admin grant does). Workspace `/entrenador`
  (from Perfil, plus a "Socios" card on Hoy — no new tab): search by member code (TNT enforces the sede;
  the relationship is stored in `trainer_members` and re-checked before every view/change), full training
  profile of linked members (never the coach chat or notes), templates (`trainer_templates`, personal or
  shared with the sede, library exercises only, never weights) and routines sent as **proposed**
  (`routines.status`, `source = 'trainer'`) that the member accepts or rejects in Rutina; routines for
  members not linked yet wait in `pending_trainer_routines`. Every lookup/view/change is written to the
  append-only `trainer_audit_log` (triggers reject UPDATE/DELETE/TRUNCATE; the client IP comes from the
  proxy's `X-Real-IP`, else the rightmost `X-Forwarded-For` hop).
- **Coach entitlement**: `users.coach_access` (`enabled` | `disabled` | `plan`, read through
  `src/domain/coachEntitlement.ts`) replaces the `coach_disabled` checks (kept in sync for rollbacks);
  everyone stays enabled, so the coach can become a paid add-on later. Admins can switch it off per person in
  Perfil → Invitaciones, including people who got in through TNT without an invitation ("Sin invitación"). Trainer features never use the coach.

**Testing against the contract** (never the real TNT): `src/server/tnt/httpGateway.test.ts` runs the HTTP
adapter against recorded fixtures shaped exactly like the contract (`tests/fixtures/tnt/`) with a mocked
`fetch` (every error path, retries, timeout, breaker), and `tests/integration/tnt.test.ts` runs the real
adapter against an in-memory fake of the contract (linking, gate, cache, QR, trainers, templates, proposals,
audit, isolation).

**Trying it locally** (fake TNT, development only — never active in production):

```bash
TNT_DEV_FAKE=true npm run dev     # with TNT_API_URL unset and no auth configured
```

Then use `/login` → "Entrar como usuario de prueba" with the fake identities (all fictional):

| Email / code | Fake identity |
| --- | --- |
| `socia@example.com` (code `TNT1001`, DNI `12345678`) | active member, Sede Demo Centro → "¿Eres tú?" |
| `socio2@example.com` (code `TNT1002`, DNI `87654321`) | frozen member, Sede Demo Norte |
| code `TNT1003` (DNI `11112222`) | member without email ("acércate a recepción") |
| `entrenador@example.com` | trainer of Sede Demo Centro (can open `TNT1001`, not `TNT1002`) |
| emailed code | always `123456` |

## Phone notifications (Web Push)

Reminders and notifications on the phone, even with the app closed (`src/server/push/`,
`src/domain/push.ts`, `src/domain/pushSchedule.ts`, handlers in `public/sw.js`). Off unless
`VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` and `VAPID_SUBJECT` are all set; with them missing nothing
fails and the opt-in UI stays hidden. The public key reaches the browser as a server prop, so it can
change without a rebuild.

- **Opt-in**: a dismissible "Activar recordatorios" card on Hoy asks for permission only on tap; on
  iPhone outside the installed app it shows how to install it first (Safari only delivers pushes to
  home-screen apps). Perfil → "Notificaciones en el celular" turns this device on/off, one switch per
  kind and the morning reminder time.
- **Kinds**: training reminder (morning time, scheduled days), streak at risk (19:00, streak 3+),
  weekly visit goal (Thursday 18:00, TNT members), a weekly motivational phrase, social events
  (friend requests, invitations to train, trainer routines, challenges) and admin campaigns
  ("promotions"). There is no monthly ranking push (owner decision; the `monthly_results`
  preference column stays unused).
- **Membership**: members the access gate blocks get no pushes of any kind and are left out of
  campaign counts (`src/server/push/access.ts`, from stored data: with TNT on, an active link whose
  cached membership is not current, or only a revoked link; admins, trainers, TNT staff and
  invites always get them). They can still turn this device off.
- **Limits**: never between 21:00 and 07:00 (app time zone), at most 2 automatic reminders per person
  and day, each reminder once (`push_log` dedupe keys). Devices the push service reports gone (404/410)
  are deleted. Payloads hold names, counts and app paths only: never the QR, member code, DNI or photo.
- **Scheduler**: started by `src/instrumentation.ts` inside the app container, a tick every 5 minutes
  guarded by a Postgres advisory lock (an overlapping tick or a second instance skips). Set
  `PUSH_SCHEDULER=off` to keep it off on one instance. Times follow the app time zone
  (`APP_TIMEZONE`, default `America/Lima`), never the container's UTC clock.
- **Admin notifications** (Perfil → Administración → "Notificaciones a socios", `/admin/notificaciones`,
  `src/server/push/adminCampaigns.ts`, rules in `src/domain/campaigns.ts`): admins write a title (50)
  and message (140), pick an in-app destination and the audience (everyone or one sede/district,
  optionally without trainers; live count), preview it and send it now or schedule it (07:00–20:30
  Lima, up to 30 days ahead; the scheduler tick sends it, more than 2 h late it expires instead).
  Everyone reached gets an in-app notification in the bell and, with a subscribed phone, a push;
  whoever turned "Promociones y eventos" off gets neither. At most 3 per day (canceled ones don't
  count), never at night, history with counts in `push_campaigns` (stored after every batch, so a
  delivery interrupted and resumed still shows the full counts). Without the VAPID keys it still
  reaches the bell, but only "Enviar ahora" is offered.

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
   - `COACH_DAILY_LIMIT` — optional, default 20
   - `COACH_DAILY_USD_CAP`, `COACH_MONTHLY_USD_CAP`, `COACH_CAPS_INCLUDE_ADMINS` — optional coach spend caps (see "Coach cost control")
   - `COACH_MODEL_MODE`, `COACH_FAST_MODEL`, `COACH_SMART_MODEL` — optional (see "Coach models and cost")
   - `TOKEN_ENCRYPTION_KEY` — optional, encrypts stored OAuth tokens (defaults to `AUTH_SECRET`)
   - `APP_TIMEZONE` — optional, defaults to `America/Lima`
   - `APP_URL` — optional canonical public URL (falls back to `AUTH_URL`): used for the Google Health redirect URI and the canonical-domain redirect
   - `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` — optional, turn on Web Push (phone reminders and notifications, see "Phone notifications (Web Push)"); keep the same key pair across deploys or every device must subscribe again
   - `TNT_API_URL`, `JAMGYM_INTEGRATION_SECRET` — optional, enable the TNT integration (see "TNT integration"); `TNT_API_URL` is the internal Easypanel hostname of the TNT API (host only; the app adds `/api/integrations/jamgym/v1`)
   - `MEDIA_DIR=/app/data/media` — turns on exercise demo uploads (see "Exercise demos: the media disk" below); without it uploads stay off in production
4. **Domain**: add your domain and point it to container **port 3000** (HTTPS is handled by Easypanel).
   Requests for any other public host (e.g. the old `*.easypanel.host` URL) get a 308 redirect to the
   same path and query on `APP_URL`/`AUTH_URL` (`src/lib/canonicalHost.ts`); localhost, IPs and dotless
   internal hostnames are never redirected. Keep the old domain attached to the service so it can redirect.
   Sessions are per host, so users sign in once more on the new domain, and a PWA installed from the old
   domain should be reinstalled from the new one.
   Security headers come from `next.config.ts` (`securityHeaders()`): `frame-ancestors 'none'` plus
   `X-Frame-Options: DENY`, `nosniff`, `strict-origin-when-cross-origin`, a `Permissions-Policy` (camera
   only for the avatar photo) and, in production, `Strict-Transport-Security: max-age=31536000` (no
   `includeSubDomains`/preload). If Easypanel/Traefik already sends HSTS, both say the same. There is no
   script CSP (Next's inline scripts would need nonces). `robots.txt` disallows all crawling, and
   `/robots.txt` and `/.well-known/*` skip the login middleware (app-link / TWA verification).
5. Deploy. On every start the container runs the migrations and the idempotent seed (which also
   ensures the owner user exists), then `node server.js`. Upgrading from the single-user version:
   deploy, then sign in with the Google account in `ADMIN_EMAILS` — it takes over the owner user and
   all existing data. Until Google is configured, `APP_PASSWORD` still signs you in as the owner.

### Exercise demos: the media disk

Admins edit the shared exercise library in Perfil → Administración → **Ejercicios y categorías**
(`/admin/ejercicios`): add, edit and delete (archive) exercises and their categories, and replace an
exercise's generic illustration with a GIF, a photo or a video (e.g. recorded by TNT trainers).
Uploaded files are stored on a persistent disk, not in Postgres:

1. Easypanel → project **jamgym** → service **app** → **Mounts** → add a **Volume** (a named volume,
   e.g. `jamgym-media`) mounted at **`/app/data`**.
2. Environment: add `MEDIA_DIR=/app/data/media` and redeploy.

The image creates `/app/data/media` owned by the app's non-root user, so a fresh volume inherits that
owner. In production uploads are enabled **only** when `MEDIA_DIR` is set (the container's own disk is
wiped on every deploy); the admin form says so when it is missing. Locally it defaults to
`./data/media` (git-ignored). Limits: photos and GIFs up to 15 MB (photos are re-encoded to WebP, at
most 1600 px, without metadata; GIFs are kept as uploaded, at most 2048 px a side and 300 MP across all
frames), videos (MP4, WebM, MOV) up to 100 MB, kept as uploaded. MP4 and MOV files are scrubbed first:
their metadata boxes (`udta`, `meta`, XMP — the recording GPS location, phone model, tags) become empty
`free` boxes of the same size, so the video itself is untouched. WebM files (editors, screen
recorders; phone cameras record MP4 / MOV) are not scrubbed. Files are served publicly by
`/api/media/<id>` (with byte ranges, so iOS plays videos) and cached for a year (ids never change).
A demo an admin replaces is deleted right away when no exercise uses it; uploads nobody saved and
temp files of interrupted uploads are removed a day later, whenever an admin saves an exercise.
Back the volume up together with the database: if a file is lost, its demo is hidden (lists show the
icon) until an admin uploads it again or removes it ("Quitar").
