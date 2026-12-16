# IRNIX SHUT — Render Deployment & Persistent Storage Note

## Why SQLite on Render Free Is Ephemeral

The IRNIX SHUT backend initializes a local SQLite database at `data/irnix_shut.db` (configured via `IRNIX_DATA_DIR`, defaulting to `./data`).

On **Render Free** web services:
- Container filesystems are **ephemeral**.
- Every service sleep/wake cycle, restart, manual deploy, or Docker rebuild discards changes written to `./data/irnix_shut.db`, `-wal`, and `-shm`.
- Do **not** rely on container-local SQLite on Render Free for durable user accounts, promo codes, redemptions, or audit trails.

## Recommended Durable Database: Existing Neon PostgreSQL Integration

IRNIX SHUT already includes production PostgreSQL support (`src/server/osCouponsPostgres.ts` and `src/server/ecosystemService.ts`) using Node `pg` when `DATABASE_URL` or `DATABASE_URL_POOLED` is set in Render Environment Variables:

1. Create or reuse a Neon PostgreSQL database.
2. In the **Render Dashboard → Environment** for the `IRNIX-SHUT` service, configure:
   - `DATABASE_URL` (primary Neon connection string with `sslmode=require`)
   - `DATABASE_URL_POOLED` (recommended Neon pooled endpoint, if available)
3. Redeploy or restart the Render service.
4. Verify durability via `GET /api/health`:
   - `postgresConfigured` should return `true`.
   - `overview.storageBackend` in the Admin Overview returns `neon_postgres`.

When `DATABASE_URL` or `DATABASE_URL_POOLED` is configured, the server stores ecosystem accounts, product entitlements, multi-product promos, ONEKEY single-use coupons, redemption records, download logs, and release catalog overrides in Neon PostgreSQL.

## Alternative: Render Paid Persistent Disk (SQLite)

If deploying on a paid Render plan with a mounted persistent disk at `/var/data`:
- Set `IRNIX_DATA_DIR=/var/data`
- Set `IRNIX_REQUIRE_PERSISTENT_DATA=true`

When `IRNIX_REQUIRE_PERSISTENT_DATA=true`, `server.ts` verifies that `/var/data` is a mounted volume rather than ephemeral container storage.

## Important Migration & Backup Policy

- **No unsafe auto-migration**: Starting the server does **not** automatically overwrite or migrate local `.db` files into Neon PostgreSQL.
- Local `.db`, `.db-wal`, `.db-shm`, and `.env` files are excluded from Git, Docker build context (`.dockerignore`), and release source ZIP archives (`src/server/packager.ts`).
- Keep manual backups of any local SQLite files before moving data between environments.
