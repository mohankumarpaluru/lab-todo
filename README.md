# lab / todo — private Kanban workspace

A private daily task and Kanban workspace served at `https://lab.runs-on.dev/todo`.
Next.js (App Router) on the Node.js runtime, with all data stored as JSON files in a private
GitHub repository through the GitHub Contents API. No database, no client-side storage as a
source of truth.

---

## 1. Architecture

### Request flow

```
Browser (client components)
  └─ getRepository()  →  ApiWorkspaceRepository   (lib/workspace/api-repository.ts)
       └─ fetch /todo/api/*  (credentials: same-origin, cache: no-store)
            └─ Route handlers  (app/api/**/route.ts, runtime = 'nodejs')
                 ├─ services       src/lib/http.ts (guard/session helpers), users.ts, boards.ts
                 ├─ policy         src/lib/authz.ts  (centralised permission checks)
                 ├─ validation     src/lib/schemas.ts (Zod for API bodies + stored files)
                 └─ file store     src/lib/store/files.ts
                      └─ FileTransport
                           ├─ R2FileTransport          (recommended production: Cloudflare R2 via aws4fetch)
                           ├─ GitHubContentsTransport  (production fallback: GitHub Contents API)
                           └─ LocalFileTransport       (development fallback under .data/store)
```

`WorkspaceRepository` (`lib/workspace/repository.ts`) is the single boundary between UI and data.
Components only call its methods; they never touch storage directly. The production implementation
is `ApiWorkspaceRepository`, which talks to the route handlers.

### GitHub data repository layout

Repository: `mohankumarpaluru/lab-todo-data` (private)

```
users.json                    accounts, scrypt hashes, sessionVersion, mustChangePassword
boards/index.json             board metadata (including `accent`) for visibility filtering/listing
boards/{boardId}.json         one board with columns, tasks, shares and accent
metadata/schema-version.json  schema marker
```

Both stored-file structs and every API payload are validated with Zod (`src/lib/schemas.ts`).

### Optimistic concurrency (sha protocol)

* `GET /todo/api/boards/:id` returns `{ board, sha, access, sizeWarning }` and sets a user/access-scoped
  `ETag` (`${sha}:${userId}:${access}`). The `sha` is the GitHub blob sha of the file the client
  just loaded; write requests always send the raw `sha`, while conditional refreshes use the scoped
  `ETag` so a `304` never leaks another user's or prior role's `access` value.
* Signing out / expiring a session calls `resetRepository()` (`lib/workspace/repository-instance.ts`)
  so cached per-board state and ETags are dropped across account switches in the same tab.
* Every board mutation (`POST /api/boards/:id/mutations`, `PATCH /api/boards/:id`,
  `DELETE /api/boards/:id`) sends that exact `expectedSha`. The server forwards **that sha** to the
  GitHub Contents API; it never re-reads to discover a newer sha before writing.
* Supported board mutations include columns, tasks, `logFocusSession`, `toggleTodayFocus`,
  `scheduleTask`, and `clearSchedule` (all enforcing Editor/Owner RBAC; Viewers receive `403`).
* A stale sha produces `409 Conflict` with `{ error, code: 'conflict', board, sha }` (latest state +
  new sha). The client reverts the optimistic change, adopts the returned board, and shows
  “Updated elsewhere—loaded latest board”.
* Rapid edits are serialized per board in the browser write queue (`ApiWorkspaceRepository`), so each
  request chains the sha returned by the previous one instead of conflicting with itself.
* Creating a board writes `boards/{id}.json` first, then `boards/index.json`. Deleting a board
  removes it from the index first, then deletes the board file.
* Conditional reads use `If-None-Match` both server→GitHub (saving rate limit) and browser→server
  (manual refresh / focus refresh via `visibilitychange` + `focus`). A board JSON file above
  `800 KB` returns `sizeWarning` and shows a quiet banner in the board view (GitHub's Contents API
  limit is 1 MB).

### Authentication, sessions and RBAC

* Credentials only (username + password). No registration, OAuth, magic links or SSO.
* Passwords: `node:crypto` scrypt (`N=2^15, r=8, p=1`, 64-byte key, 16-byte random salt),
  verified with `timingSafeEqual`. Minimum length 10. Unknown usernames still run scrypt against a
  dummy record so login timing and the 401 message are identical.
