#!/usr/bin/env bash
# Restore a Postvera dump into DATABASE_URL. DESTRUCTIVE (--clean).
# Stop the web app and worker first. Requires pg_restore and CONFIRM_RESTORE=yes.
set -euo pipefail
: "${DATABASE_URL:?DATABASE_URL is required}"
: "${1:?Usage: restore-postgres.sh backups/file.dump}"
[ -f "$1" ] || { echo "Dump file not found: $1" >&2; exit 1; }
# Show host/db only, never the password.
target="$(printf '%s' "$DATABASE_URL" | sed -E 's#^[^@]*@##')"
echo "Restore target: $target"
echo "Dump file: $1"
echo "Stop web + worker before restoring. Re-run with CONFIRM_RESTORE=yes to proceed."
[ "${CONFIRM_RESTORE:-}" = "yes" ] || exit 1
if [ -f "$1.sha256" ] && command -v sha256sum >/dev/null 2>&1; then
  sha256sum --check "$1.sha256"
fi
pg_restore --clean --if-exists --no-owner --dbname "$DATABASE_URL" "$1"
echo "Restore complete. Verify: row counts, sign-in, /api/health, then start web + worker."
