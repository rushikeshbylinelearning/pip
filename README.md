# pip — Prospect Intelligence Platform

Next.js 15 + PostgreSQL + pg-boss worker for imports, prospect grid, email patterns, candidates, and verification.

## Local development

### Prerequisites

- Node 22+ (matches production Docker image; Node 20 works for local dev if `pg-boss` allows)
- Docker (Postgres)

```bash
cd pip
docker compose up -d
cp .env.example .env
npm install
npx prisma migrate deploy
npm run create-admin
```

Run web + worker together:

```bash
npm run dev:all
```

Open [http://localhost:3000](http://localhost:3000) → redirects to `/dashboard`.

### Scripts

| Command | Purpose |
|---------|---------|
| `npm run dev:all` | Next dev + pg-boss worker |
| `npm run create-admin` | Interactive admin user |
| `npm run make-test-file` | Generate CSV/XLSX for import tests |
| `npm run seed-synthetic` | Large synthetic dataset (optional) |
| `npm test` | Unit tests (Vitest) |
| `npm run import:folder -- "<path>" --dry-run` | Bulk-import Excel/CSV from a folder (validate only) |
| `npm run import:folder -- "<path>" --commit` | Commit after dry-run review |

### Folder import (bulk Excel/CSV)

Recursively imports `.xlsx`, `.xls`, and `.csv` files using the same pipeline as the web wizard (analyze → map → validate/dedup → optional commit). Skips planner/metadata sheets, deduplicates identical files by SHA-256, and writes `import-report-<timestamp>.md` and `.csv` on dry run.

```bash
cd pip
npm run import:folder -- "D:\Zip 4\PIP" --dry-run
npm run import:folder -- "D:\Zip 4\PIP" --commit
# or: npm run import:folder -- "D:\Zip 4\PIP" --commit --import-id <uuid>
```

Uses the first active admin as `createdBy` unless `FOLDER_IMPORT_USER_ID` is set. Optional `FOLDER_IMPORT_EVENT_TOKENS` (comma-separated) extends event name detection for `EVENT` source category (always includes `GESS`). `--commit` asks for confirmation when `DATABASE_URL` is not localhost.

## Import wizard (admin)

1. **Imports → New** — name the import, upload `.csv` / `.xlsx` (chunked 5MB parts).
2. **Analyze** — sheet detection, headers, sample rows (worker job).
3. **Map columns** — map to prospect fields per sheet.
4. **Validate** — staging rows, dedup, conflicts (worker).
5. **Review** — resolve conflicts, filter staging grid.
6. **Commit** — writes prospects/orgs/emails; enqueues pattern learning per org (worker).

Pause/cancel from import detail. Undo rolls back a completed import (admin).

Imports require the **worker** running (`npm run worker` or `dev:all`). The UI shows a red banner if the worker heartbeat is stale.

## Production (AlmaLinux VPS)

Live site: [https://pip.bylinelms.com](https://pip.bylinelms.com). Host Nginx terminates HTTPS and proxies to Docker Nginx at `127.0.0.1:3102`. Do not publish container ports 80/443. Do not run Certbot inside this Compose project. Host PostgreSQL on `127.0.0.1:5432` is a separate service (CRM / other apps); PIP Postgres is the Docker volume `pip_pgdata` and is not published on the host.

### Paths

| Role | Path |
|------|------|
| Application config / secrets | `/var/www/pip/app/.env` (VPS only, never commit) |
| Git checkout | `/var/www/pip/repo` |
| Immutable releases | `/var/www/pip/releases/<sha>` |
| Upload storage (bind mount) | `/var/www/pip/storage` → container `/storage` |
| DB backups | `/var/www/pip/backups` |
| Postgres volume | `pip_pgdata` (external, never delete) |
| Root deploy script | `/usr/local/sbin/pip-deploy` (root:root, mode 750) |

Compose project name is `pip`. Containers: `pip-postgres-1`, `pip-app-1`, `pip-worker-1`, `pip-nginx-1`.

### Secrets

Production `.env` lives only at `/var/www/pip/app/.env`. It must be a regular file owned by `root:root` with mode `600`. The deploy script rejects any other ownership, mode, symlink, or resolved path and does not chmod or chown the secrets file. Required keys: `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB`, `SESSION_SECRET`, `SETTINGS_ENCRYPTION_KEY`. `SETTINGS_ENCRYPTION_KEY` encrypts stored AI, enrichment, and verification API keys. `DATABASE_URL` is **optional**. App and worker construct it at startup from `POSTGRES_*` using Node `encodeURIComponent`, always targeting `postgres:5432`. Do not point PIP at host localhost or the public VPS IP.

### GitHub Actions (`ci.yml` only)

- Push to `master` and pull requests to `master` run Node 22 CI (`npm ci --legacy-peer-deps`, lint, test, production build, Compose/Nginx/script checks).
- Pull requests **never** deploy.
- Push to `master` or `workflow_dispatch` on `master` deploys after CI passes. The deploy SHA is always this workflow commit (`github.sha`); there is no manually supplied SHA.
- Production deploys are serialized (`pip-production-deploy`); an in-progress deploy is never cancelled.

SSH secrets (existing repository secrets; do not duplicate):

- `PIP_SSH_PRIVATE_KEY`
- `PIP_SSH_HOST`
- `PIP_SSH_USER`
- `PIP_SSH_PORT` (optional; default 22)
- `PIP_SSH_KNOWN_HOSTS` (required; no `ssh-keyscan` fallback)

The deploy job SSHes as `pipdeploy` and runs **only**:

`sudo /usr/local/sbin/pip-deploy <sha>`

That matches sudoers: `pipdeploy ALL=(root) NOPASSWD: /usr/local/sbin/pip-deploy`. Do not add `pipdeploy` to the Docker group or grant unrestricted sudo.

### Synchronize the root-owned deploy script (not a deployment)

GitHub cannot replace `/usr/local/sbin/pip-deploy`. After reviewing `scripts/pip-deploy.sh` in git, compute its SHA-256 and install that exact file as root. The installer is a separate root-only operation; GitHub Actions must never run it. It stages a private copy under `/usr/local/sbin`, re-checks the hash, validates Bash syntax on the staged copy, and installs atomically as `root:root` `750`:

```bash
sha256sum /path/to/scripts/pip-deploy.sh
sudo bash /path/to/scripts/install-pip-deploy.sh /path/to/scripts/pip-deploy.sh <reviewed-sha256>
```

Compare the printed source hash with the reviewed value immediately before installation. Passing the expected SHA-256 makes the installer refuse a mismatched file. This does **not** start or recreate containers.

### Automatic deploy

1. Root has installed the reviewed `/usr/local/sbin/pip-deploy`.
2. Push to `master`.
3. CI must pass, then Actions SSHes and runs `sudo /usr/local/sbin/pip-deploy <github.sha>`.

### Manual deploy

Actions → CI → Run workflow on `master` (deploys the validated workflow commit). Or on the VPS as `pipdeploy`:

```bash
sudo /usr/local/sbin/pip-deploy <40-char-lowercase-sha>
```

The root script takes an exclusive `flock`, verifies origin is exactly the trusted `rushikeshbylinelearning/pip` GitHub URL, fetches that commit, writes `/var/www/pip/releases/<sha>` via a secure staging directory (or reuses it only after a tree match of paths, types, contents, and permission modes), validates Compose, starts Postgres without recreating it if needed and waits until ready, writes and validates a pre-deploy dump, builds `pip-app:<sha>`, runs `prisma migrate deploy` only, recreates **app, worker, and Docker Nginx only**, then checks `/api/health` on the app container, `http://127.0.0.1:3102/api/health`, and `https://pip.bylinelms.com/api/health`. Backup retention runs only after those checks succeed.

The deploy script verifies repository provenance for the requested SHA. It does not itself prove that an arbitrary manually supplied SHA passed GitHub Actions CI. The normal GitHub Actions path deploys only its validated `github.sha`.

Never run `docker compose down` against this project.

### Verify a running deployment

```bash
curl -sS http://127.0.0.1:3102/api/health
curl -sS https://pip.bylinelms.com/api/health
docker inspect -f '{{.Config.Image}} {{.State.Status}}' pip-app-1 pip-worker-1 pip-nginx-1 pip-postgres-1
```

Success is HTTP 200 with `{"ok":true,"db":true,"worker":true}` (extra diagnostic fields may be present). HTTP 503 if DB or worker heartbeat (2 min) fails. `/api/health` is public (no auth).

### Failed deployment recovery

- Deploy does **not** automatically restore the database.
- Postgres container and `pip_pgdata` are left running.
- Pre-deploy dumps: `/var/www/pip/backups/pip-pre-deploy-<sha>-<timestamp>.dump`. Retention keeps at least the 5 newest dumps and only deletes older dumps after 14 days.
- To roll back application code: `sudo /usr/local/sbin/pip-deploy <previous-good-sha>` (schema must still be compatible).
- To restore a dump (`scripts/restore.sh`) drops `public` — disaster recovery only, never a routine rollback.
- Non-backward-compatible migrations cannot be undone by restarting an old image. Prefer additive migrations.

### Database migrations

- Production applies **only** `prisma migrate deploy` after a verified `pg_dump`.
- App/worker do **not** migrate on start unless `PIP_RUN_MIGRATIONS=1` (deploy one-off).
- Never `prisma migrate reset`, never `db push` as a production substitute, never `seed-synthetic` on production.

## Security notes (production pass)

- Migrated **26 API routes** from ad-hoc `getSession()` to **`requireUserApi()`**; imports, admin users, org pattern recompute, and CSV export use **`requireAdminApi()`**; **health** / **login** / **logout** stay public.
- **Import analyze / validate / commit** return **503** when the worker heartbeat is stale (`requireWorkerOnline`).
- **Prospects export** fixed to audit under the authenticated admin session (was referencing an undefined `session` after refactor).
- **Prospect queries** use `prospectVisibilityWhere` for non-admins.
- **Upload paths** validated with UUID segments + `resolveStoragePath` under `STORAGE_DIR`.
- **Zod** on request bodies for mutations; SQL uses Prisma parameterized queries / `Prisma.sql` (no string concatenation of user input).

## Future upgrades

- **Queue** — swap pg-boss for BullMQ behind `src/lib/queue.ts` adapter.
- **AI** — plug `CandidateEnhancer` / LLM reordering in `src/modules/intelligence/candidates.ts`.
- **Gmail / M365** — activity sync into `Activity` + `EMAIL_SENT`/`RECEIVED`.
- **Verification provider** — implement `VerificationProvider` (ZeroBounce/NeverBounce) in `verify.ts`.
- **NestJS** — extract modules per folder (`imports/`, `prospects/`, `intelligence/`) when API surface outgrows Next route handlers.

## License

Private / internal.