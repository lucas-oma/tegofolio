# ADR-0013: Scheduled jobs and idempotency

- **Status:** accepted
- **Date:** 2026-11-16

## Context

FX rates, accruals, reconciliation and exposure must be recomputed daily. The cloud edition runs on a
serverless platform with request time limits; self-hosters run plain containers. A queue isn't needed
yet.

## Decision

- Jobs are **HTTP endpoints**: `GET /api/cron/{fx,accruals,reconcile,exposure}`. The same endpoints are
  called by the platform scheduler in the cloud (`apps/web/vercel.json`) and by a small `cron` container
  when self-hosted.
- **Authentication:** `Authorization: Bearer $CRON_SECRET`, compared in constant time. Missing or wrong →
  401; unknown job → 404.
- **Business date:** a run works for one `asOf` date. It defaults to "today" in `BUSINESS_TIME_ZONE`
  (UTC by default since ADR-0044), and `?asOf=YYYY-MM-DD` can be passed for backfills. The clock is read here, at
  the edge, and passed to core.
- **Bounded batches:** each job declares a batch size and a maximum number of batches per run, so a run
  fits time limits. If it stops early, the next run continues.
- **Idempotency:** running a job again for the same `asOf` must not duplicate effects. Writes are upserts
  keyed by job, date and entity, and derived snapshots are replaced, not appended. Tests run every job
  twice and expect identical results.
- **Observability:** each run logs start and end with the request id, job, `asOf`, batch count,
  processed and failed counts, and duration. A failing batch is logged by error name only (no messages
  that could contain data), the run stops, and the endpoint answers 500 so the scheduler shows a failure.
- Until each feature exists, its job completes with no work. The schedule is already deployed.

## Consequences

- No extra infrastructure; the self-hosted setup gets the same jobs with one container.
- When volume outgrows request time limits, the same job definitions can move to a Postgres-backed queue
  worker without changing their logic.

## Alternatives considered

- **A queue worker from the start.** It's another process to run and monitor before there's volume to
  justify it.