* Session cookie: stateless HMAC-SHA256 token (`userId`, `sessionVersion`, `iat`, `exp`),
  `HttpOnly; Secure; SameSite=Lax; Path=/todo`, 7-day rolling expiry (renewed once < 6 days remain).
* Every authenticated request loads the user record (conditional ETag read) and requires:
  user exists, `status === 'active'`, and `token.sessionVersion === user.sessionVersion`.
  `sessionVersion` increments on disable, admin password reset and password change.
* `mustChangePassword` users can only call `GET /api/auth/session`, `POST /api/auth/change-password`
  and `POST /api/auth/logout`; all other APIs return `403 { code: 'must_change_password' }` and the
  UI shows a forced password screen.
* Admin cannot disable their own account.

Permissions are centralised in **`src/lib/authz.ts`**:

| Role | Rules |
|---|---|
| Admin (`role === 'admin'`) | Create boards, manage users. **No implicit access to other people's boards** — only owned or explicitly shared boards appear. |
| Board owner (`ownerId`) | Read/write board, tasks, columns; rename/accent/share/delete. |
| Editor (share) | Read; create/edit/move/complete/delete tasks and columns. |
| Viewer (share) | Read, search, filter, export only. Mutations → 403. |
| Unassigned / unauthenticated | APIs: 401 when unauthenticated, 403 otherwise. Nonexistent and unauthorized board ids return the identical 403 body. |

Every route handler enforces `assertSameOrigin` (Origin must equal `APP_ORIGIN`) on
`POST`/`PATCH`/`PUT`/`DELETE`, sets `Cache-Control: no-store`, and validates input with Zod
(`422` on failure). All route handlers use `export const runtime = 'nodejs'`.

---

## 2. Environment variables (server-only)

Never prefix these with `NEXT_PUBLIC_`.

| Variable | Purpose |
|---|---|
| `STORAGE_BACKEND` | Optional explicit selector: `r2`, `github`, or `local` (auto-selects `r2` if all 4 `R2_*` vars are set, else `github`, else `local` in dev). |
| `R2_ACCOUNT_ID` | Cloudflare account ID hosting the dedicated R2 bucket. |
| `R2_ACCESS_KEY_ID` | R2 S3 API token Access Key ID (**Object Read & Write** scoped to `R2_BUCKET` only). |
| `R2_SECRET_ACCESS_KEY` | R2 S3 API token Secret Access Key. |
| `R2_BUCKET` | Dedicated bucket name (e.g. `lab-todo-data`). |
| `GITHUB_PAT` | Fine-grained token with **Contents: Read and write** on `GITHUB_DATA_REPO` only. |
| `GITHUB_OWNER` | `mohankumarpaluru` |
| `GITHUB_DATA_REPO` | `lab-todo-data` |
| `SESSION_SECRET` | ≥ 32 random bytes (`openssl rand -base64 32`). |
| `APP_ORIGIN` | `https://lab.runs-on.dev` (origin check, no trailing slash). |
| `BOOTSTRAP_ADMIN_USERNAME` | First admin username; seeds `users.json` only while it has no accounts. |
| `BOOTSTRAP_ADMIN_PASSWORD` | Temporary password (≥ 10 chars); the admin must change it on first sign-in. |
| `GITHUB_BRANCH` | Optional branch in the data repo (default branch when omitted). |
| `TODO_LOCAL_DATA_DIR` | Local development only: overrides `.data/store`. |

Check `GET /todo/api/status` anytime to confirm which storage mode is active (`{ storage, backend: 'r2' | 'github' | 'local', configured }`; zero secrets are ever returned).

### Cloudflare R2 setup (recommended production backend)

1. In Cloudflare Dashboard → **R2 Object Storage**, create a dedicated bucket named `lab-todo-data` (keep public access disabled).
2. Create an **R2 API Token** with permission **Object Read & Write**, scoped strictly to *Apply to specific buckets only* → `lab-todo-data`.
3. Copy `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, and `R2_BUCKET=lab-todo-data` into Vercel (and `.env.local` if running sync scripts locally).
4. Optional one-time migration from your existing private GitHub repo (uses native Node 24; always preview with `--dry-run` first):
   ```bash
   pnpm migrate:github-to-r2 -- --dry-run
   pnpm migrate:github-to-r2
   ```
   Or move in either direction anytime (individual `boards/{id}.json` files are always copied *before* `boards/index.json`; add `--force` only when intentionally overwriting differing target files):
   ```bash
   pnpm sync:storage -- --from github --to r2 --dry-run
   pnpm sync:storage -- --from r2 --to github --force
   ```
5. Set `STORAGE_BACKEND=r2` in Vercel and redeploy. Verify `https://lab.runs-on.dev/todo/api/status` reports `"backend":"r2"`.

