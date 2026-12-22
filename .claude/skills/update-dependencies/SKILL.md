---
name: update-dependencies
description: Bring dependencies up to date, handle a major upgrade, or fix a failing freshness check.
---

# Update dependencies

1. Run `pnpm freshness` and review open Dependabot PRs. Nothing auto-merges in Postvera.
2. Patch/minor: review the PR, then `pnpm check` and `pnpm test:e2e` before manual merge.
3. Each major separately:
   - Read the release notes and migration guide; check peers (`pnpm view <pkg> peerDependencies`, and which versions its plugins accept).
   - Run the official codemod if any (see docs/updating.md), then `pnpm update <pkg>@latest`.
   - `pnpm check`, `pnpm build && pnpm test:e2e` in locked server mode.
   - Grep for APIs the guide deprecates; update AGENTS.md and ADRs if patterns changed.
4. Blocked by a peer? Add the package to `version-holds.json` (reason, date) and to `ignore` in `.github/dependabot.yml`. Never use `--force` or `--legacy-peer-deps`.
5. Remove holds whose blocker is fixed (freshness prints "hold may be stale").
6. Node LTS moved: update `.nvmrc` and the `@types/node` major (and `engines.node` when the oldest LTS changes).
7. Commit as `build(deps): …` or `chore(deps): …`.
