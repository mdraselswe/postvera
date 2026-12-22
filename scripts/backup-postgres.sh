#!/usr/bin/env bash
# Dump the Postvera database to backups/ with a SHA-256 checksum.
# Requires pg_dump (PostgreSQL client tools) and DATABASE_URL.
set -euo pipefail
: "${DATABASE_URL:?DATABASE_URL is required}"
mkdir -p backups
stamp="$(date -u +%Y%m%dT%H%M%SZ)"
file="backups/postvera-${stamp}.dump"
pg_dump "$DATABASE_URL" --format=custom --no-owner --file "$file"
if command -v sha256sum >/dev/null 2>&1; then
  sha256sum "$file" >"${file}.sha256"
elif command -v shasum >/dev/null 2>&1; then
  shasum -a 256 "$file" >"${file}.sha256"
fi
echo "Backup written: $file"
echo "Store it encrypted off-site; media in object storage needs its own backup."
echo "Test a restore quarterly (docs/runbooks/backup-restore.md)."
