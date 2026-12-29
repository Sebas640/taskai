# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project

TaskAI — the user writes a task in free-form Spanish, Gemini structures it (title, category,
priority, inferred date, productivity advice) and the result is persisted in PostgreSQL scoped to
the logged-in user.

Two independent apps, no monorepo tooling: `backend/` (FastAPI) and `frontend/` (Angular 21).
They are wired only over HTTP. There is no root `package.json` and no shared build.

## Commands

Backend — **must run from `backend/`** (modules import each other flat: `import database`):

```bash
cd backend && ../.venv/Scripts/python -m uvicorn main:app --reload
```

Frontend (from `frontend/`):

```bash
npm start
```
```bash
npm run build
```

Tests use the `@angular/build:unit-test` builder with **Vitest** in jsdom (not Karma). All spec
files compile together, so one broken spec blocks every test.

```bash
npx ng test --watch=false
```
```bash
npx ng test --include src/app/services/task.spec.ts
```
```bash
npx ng test --filter "^TaskList"
```

Backend tests (stdlib `unittest`, no pytest installed), from `backend/`:

```bash
../.venv/Scripts/python -m unittest test_date_resolver -v
```

CI is `.github/workflows/ci.yml`. It runs on every push and PR:
- a backend job with Python 3.12 that runs the backend and automation tests against dummy env
  vars, so no secrets are involved;
- a frontend job with Node 22 that runs `ng test` and `npm run build`.

`render.yaml` sets `autoDeployTrigger: checksPass`, so Render deploys only commits whose GitHub
checks all pass. It never deploys a commit with zero checks, so do not add path filters to `ci.yml`.
Cloudflare Pages has no such gate: it builds every push.

Requires `backend/.env` with `GEMINI_API_KEY`, `DATABASE_URL` (Neon) and `SECRET_KEY`; the
template is `backend/.env.example`. Tables are auto-created on startup.

The Gemini key is on the free plan, where `429 RESOURCE_EXHAUSTED` (quota spent) and
`503 UNAVAILABLE` (Google overloaded) are frequent. `generate_with_fallback()` in `main.py` walks
`GEMINI_MODELS` in order on 429/5xx. Each model has its own free quota, so falling back to another
model helps with both. The client is capped at 2 attempts per model; the SDK default is 5 attempts
with backoff up to 60 s, which made failover take close to a minute. If every model fails, the
endpoint returns 503 or 429 with a Spanish message that `task-form.ts` shows in the toast. Other API
errors such as 400 are never retried on another model. Tests mock the API and spend no quota:
`python -m unittest test_gemini_fallback -v`.

## Architecture

### The Gemini pipeline (`POST /api/process-task`)

This is the core of the product and the least obvious part of the codebase — see
`process_and_save` in `backend/main.py`:

1. **Dates are resolved in Python, not by Gemini.** `date_resolver.resolve_date()` runs *before* the
   API call and handles the common Spanish expressions deterministically (próximo/este + weekday,
   mañana vs. "por la mañana", en N días/semanas/meses, "5 de octubre", "el primer lunes de…").
   The resolved date is injected into the prompt so the title and advice match it, and it overrides
   whatever Gemini returns. Gemini only picks the date when no rule matches, and even then it gets a
   60-day lookup calendar instead of doing arithmetic. The model used to turn "el próximo lunes"
   into this week's already-past Monday. A weekday qualified by a month or "pasado" is deliberately
   left to Gemini: a wrong rule is worse than no rule.
2. The call passes `response_schema=GeminiTaskStructure` + `response_mime_type="application/json"`,
   so Gemini returns schema-conformant JSON rather than prose. Editing the Pydantic field
   `description` strings is how you steer the model — they are the prompt.
3. `GeminiTaskStructure.detected_date` maps to the DB column `Task.due_date`; the names differ.
4. Every task endpoint returns **`serializar(task)`** in `main.py`, the single place that turns a
   `Task` into the API dict (`CompleteTaskResponse` has no `from_attributes`). Adding a column means
   updating `serializar` and `CompleteTaskResponse`.
5. **Manual edits** go through `PUT /api/tasks/{id}`. The task card's ✏️ button turns it into an
   inline form in `task-list`, and the form sends only the fields that changed. `TaskUpdate`
   validates the input:
   - title and category are trimmed and must not be empty;
   - priority must be Alta, Media or Baja;
   - `due_date` must be strict `YYYY-MM-DD`, and null or `""` clears it.

   The endpoint never calls Gemini, so `ai_analysis` is kept. Tests: `test_task_update`.
