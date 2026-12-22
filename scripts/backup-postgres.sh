#!/usr/bin/env bash
set -euo pipefail
: "${DATABASE_URL:?DATABASE_URL is required}"
mkdir -p backups
pg_dump "$DATABASE_URL" --format=custom --file "backups/postvera-$(date +%Y%m%d-%H%M%S).dump"
echo "Backup written to backups/. Store encrypted off-site; test restore quarterly."
