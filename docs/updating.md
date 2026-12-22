# Keeping versions current

Postvera dependency updates are **manual-review only**. Nothing auto-upgrades
or auto-merges, because this software will hold client social accounts and
publish on their behalf.

| Layer          | What it does                                                        | Your part                              |
| -------------- | ------------------------------------------------------------------- | -------------------------------------- |
| Dependabot     | Weekly PRs, 3-day cooldown, patch/minor grouped                     | Review, check CI, merge manually       |
| Freshness gate | Fails on PRs if a major is behind without a hold, or Node LTS moved | Upgrade, or add a hold with the reason |
| CI             | Typecheck, lint, format, unit tests, server build, Playwright + axe | Fix red checks before merge            |

## Updating

1. Patch/minor: review the Dependabot PR, run `pnpm check` and
   `pnpm test:e2e`, then merge manually.
2. Each major separately: read release notes and the migration guide, run
   the official codemod if there is one, then the full verification suite.
3. Blocked by a peer dependency? Add the package to `version-holds.json`
   and the `ignore` list in `.github/dependabot.yml`, with the reason.
4. Remove holds whose blocker is fixed.
5. Node LTS moved: update `.nvmrc`, `@types/node` major and, when needed,
   `engines.node`.