6. **Search, filters and sort run client-side.** `GET /api/tasks` already returns all the user's
   tasks, so nothing is filtered in the backend.
   - The pure logic is `aplicarFiltros()` in `models/task-filters.ts`, tested in
     `task-filters.spec.ts`.
   - Search is case- and accent-insensitive. Every word must appear in the title or category.
   - Sort by date places tasks without a date last; it compares strings, since `due_date` is a
     `YYYY-MM-DD` string.
   - The UI is `components/task-filters`, bound with `[(filters)]` through a `model()` signal.
     `task-list` renders the `tareasVisibles` getter.
7. **Due dates are shown in readable Spanish** ("Hoy", "Mañana", "Sábado 5 de diciembre") by
   `describirFecha()` in `models/fecha-legible.ts`, via the pure `fechaLegible` pipe.
   - A past date on a pending task is marked "(vencida)" in red.
   - Never parse `due_date` with `new Date("YYYY-MM-DD")`. That means UTC midnight, which is the
     previous day in Bogotá (UTC-5). Build the date from its year, month and day parts.
8. **Recurring tasks** (`backend/recurrencia.py`). `Task.recurrence` holds `'diaria'`,
   `'semanal'`, `'mensual'` or NULL.
   - Detection is rule-based, like dates. `process_and_save` calls `recurrencia.detectar(text)`
     ("todos los lunes", "cada día", "el 5 de cada mes"), and `primera_fecha` overrides the resolved
     date. That first date includes today, so "todos los lunes" said on a Monday starts today. With
     no day given, it uses the resolved date or today. The prompt tells Gemini to leave the
     repetition out of the title.
   - Toggling a recurring task to completed creates the next occurrence via
     `recurrencia.siguiente()`. The next date is never in the past, and monthly keeps the original
     day (31 Jan → 28 Feb → 31 Mar). The completed task's `recurrence` is cleared so the series lives
     on in the new task, which makes un-checking and re-checking safe from duplicates.
   - The toggle response is `ToggleTaskResponse`, whose `siguiente` field carries the new task;
     `task-list` prepends it.
   - `PUT` accepts `recurrence` (null or `""` clears it). It returns 422 if a repeating task would
     have no date.
   - The card label ("Cada lunes", "Cada mes, el día 5") comes from `models/recurrencia.ts`.
   - Each occurrence is a normal task, so reminders work unchanged.
9. **"🔄 Otro consejo"** calls `POST /api/tasks/{id}/consejo` (`regenerar_consejo`). That makes a
   separate Gemini call with the small `ConsejoIA` schema.
   - The prompt carries title, category, priority, date and recurrence, plus the **previous advice**
     with an instruction to propose a different approach.
   - On any failure the old advice stays: Gemini errors go through the shared
     `error_de_gemini(e)` (429/503/502), and an empty or broken answer gives 502.
   - Quota: 20 per user per Bogotá day via `estado.consumir_cuota(db, "consejos:<id>", …)`. The demo
     instead spends its shared 15/day AI budget.
   - The endpoint is a sync `def`, so FastAPI runs it in the threadpool. Gemini can take close to a
     minute, so the request carries `SIN_AVISO_LENTO`: the button already shows "Pensando…" and the
     "servidor activándose" toast would mislead.
   - `estado.py` is the shared `app_state` key/value helper, also used by `demo.py`.

### Database (Neon) and email reminders (GitHub Actions)

The database lives in **Neon** (cloud PostgreSQL 18, US East). `DATABASE_URL` in `backend/.env`
points there, and the old local database is kept as `LOCAL_DATABASE_URL`. Neon runs in **UTC** and
suspends after ~5 min idle, which is why the engine uses `pool_pre_ping=True`.

