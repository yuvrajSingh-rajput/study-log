# Study Log

Single-user study time tracker built with Next.js App Router, TypeScript, Tailwind CSS, Prisma + Neon Postgres (`studylog` schema), Resend, `@react-pdf/renderer`, and Gemini (`@google/genai`).

## Environment Variables

Copy [`.env.example`](.env.example) to `.env` for local development (pointing to the `dev` Neon branch, never production):

- `DATABASE_URL` — Pooled Postgres URL (`?sslmode=require&schema=studylog`) used by the app runtime.
- `DIRECT_URL` — Direct (non-pooler) Postgres URL (`?sslmode=require&schema=studylog`) used by Prisma migrations.
- `AUTH_PASSWORD` / `AUTH_SECRET` — Single-user login password and cookie signing secret.
- `CRON_SECRET` — Bearer token used by Vercel Cron when calling `/api/cron/report`.
- `RESEND_API_KEY`, `RESEND_FROM_EMAIL`, `REPORT_TO_EMAIL`, `APP_URL` — Daily email delivery settings.
- `GEMINI_API_KEY`, `GEMINI_MODEL` — Optional Gemini AI Coach credentials (e.g. `gemini-3.1-flash-lite`). If omitted or unavailable, daily reports automatically fall back to rule-based suggestions (`aiStatus: FALLBACK`) without blocking delivery.
- `PRODUCTION_DB_HOST` — Hostname guard checked by `scripts/guard-db.mjs` so `migrate dev`, `migrate reset`, and `db push` abort if pointed at production.

## Local Development

```bash
npm install
npx prisma generate
npx prisma migrate deploy
npm run db:seed
npm run dev
```

`npm run db:migrate`, `npm run db:reset`, and `npm run db:push` invoke [`scripts/guard-db.mjs`](scripts/guard-db.mjs) first and abort immediately if `DATABASE_URL` or `DIRECT_URL` targets production.

## Database Rules & Migrations

1. **Isolation**: Dev work uses a dedicated Neon branch (`dev`). Production lives on its own branch (`production`). Study Log tables are isolated inside the `studylog` PostgreSQL schema so unrelated `public` tables are untouched.
2. **Additive-only migrations**: New columns must be nullable or have defaults. Never drop or rename columns/tables holding live data in a single step.
3. **Idempotent seeding**: [`prisma/seed.mjs`](prisma/seed.mjs) only inserts missing defaults (`General`, `Reading`, `Practice`, `Revision` as `STUDY`; `Chess`, `Games` as `LEISURE`) using `update: {}` so existing user edits are preserved.

## Pre-Deploy Backup & Production Deploy

Before pushing changes that include schema migrations:

1. **Back up production data** (written locally to the gitignored `backups/` folder; also available via **Settings → Data & backups → Export all data**):
   ```bash
   # With production DATABASE_URL and DIRECT_URL set in shell env (not .env)
   npx tsx scripts/backup.ts --out backups/pre-deploy.json
   ```
2. **Apply pending migrations only (never `migrate dev` / `reset` / `db push`)**:
   ```bash
   npx prisma migrate deploy
   node prisma/seed.mjs
   ```
3. **Push to `main`**: GitHub pushes trigger automatic deployment on Vercel. Running timers live in PostgreSQL (`Session` + `SessionSegment`) and survive deployments seamlessly.

## Rollback & Recovery

### Application Rollback
- In Vercel Dashboard → **Deployments**, promote the previous working deployment to Production immediately.
- Because all schema migrations are strictly additive (nullable or defaulted columns), the previous app build continues reading and writing safely against the migrated database.

### Restore from JSON Backup
1. **In-app merge import (non-destructive)**: Open **Settings → Data & backups → Import backup JSON** (or `POST /api/import`). Existing rows are preserved and missing records are merged cleanly without duplicates.
2. **Point-in-time recovery (Neon)**: In the Neon Console for project `study-log`, create a branch from before the incident timestamp (or restore the `production` branch via Neon Time Travel / Branch Restore), then re-run `npx prisma migrate deploy` if needed.
3. **Manual recovery from CLI backup JSON**: Read the JSON produced by `scripts/backup.ts` (`version: 1`, containing `settings`, `subjects`, `sessions` + `segments`, `dailyReports`) and submit `snapshot.data` to `/api/import` or restore rows via a targeted script against the target branch.

## Verification & Tests

```bash
npm test          # Unit tests (Vitest)
npm run test:db   # Database connectivity check
npm run typecheck # TypeScript check
npm run lint      # ESLint
npm run build     # Production build check
```