#### Optional nightly R2 → GitHub backup workflow (`mohankumarpaluru/lab-todo-data`)

Add `.github/workflows/backup-r2.yml` to your **private data repository** (`mohankumarpaluru/lab-todo-data`), with repository secrets `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, and `R2_BUCKET`:

```yaml
name: Nightly R2 Backup

on:
  schedule:
    - cron: '15 3 * * *'
  workflow_dispatch:

permissions:
  contents: write

jobs:
  backup:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7

      - name: Sync JSON objects from Cloudflare R2
        env:
          AWS_ACCESS_KEY_ID: ${{ secrets.R2_ACCESS_KEY_ID }}
          AWS_SECRET_ACCESS_KEY: ${{ secrets.R2_SECRET_ACCESS_KEY }}
          AWS_DEFAULT_REGION: auto
          R2_ACCOUNT_ID: ${{ secrets.R2_ACCOUNT_ID || vars.R2_ACCOUNT_ID }}
          R2_BUCKET: ${{ secrets.R2_BUCKET || vars.R2_BUCKET }}
        run: |
          aws s3 sync "s3://${R2_BUCKET}" . \
            --endpoint-url "https://${R2_ACCOUNT_ID}.r2.cloudflarestorage.com" \
            --delete \
            --exclude ".git/*" \
            --exclude ".github/*" \
            --exclude "README.md"

      - name: Commit backup only when files changed
        run: |
          if [ -z "$(git status --porcelain)" ]; then
            echo "No changes to back up."
            exit 0
          fi
          git add -A
          git config user.name "github-actions[bot]"
          git config user.email "41898282+github-actions[bot]@users.noreply.github.com"
          git commit -m "backup: sync R2 snapshot $(date -u +%Y-%m-%d)"
          git push