`.github/workflows/recordatorios.yml` runs `automation/enviar_recordatorios.py` every hour from 8:00
to 21:00 Bogotá. The cron is written in UTC (13–23 plus 0–2) at **minute 17**, not :00. At the top
of the hour, GitHub's peak load made it drop ~70 % of the scheduled runs (about 4 of 14 per day,
measured Oct 2026), and the ones that did run had a median delay of 30 min. Even at :17 it went
hours without running, so the **primary trigger is now cron-job.org**. It calls the
`workflow_dispatch` API every hour with `inputs.programado=true`, authenticated with a fine-grained
PAT that has only Actions read/write on this repo; the user owns the PAT and the cron-job.org
account. The GitHub cron is kept as a backup. `programado=true` makes a dispatch respect the
8:00–21:59 window; a plain manual dispatch passes `--forzar` so it can be tested at any hour. There
are no duplicates: reminders are stamped per send and `concurrency` serializes runs. The script also
drops runs outside 8:00–21:59, because GitHub can delay scheduled runs. It reads Neon **directly** (not via the API) and
emails tasks due tomorrow or today through Gmail SMTP. After **each** send it stamps
`tasks.reminder_day_before_sent_at` / `reminder_same_day_sent_at`, so each reminder goes out once;
`update_task_manual` resets both stamps when `due_date` changes. The script runs
`SET TIME ZONE 'America/Bogota'` before the query; without it, after 19:00 Bogotá `CURRENT_DATE` is
already tomorrow. HTML escaping happens in Python (`html.escape`), not in the SQL. Recipient emails
are masked in logs because Actions logs are visible to repo collaborators. The workflow needs the
secrets `DATABASE_URL`, `GMAIL_USER` and `GMAIL_APP_PASSWORD`. `--dry-run --forzar` simulates locally
and writes HTML previews to a temp dir. Tests: `python -m unittest discover -s automation`.
This replaced an earlier local n8n flow. Details are in `automation/LEEME.md`.

### Deployment (Render + Cloudflare Pages)

The backend runs on **Render** (free plan, region `virginia`, the same AWS region as Neon) and is
defined in `render.yaml`. Secrets are set in Render's dashboard (`sync: false`), and `SECRET_KEY`
is generated by Render. Render's servers run in **UTC**, so never use `datetime.now()` for business
dates; use `date_resolver.hoy_en_bogota()`. CORS origins come from `ALLOWED_ORIGINS`
(comma-separated). An empty value falls back to `http://localhost:4200`.

The frontend runs on **Cloudflare Pages** at `https://taskai-app.pages.dev`. It is a static build of
`frontend/` (build `npm ci && npm run build`, output `dist/frontend/browser`, `NODE_VERSION=22`).
With no `404.html`, Pages serves `index.html` for SPA routes. Both hosts redeploy on every push to
`main`. A Pages subdomain can't be renamed. The old project, `taskai-62j.pages.dev`, is kept only
to redirect old links: an inline script in `index.html` sends that hostname to the new one, keeping
path and query. Render's `ALLOWED_ORIGINS` is
`https://taskai-app.pages.dev,https://taskai-62j.pages.dev,http://localhost:4200`. The reminder
emails link to the site through `APP_URL` in `recordatorios.yml`, and reset emails through
`APP_BASE_URL` in `recuperar-contrasena.yml`. The API URL comes from `src/environments/environment.ts` (production) and
`environment.development.ts` (`npm start`, swapped via `fileReplacements`). Render's free plan
sleeps after 15 min idle and takes about 1 min to wake. To soften that, `AppComponent` fires a
background warm-up `GET /` on load, and `slow-server.interceptor.ts` shows a sticky blue toast if a
request takes more than 5 s; `/process-task` is excluded, since it has its own spinner. A
cron-job.org job also pings `GET /` with `*/5 7-22 * * *` (America/Bogota), keeping the service
awake by day within the 750 free hours a month. The job sends `User-Agent: TaskAI-despertador` and
`Accept: application/json`.

Do not lengthen the interval past 5 min. Render's edge occasionally returns 403 to cron-job.org,
and the cascade goes like this:
1. At 10 min, a single failure meant 20 min without traffic.
2. Render then put the service to sleep.
3. A sleeping free service shows browser-like clients a large HTML "waking up" page. cron-job.org
   aborts it as "response too big" and the page does not wake the service.
4. Every later ping failed, and cron-job.org auto-disabled the job.

As a backstop, the last step of `recordatorios.yml` curls `/` hourly with a 90 s timeout, which
waits out a cold start.

### Auth

Login uses `OAuth2PasswordRequestForm`, so `POST /api/auth/login` is
`application/x-www-form-urlencoded` and the **email travels in the `username` field**.
`frontend/src/app/services/auth.ts` builds `URLSearchParams` specifically for this — it is not a
JSON endpoint like the rest of the API.

