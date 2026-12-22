# ADR 0007: Postvera Phase 0 foundation

Date: 22 Dec 2026
Status: accepted

## Context

Postvera needs authenticated client workspaces, OAuth callbacks, scheduling
and publishing. It cannot be a static export, and private workspace data must
not be cached offline. The starter's automatic dependency upgrades and
auto-merge are too risky for software that will hold client social accounts.

## Decision

- Lock Next.js to server mode.
- Disable PWA/service-worker caching for the private SaaS.
- Use the Calm Violet design direction.
- Keep Phase 0 sample data isolated in one seed module.
- Validate environment variables with Zod while allowing local boot with no
  integration secrets.
- Remove auto-upgrade and Dependabot auto-merge; dependency PRs are manual.

## Consequences

Hosting must run a Next.js server and, from Phase 4, a separate worker.
Offline app use is not promised. Dependency updates take human time, which
is intentional for account-safety and publishing reliability.
