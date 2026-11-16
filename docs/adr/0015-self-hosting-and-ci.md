# ADR-0015: Self-hosting with Docker, and CI

- **Status:** accepted
- **Date:** 2026-11-16

## Context

Every feature must work self-hosted (CONTRIBUTING §13), and the brief promises a five-minute install.
CI must enforce the engineering practices automatically: types, tests, licenses, headers, translations,
and a working image.

## Decision

- **One Dockerfile, three images** (`docker/Dockerfile`):
  - `runner`: the web app as a Next.js standalone server, non-root, with a health check. No build tools,
    no migration code (about 320 MB).
  - `tooling`: runs migrations and loads the jurisdiction packs, then exits. It's large because it carries
    the full workspace, but it only runs once per deploy.
  - `cron`: a dependency-free scheduler that calls `/api/cron/*` on the schedules in
    `apps/web/vercel.json`, the same file the cloud scheduler reads, so both editions run identical jobs.
- **`docker/docker-compose.yml`** starts Postgres → migrate (must succeed) → web (must be healthy) → cron.
  Secrets are required (`${VAR:?…}`): the stack refuses to start without them.
- **Node 25+ no longer bundles corepack.** Images and CI install the pnpm version pinned in
  `package.json` directly; corepack remains an option on older Node (amends ADR-0002).
- **CI jobs** (GitHub Actions):
  - `checks`: format, lint (zero warnings), typecheck, unit and integration tests, pack validation,
    verification report freshness, message catalogs, SPDX headers, dependency licenses (allowlist), and
    scheduler tests;
  - `e2e`: Playwright on desktop and mobile viewports against a production build and a Postgres service
    (sign-up → household → privacy mode → sign-out; translated error on a wrong password);
  - `docker`: builds the stack from scratch, waits for health, checks the health and cron endpoints
    (including a 401 without the secret) and that containers run as non-root;
  - `dependency-review` on pull requests (high-severity vulnerabilities and license allowlist).
- **License allowlist:** permissive licenses, weak copyleft used unmodified (MPL-2.0, LGPL), GPL/AGPL, and
  CC-BY-4.0 data and OFL-1.1 fonts distributed alongside the code. SPDX `OR` passes if any branch is
  allowed; `AND` needs every part.

## Consequences

- Self-hosters need only Docker and three secrets.
- A regression in licenses, headers, translations, sign-up, or the image fails CI before it ships.

## Alternatives considered

- **A single image that migrates on web start.** It would ship migration tooling and the pack loader in
  the web image, and several web replicas would race to migrate.
- **A system cron daemon in the scheduler image.** It doesn't pass environment variables to jobs and
  would duplicate the schedule definition.