The JWT lives in `localStorage` and expires after 24 h.
- `auth.interceptor.ts` attaches it only to requests whose origin is the API's (`environment.apiUrl`).
- `auth.guard.ts` gates `/tasks`. It reads the token's `exp` claim without verifying the signature,
  using `tokenExpiresAt()` in `services/auth.ts`. An expired token sends the user to `/login`.
- When a request that carried a token gets a **401**, the interceptor calls
  `AuthService.expireSession()`. That clears the token, shows one blue toast and navigates to
  `/login`. The interceptor then returns `EMPTY` instead of rethrowing, so components never paint
  their own error over the session notice.
- On `/auth/login` a 401 means a wrong password, so the interceptor leaves it to the form.
- **Sessions are bound to the current password** without any DB state.
  - `auth.token_de_sesion(user)` adds a `pwd` claim: `huella_contrasena`, the first 16 hex chars of
    an HMAC-SHA256 of the user's bcrypt hash keyed with `SECRET_KEY`.
  - `get_current_user` rejects tokens whose `pwd` does not match the current hash, including old
    tokens with no claim. Any password change re-salts the hash, so every earlier token on every
    device gets a 401.
  - Always mint tokens through `token_de_sesion`; a bare `create_access_token` token is rejected.

**Password reset** runs through GitHub Actions, because **Render's free plan blocks outbound SMTP**
(ports 25, 465 and 587) while GitHub runners allow it.
1. `POST /api/auth/forgot-password` always returns the same 202 message.
   - If the email exists and the rate limit allows it (one request per 2 min, five per day), it
     inserts a `password_resets` row with no token.
   - It then calls `recuperacion.lanzar_envio()` as a FastAPI `BackgroundTask`, so neither the
     message nor the timing reveals whether an account exists.
2. `lanzar_envio` POSTs `workflow_dispatch` for `recuperar-contrasena.yml` with the row id. It uses
   `GITHUB_DISPATCH_TOKEN`, a fine-grained PAT owned by the user with Actions read/write on this repo
   only, plus `GITHUB_REPO`. Both are Render env vars. It never raises; failures only reach the log.
3. `automation/enviar_recuperacion.py` locks the row with `FOR UPDATE`. It generates the token,
   stores only its SHA-256 plus `expires_at` (30 min) and emails `APP_BASE_URL/restablecer?token=…`
   via Gmail. It commits only after a successful send, and never prints the token: Actions logs on
   a public repo are public.
4. `POST /api/auth/reset-password` matches the hash. The link is single-use, and using it marks
   every pending request of that user as used. Changing the password also revokes every open
   session (see below).
   - `/restablecer` strips the token from the URL with `Location.replaceState`.

All `password_resets` timestamps are naive UTC, matching `datetime.utcnow()`. The SQL uses
`NOW() AT TIME ZONE 'UTC'`. The table is new, so `create_all` creates it with no manual migration.
Tests: `test_password_reset`, which runs against in-memory SQLite, and
`automation/test_enviar_recuperacion.py`.

**Demo account** (`backend/demo.py`): "👀 Probar sin registrarse" on the landing, plus a link on the
login page, calls `POST /api/auth/demo` with no credentials.
- The response is a 2 h JWT for `demo@taskai.invalid`, carrying a `"demo": true` claim.
  `AuthService.isDemo()` reads that claim, and `task-list` uses it to show a banner and swap
  "Cerrar Sesión" for "Salir de la demo".
- On each demo login, `reiniciar_si_toca` replaces the account's tasks with `TAREAS_EJEMPLO` if the
  last reset was more than 30 min ago, or if the account is empty.
  - Sample due dates are relative to Bogotá's today: overdue, today, tomorrow and so on.
  - The tasks are inserted in reverse, so the "most recent" sort shows them in list order.
  - The reset timestamp lives in the `app_state` key/value table, a new table that `create_all`
    creates.
- `process-task` caps the demo at 15 Gemini calls per Bogotá day and returns a Spanish 429 after
  that.
- Safeguards:
  - The `.invalid` domain (RFC 2606) is rejected by `EmailStr`, so nobody can register or request a
    reset with it. `forgot_password` also skips the demo explicitly.
  - The password is random and unknown.
  - `buscar_recordatorios.sql` excludes `%.invalid` users, so reminders never email the demo.

