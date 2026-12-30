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

## Production deploy (Ubuntu 24.04 VPS)

### 1. Environment

Copy `.env.production.example` to `.env` on the server (Compose reads it automatically):

```env
POSTGRES_PASSWORD=long-random-password
SESSION_SECRET=long-random-secret
# optional
DOMAIN=pip.example.com
```

If you change `POSTGRES_PASSWORD` after Postgres has initialized, recreate the database volume (`docker compose -f docker-compose.prod.yml down -v` — **destroys data**).

### 2. TLS (first time)

Use HTTP-only bootstrap (`deploy/nginx/conf.d/pip-http-only.conf.example` → `pip.conf`), start stack, obtain certs, then switch to full `pip.conf`:

```bash
cp deploy/nginx/conf.d/pip-http-only.conf.example deploy/nginx/conf.d/pip.conf
docker compose -f docker-compose.prod.yml up -d --build
docker compose -f docker-compose.prod.yml run --rm certbot certonly \
  --webroot -w /var/www/certbot -d pip.example.com --email you@example.com --agree-tos
```

Replace `YOUR_DOMAIN` in `deploy/nginx/conf.d/pip.conf` (restore the TLS version from git if you overwrote it with the HTTP-only file), then reload nginx:

```bash
docker compose -f docker-compose.prod.yml exec nginx nginx -s reload
```

Services:

- **app** — Next standalone, `prisma migrate deploy` on start
- **worker** — `npm run worker`, 60s grace on stop
- **postgres** — not published to host; tuned for 8–16GB RAM
- **nginx** — 80→443, 10MB body, 300s proxy read timeout
- **pip_storage** volume — shared by app + worker (`STORAGE_DIR=/storage`)

### 3. Health

`GET /api/health` — public (no auth); DB ping + worker heartbeat (&lt; 2 min). Returns **503** if unhealthy (for load balancers).

### 4. Backups

Cron (as root or deploy user):

```cron
15 2 * * * cd /opt/pip && set -a && . ./.env && set -a && DATABASE_URL=postgresql://pip:$POSTGRES_PASSWORD@localhost:5432/pip STORAGE_DIR=/opt/pip/storage BACKUP_DIR=/opt/pip/backups RCLONE_REMOTE=remote:pip ./scripts/backup.sh >> /var/log/pip-backup.log 2>&1
```

Adjust `DATABASE_URL` if you expose Postgres on the host for backups, or run `backup.sh` from a sidecar container.

Restore: see `scripts/restore.sh` (destructive to `public` schema).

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