```

*(Note: this workflow is self-contained inside the private data repo and uses AWS CLI directly against R2's S3 endpoint—no dependency on the app repo.)*

### Private GitHub data repository setup

1. Create a **private** repository named `lab-todo-data` under `mohankumarpaluru`.
2. Initialize it with a commit (for example a README). The Contents API needs an existing default
   branch.
3. Create a **fine-grained personal access token**:
   * Repository access: *Only select repositories* → `mohankumarpaluru/lab-todo-data`.
   * Permissions: **Contents → Read and write**. Nothing else.
4. Copy the token into `GITHUB_PAT` in Vercel (and local `.env.local` if using GitHub storage
   locally).
5. Set `GITHUB_OWNER=mohankumarpaluru`, `GITHUB_DATA_REPO=lab-todo-data`.

On first sign-in the server seeds `metadata/schema-version.json`, an empty `boards/index.json`, and
`users.json` with the bootstrap admin (`mustChangePassword: true`). The temporary password is never
stored in plaintext.

### Local development without GitHub credentials

When `GITHUB_PAT`/`GITHUB_OWNER`/`GITHUB_DATA_REPO` are **not** set and `NODE_ENV !== 'production'`,
the app automatically uses `LocalFileTransport` under `.data/store/` (gitignored). It implements
the same schema and sha-conflict semantics, so the whole UI and API work locally. A development
`SESSION_SECRET` is generated in `.data/.session-secret`. A development bootstrap admin is seeded
as `admin` / `lab-todo-dev-admin` (change it when prompted). The sign-in screen shows this hint only
while that temporary password is still active. Production never uses the local transport.

---

## 3. Routing (`basePath: '/todo'`) and Vercel deployment

`next.config.mjs` sets `basePath: '/todo'`, so pages are:

* `/todo` — boards dashboard (`BRD-01` serials, completion %, focus time)
* `/todo/today` — Today Cockpit + Day Runway (`08:00–20:00`, drag/resize + unschedule)
* `/todo/login`
* `/todo/boards/:id` — Kanban & List views, Light Table tag spotlight, task drawer, live Markdown checklists
* `/todo/admin/users`
* `/todo/api/*` — route handlers

Global overlays (persistent Focus Engine + Floating Dynamic Dock, Tunnel Vision + TE-SYNTH + Scratchpad,
Rapid-Fire Triage Deck, Shutdown Ritual + thermal receipt, Split `Cmd+K` Command Lens, and Keycap Echo HUD)
mount inside the authenticated client shell so active timers and audio survive route transitions, and are
strictly suppressed on unauthenticated, `/login`, setup-required, and `mustChangePassword` states.
Personal ephemeral preferences (Obsidian / Warm Paper / E-Ink Mono surface material, local 14-day Focus
Rhythm rollup, unpromoted scratchpad lines, Tomorrow's Intent, Off-the-Clock state, active timer wall-clock
recovery, and soundscape faders) stay in `localStorage` with zero extra GitHub API writes.

All raw `fetch()` calls use the `/todo/api/...` prefix (`API_BASE_PATH` in
`lib/workspace/api-repository.ts`), because `basePath` is not applied to raw fetch. A redirect sends
`/` → `/todo` for standalone deployments.

### Option A — this Vercel project owns `lab.runs-on.dev` (via `runs-on.dev`)

Per [runs-on.dev/docs/guides/vercel](https://runs-on.dev/docs/guides/vercel):

1. Import `mohankumarpaluru/lab-todo` into Vercel (Next.js preset, default branch `main`, Root Directory `.`).
2. Add the environment variables from Section 2 / `.env.example` (Production + Preview as needed).
3. In Vercel → **Settings → Domains**, add `lab.runs-on.dev`. Copy the **exact** `CNAME` target Vercel
   displays for this project (usually `<hash>.vercel-dns-017.com` — never guess it and omit any trailing dot).
4. Update your `runs-on.dev` record (`domains/lab.json`) at `https://runs-on.dev/manage` (or via PR to the
   registry, or via the `runs-on` MCP `update_records` tool once authenticated):
   ```json
   {
     "records": { "CNAME": "<exact-target-from-vercel-domains-tab>" }
   }
   ```
   If Vercel also requests a TXT verification challenge (`vc-domain-verify=...`), **do not** place it inside
   `records` alongside `CNAME` (DNS forbids CNAME + TXT at the same label). Add it under `subdomains`:
   ```json
   {
     "records": { "CNAME": "<exact-target-from-vercel-domains-tab>" },
     "subdomains": {
       "_vercel": {
         "TXT": ["vc-domain-verify=lab.runs-on.dev,<PASTE-TOKEN>"]
       }
     }
   }
   ```
   `runs-on.dev` automatically mirrors `subdomains._vercel.TXT` to `_vercel.runs-on.dev` on every DNS sync.
5. Once Vercel's Domains tab reports **Valid Configuration**, `https://lab.runs-on.dev/` redirects to
   `https://lab.runs-on.dev/todo`. Set `APP_ORIGIN=https://lab.runs-on.dev`.

### Option B — a host project owns `lab.runs-on.dev` and rewrites `/todo`

In the host project's `next.config.js` (or `vercel.json`):

```js
module.exports = {
  async rewrites() {
    return [
      {
        source: '/todo/:path*',
        destination: 'https://lab-todo.vercel.app/todo/:path*',
      },
    ]
  },
}
```

This project keeps `basePath: '/todo'` and `APP_ORIGIN=https://lab.runs-on.dev`. Requests arrive at
`/todo/...` on both sides, cookies stay scoped to `Path=/todo`, and the browser sees a single
origin. Do not strip the `/todo` prefix in the rewrite.

### Vercel Firewall rate limit for sign-in

The in-memory login throttle (`src/lib/rate-limit.ts`, 5 failures/15 min per username and
25/15 min per IP) only covers one serverless instance. Add a platform rule as the shared guarantee:

1. Vercel dashboard → the todo project → **Firewall** → **Rules** → **Rate Limiting**.
2. Add a rule: path `/todo/api/auth/login`, method `POST`, limit e.g. 20 requests per minute per
   IP, action *Rate limit* (return 429).
3. Optionally add a second, stricter rule for bursts. Keep the rule enabled for Production and
   Preview.

---

## 4. Verification

```bash
pnpm typecheck   # tsc --noEmit
pnpm lint        # eslint .
pnpm test        # vitest run
pnpm build       # next build
pnpm dev         # local preview at http://localhost:3000/todo
```

`tests/` replaces only the GitHub HTTP layer (`FakeGitHubServer`), while the real
`GitHubContentsTransport`, services, auth, RBAC and route handlers run:

| File | Coverage |
|---|---|
| `tests/auth.test.ts` | Bootstrap, forced password change, cookie attributes, generic 401 + timing, throttle, disable/reset/change revocation, sessionVersion, expired/tampered tokens, rolling cookie, logout. |
| `tests/rbac.test.ts` | Admin / board owner / editor / viewer / unassigned / unauthenticated across board read, mutate, share, delete, export, admin endpoints; 403 returns zero board metadata. |
| `tests/concurrency.test.ts` | Sha advance, exact client sha forwarded to GitHub, 409 without overwrite, read/write race, concurrent writes across boards, same-board race, transport sha enforcement, 800 KB warning, user/access-scoped ETag 304 isolation. |
| `tests/optimistic.test.ts` | Optimistic rollback/adopt resolver, per-board client queue chaining shas, 409 adoption, network/401 errors. |
| `tests/security.test.tsx` | Origin rejection, `no-store`, Zod 422/415, stored-file corruption, Markdown XSS sanitization, no secrets/hashes in responses, fail-closed production config. |
| `tests/boards.test.ts` | `accent` persisted in `boards/index.json` + board file + create/update APIs, defaults, server-side export (Markdown/JSON + filename). |
| `tests/checklist.test.ts` | Markdown checklist parsing, counting, and line-index toggling. |
| `tests/schedule.test.ts` | `scheduleTask` & `clearSchedule` validation, RBAC (`401`/`403`), persistence, repeat no-ops, Today inclusion/removal. |
| `tests/focus-today.test.ts` | `logFocusSession`, `toggleTodayFocus`, Today aggregation, quick-capture parsing. |
| `tests/dev-login.test.ts` | Dev-only login hint gating (shown only in local mode while bootstrap password is active). |
| `tests/ai-studio-helpers.test.ts` | Command lens parser, 14-day Focus Rhythm rollup, Kanban 2D nav, triage/snooze/scratchpad helpers, overlap lanes, tag tone hashing, `resetRepository()`. |
| `tests/r2-transport.test.ts` | `R2FileTransport` SigV4 signing, `If-None-Match` 304, `If-Match`/`If-None-Match: *`, `412`/`409` conflicts, idempotent `DELETE`, `STORAGE_BACKEND` config selection & fail-closed prod checks, `/api/status` `backend` field, and `syncStorage` ordering/dry-run/force safety. |
| `tests/network-resilience.test.ts` | `ApiWorkspaceRepository` jittered `GET` retries (`502`/`503`/`504`/`429`/drop), `AbortController` timeout handling, offline vs. proxy error copy, `didMutationLand` `sha`-advance guard, fresh-`sha` adoption on unlanded reconciliation, and queue recovery. |

---

## 5. Security headers

`next.config.mjs` sends `X-Content-Type-Options: nosniff`, `Referrer-Policy`,
`Strict-Transport-Security`, `X-Frame-Options: SAMEORIGIN`, `Permissions-Policy` and a
`Content-Security-Policy-Report-Only` starter policy on app routes, plus explicit
`Cache-Control: private, no-store, max-age=0` on `/`, `/today`, `/login`, `/boards/:path*`, and
`/admin/:path*`. API handlers set `Cache-Control: no-store` on every response (including errors and
304s).

## 6. Known limitations

* GitHub Contents API files are limited to 1 MB; the app warns above 800 KB. Very large boards
  need archiving or a future split into multiple files.
* Board listing reads each accessible board file (needed for accurate open/done counts), so a very
  large number of visible boards costs GitHub API reads; conditional ETags keep warm reads cheap.
* The in-memory login throttle is per serverless instance; the Vercel Firewall rule is required for
  a global limit.
* Only admins can create boards; there is no ownership-transfer flow. A non-admin becomes a board
  owner only if an owner is set in stored data — the policy in `src/lib/authz.ts` still enforces
  owner rights for them.
* `users.json` and `boards/index.json` use bounded retry-on-conflict read-modify-write; two truly
  simultaneous admin operations can still return a retryable conflict error.
* Real GitHub persistence was exercised through the transport with a mocked HTTP layer; deployment
  against the live private repository requires the environment variables above.