**Password rules** are 8 characters to 72 **bytes** for registration and reset alike.
- Backend: the `schemas.Contrasena` type, an `Annotated` `AfterValidator`.
- Frontend: `validarContrasena()` in `models/auth.ts`.
- The 72-byte cap is bcrypt 5's hard limit: `hashpw` raises on longer input, which used to be a 500.
  An accented letter counts as 2 bytes.
- Existing accounts with shorter passwords can still log in; the rule applies only when a password
  is set.

Every task query filters on `owner_id == current_user.id` — preserve that in new endpoints.

### Installable app (PWA)

`@angular/service-worker` is pinned to the **exact** `@angular/core` version: 21.2.18 today. Its
latest release peer-requires an identical core, and `ng add @angular/pwa` without a version pulled
v12. Bump both together.
- The service worker is registered in `app.config.ts` only when `!isDevMode()`, so `npm start` never
  caches.
- `ngsw-config.json` prefetches the app shell (`index.html`, js, css, manifest) and lazy-caches
  images and mp3. The API is cross-origin and never cached, so offline you get the UI shell but no
  task data.
- `public/manifest.webmanifest`: `start_url` is `/tasks`; the guard sends logged-out users to
  login. Theme `#0b0f19`.
- Icons come from `public/icons/icon.svg` via `node scripts/generar-iconos.mjs public/icons/icon.svg
  public/icons`, which uses headless Edge. The script makes `icon-*` ("any") plus full-bleed
  `maskable-*` at 80 % scale for Android's safe zone, and `apple-touch-icon.png` for iOS.
- `public/_headers` (Cloudflare Pages) sends `no-cache` on `ngsw-worker.js`, `ngsw.json`,
  `index.html` and the manifest, so new deploys reach installed apps.
- `services/app-instalable.ts` handles two things.
  - Install: `components/shared/instalar` is shown on the landing and the panel header. On Android
    it is a "📲 Descargar app" link to the APK (`URL_APK`, see below). On desktop Chrome/Edge it
    captures `beforeinstallprompt` for the "📲 Instalar app" button. iOS has no such event, so iPhone/iPad Safari gets a text hint ("Compartir → Añadir a pantalla de inicio").
  - Updates: on `VERSION_READY` it does a full `location.assign` on the next router navigation, and
    reloads on `unrecoverable`. `SwUpdate` is injected optionally, so tests need no provider.
- **Trap:** a prod build served on `localhost:4200` registers a service worker that keeps serving
  that build on the same origin afterwards, including during `npm start`. Unregister it after
  testing (DevTools → Application, or `navigator.serviceWorker.getRegistrations()`).

### Android app (Capacitor)

`frontend/android/` is a Capacitor 9 project that bundles the built web app and runs it in its own
WebView. The first APK (1.0.0, PWABuilder) was a Trusted Web Activity that opened Chrome; 2.0.0
replaced it under the same package and key. Config is in `capacitor.config.ts`.
- **Web deploys do not reach the app.** Shipping a change means a new APK. `buscarActualizacion()` in
  `app-instalable.ts` compares the latest GitHub release tag with the installed `versionName` and
  shows "📲 Actualizar app".
- `esAppNativa()` in `services/app-nativa.ts` is the switch for app-only behavior: no service
  worker, the landing redirects to `/tasks`, and the back button leaves the app from `/tasks` and
  `/login`.
- The app calls the API from origin `https://localhost`, which `main.py` always allows.
- **Reminders** (`services/recordatorios.ts`): local notifications at 8:00 device time, the day before
  and the same day, for pending tasks. `planificarRecordatorios()` is the pure logic.
  - The `tasks` setter in `task-list` reschedules everything, so always assign a new list and never
    mutate it. The list also refreshes when the app returns to the foreground.
  - Changes made on the web reach the phone only when the app is opened.
  - Keep `isExactNotification: false`. The plugin's default opens Android's "Alarms & reminders"
    settings screen.
  - The demo schedules nothing, and logout cancels everything.
- Icons and splash are vector drawables (minSdk 26 needs no PNGs), drawn from `public/icons/icon.svg`.
- Package `io.github.sebas640.taskai` and the signing key are permanent: an APK signed with another
  key will not install over the old one.
