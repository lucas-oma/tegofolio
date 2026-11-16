# ADR-0001: Record architecture decisions

- **Status:** accepted
- **Date:** 2026-11-15

## Context

Tego handles money, regulatory rules, and multi-tenant data. Decisions about these need to stay
understandable long after they're made, both for humans and for AI agents working in the repo.

## Decision

We record significant decisions as ADRs in `docs/adr/`, numbered sequentially (`NNNN-kebab-title.md`),
using `docs/adr/template.md`.

An ADR is required for:

- significant new dependencies;
- schema changes to core models;
- changes to the scheme rule schema;
- any deviation from the agreed architecture.

ADRs are immutable once accepted. To change a decision, write a new ADR that supersedes the old one.

## Consequences

- Every decision has a written reason that reviewers and agents can follow.
- It costs a small amount of writing for each significant change.
