# ADR 0008 — Better Auth + Drizzle tenancy

Decision: Better Auth (email/password + organization plugin) for identity and
organization membership; Drizzle/PostgreSQL for domain data; custom Postvera
action permissions and workspace assignments on top. Demo mode is local-only
and rejected in staging/production. Social tokens are never stored in auth
tables; they get encrypted domain credential rows in Phase 5/6.