- **Release steps:**
  1. Raise `versionCode` and `versionName` in `android/app/build.gradle`.
  2. Run the `android.yml` workflow by hand (`gh workflow run android.yml`). It builds the unsigned
     APK as the `TaskAI-unsigned` artifact and tests the app in an emulator against a local backend
     (`scripts/probar-android.mjs`: login, permission, a real notification, logout), with screenshots
     in the `capturas` artifact.
  3. The user signs on their PC with `Documents/TaskAI-android/firmar.ps1`, typing the password. The
     keystore never enters the repo or GitHub.
  4. Create a release tagged `app-vX.Y.Z` with `TaskAI.apk` attached. `URL_APK` uses
     `releases/latest/download/`, so **every release must include `TaskAI.apk`**, or the button 404s.
- `public/.well-known/assetlinks.json` is only needed by phones that still have the 1.0.0 APK.

### Zoneless change detection

`app.config.ts` uses `provideZonelessChangeDetection()`. **RxJS/HTTP subscribe callbacks do not
trigger change detection.** When mutating plain component fields inside a subscribe, call
`this.cdr.markForCheck()` or the UI silently will not update. Prefer the signal approach used by
`services/notification.ts`, which needs no `ChangeDetectorRef` at all.

### Styling system

Dark theme throughout. Tokens live in `src/styles/_variables.scss`, reusable blocks in
`src/styles/_mixins.scss`; import with `@use '../../../styles/variables' as v;`.

`src/styles.scss` owns the page background — components must not repaint it (`app.scss` used to,
which is why `!important` existed there; both are fixed). `landing.scss` predates the token system
and still hardcodes hex values.

Toasts are global: `NotificationService` holds a signal, a single `<app-toast>` sits in `app.html`.
Components call `notify.success(...)` / `notify.error(...)` — never render their own toast.

Responsive: verified with no horizontal overflow from 320 px up. Breakpoints are 640 px (compact
mobile) and 480 px (navbar and CTAs stack); the landing's mobile rules live in the `RESPONSIVE`
block at the end of `landing.scss`, and headline sizes use `clamp()` so desktop is unchanged.
`.landing-container` has `overflow-x: hidden` for the background glows, which **hides** overflow
instead of producing a scrollbar — check element bounds, not just `scrollWidth`. Grids use
`minmax(min(300px, 100%), 1fr)` so a card never demands more width than a 320 px phone has.

### Landing flip cards

The 6 feature cards flip on CSS `:hover`; their back-face images live in
`public/images/features/` (downloaded from Unsplash — photo IDs are in the HTML comments). Do not
add `loading="lazy"` to them: the back face is rotated and hidden, so the browser never loads the
image until mid-flip.

`services/flip-sound.ts` plays a real page-turn recording, `public/sounds/page-turn.mp3` ("Turn a
Page" by CreatorsHome, Pixabay Content License), through Web Audio. It is fetched eagerly but decoded
only on unlock, and decoded once, because `decodeAudioData` consumes the ArrayBuffer. Playback
constants are at the top. Browsers block audio until a click/key/tap — hover never counts — so the
service unlocks on the first gesture anywhere, and the `🔇 Activar sonido` button asks for one.
That button carries `data-sound-toggle` so the global unlock listener skips it; without that, the
same click would unlock *and then* toggle, muting the user who just asked for sound.

## Known broken / traps

- Config comes only from `backend/.env` (template: `backend/.env.example`). `database.py` and `auth.py`
  raise at import if `DATABASE_URL` or `SECRET_KEY` is missing. There are deliberately no fallbacks.
  Never reintroduce credentials in code.
- There is no migrations framework. `Base.metadata.create_all` creates new tables but never alters
  existing ones. Column changes are hand-written SQL files in `backend/migrations/`:
  - They **must be idempotent** (`ADD COLUMN IF NOT EXISTS`).
  - `database.aplicar_migraciones()` runs them all, in filename order, on every startup, but only on
    PostgreSQL. So Render applies a new file to Neon before serving the code that needs it.
  - SQLite (tests) builds full tables from the models instead.
- `due_date` is `String(50)` holding `YYYY-MM-DD`, not a `Date`. Sorting/filtering by date is
  string-based.
- The git repo is at the project root. The root `.gitignore` keeps `.env`, `.venv/`, `.claude/` and
  the 72 MB `PROYECTO_COMPLETO.txt` out of it.
- `angular.json` `anyComponentStyle` budget was raised to 8kB/16kB because `landing.scss` (now
  12.6 kB) broke the default 8 kB error ceiling. Production builds still warn for it and for
  `task-list.scss` (10.9 kB, after the edit form, demo banner, recurrence label and advice button). These are
  warnings only; the error ceiling is 16 kB.
