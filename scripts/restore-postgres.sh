#!/usr/bin/env bash
set -euo pipefail
: "${DATABASE_URL:?DATABASE_URL is required}"
: "${1:?Usage: restore-postgres.sh backups/file.dump}"
echo "This restores into DATABASE_URL. Re-run with CONFIRM_RESTORE=yes to proceed."
[ "${CONFIRM_RESTORE:-}" = "yes" ] || exit 1
pg_restore --clean --if-exists --dbname "$DATABASE_URL" "$1"
