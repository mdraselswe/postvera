# Phase 1 — Auth, organization, workspace

- Better Auth email/password + organization plugin (`src/infrastructure/auth/`).
- PostgreSQL via Drizzle; schema in `src/infrastructure/db/schema.ts`,
  migrations in `drizzle/`. Build/typecheck do not require a database.
- Better Auth owns user/session/account/verification/organization/member/
  invitation. Postvera adds organization type/plan, client workspaces,
  workspace members/assignments, invitations, brand kits, plan limits, audit.
- Agency organizations manage many client workspaces; business organizations
  manage their own workspace(s). Workspace is the isolation boundary.
- Action permissions live in `src/domain/postvera/permissions.ts`; every API
  action resolves an actor and filters state server-side. Cross-client IDs
  return not-found.
- Local demo mode: only when `APP_ENV=local` and `POSTVERA_DEMO_MODE=true`
  or DB/auth env is absent. It uses labelled sample data and an actor
  switcher. Production rejects demo mode.
- Client portal route: `/portal`; agency app: `/app`; auth: `/auth/sign-in`,
  `/auth/sign-up`, `/auth/onboarding`.

Local database:

```bash
docker compose up -d postgres
cp .env.example .env.local # set DATABASE_URL + BETTER_AUTH_* + TOKEN_ENCRYPTION_KEY
pnpm db:migrate
pnpm dev
```

External verification still pending: real Postgres/Better Auth sign-up,
invitation email delivery, and production secret management.
