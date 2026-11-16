# ADR-0008: Multi-tenancy

- **Status:** accepted
- **Date:** 2026-11-16

## Context

The cloud edition hosts many households in one database, while a self-hosted instance usually serves one.
Financial data must never leak between households. Isolation must not depend on a hosting provider's
features, because self-hosters run plain Postgres.

## Decision

- **Tenant = household = authentication organization.** A household has users (people who sign in) and
  household members (people who own assets, who may not have a login). Each user belongs to one or more
  households, with a role.
- **Every tenant-owned table** has `tenant_id NOT NULL` (a foreign key to the tenant) and at least one
  index that starts with `tenant_id`.
- **Isolation is enforced in the repository and service layers**, not by database row-level security:
  - every repository function takes `tenantId: TenantId` as its **first parameter** and filters by it;
    there's no unscoped query helper;
  - every service call checks that the signed-in user belongs to the tenant and has the required role
    before calling a repository;
  - multi-step writes run in one transaction.
- **Reference data** (jurisdictions, schemes, parameter values) is global and read-only for tenants.
  User-defined coverages (ADR-0007) are tenant-owned.
- **Every tenant-owned repository has a cross-tenant integration test** proving that tenant B can't read
  or change tenant A's rows.
- A self-hosted instance is simply one tenant, created at the first sign-up.

## Consequences

- The same code and schema serve the cloud and self-hosted editions with no provider-specific features.
- Forgetting a tenant filter is the main risk. It's mitigated by the `tenantId`-first convention, the
  absence of unscoped helpers, code review, and the mandatory cross-tenant tests.

## Alternatives considered

- **Row-level security as the main mechanism.** It's provider-dependent in practice, it hides logic in
  the database, and it's harder to test. It can be added later as defense in depth without changing this
  design.
- **One database or schema per tenant.** Isolation is strong, but migrations and operations at many
  thousands of households are heavy, and it doesn't help self-hosters.
