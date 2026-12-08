#!/usr/bin/env bash
# Copy the local Docker database (schema + data) to the production database.
#
# Why copy instead of re-scraping production: a scrape costs API credit and time,
# and the local database also holds manual cleanups that a re-scrape would undo.
#
# Usage (from the repo root):  pnpm db:copy-to-prod        # asks for confirmation
#                              pnpm db:copy-to-prod --yes  # no prompt
#
# Needs PROD_DIRECT_URL in the root .env: the Supabase *session pooler* URL
# (port 5432). The transaction pooler (6543) can't run migrations or a restore.
set -euo pipefail

cd "$(dirname "$0")/.."

PROD_DIRECT_URL="$(grep -E '^PROD_DIRECT_URL=' .env | head -1 | cut -d= -f2- | sed -E 's/^"(.*)"$/\1/')"
if [[ -z "$PROD_DIRECT_URL" ]]; then
  echo "PROD_DIRECT_URL is not set in .env (Supabase session pooler URL, port 5432)." >&2
  exit 1
fi
if [[ "$PROD_DIRECT_URL" == *localhost* || "$PROD_DIRECT_URL" == *127.0.0.1* ]]; then
  echo "PROD_DIRECT_URL points at localhost; refusing to treat it as production." >&2
  exit 1
fi

local_psql() { docker compose exec -T postgres psql -U postgres -d glutenfreedb -At "$@"; }
# psql/pg_dump run inside the Postgres container, so nothing needs installing locally.
prod_psql() { docker compose exec -T postgres psql "$PROD_DIRECT_URL" -At "$@"; }

if [[ "${1:-}" != "--yes" ]]; then
  read -r -p "This REPLACES all data in the production database. Type 'yes' to continue: " answer
  [[ "$answer" == "yes" ]] || { echo "Cancelled."; exit 1; }
fi

echo "1/3 Applying migrations to production..."
DATABASE_URL="$PROD_DIRECT_URL" DIRECT_URL="$PROD_DIRECT_URL" \
  pnpm --silent --filter @gluten-free/db exec prisma migrate deploy

# Every app table: Prisma's own migration history is managed by migrate deploy.
TABLES="$(local_psql -c "select string_agg(format('%I', tablename), ', ') from pg_tables
  where schemaname = 'public' and tablename <> '_prisma_migrations';")"

echo "2/3 Copying data (single transaction; on any error production is left unchanged)..."
{
  echo "TRUNCATE ${TABLES} RESTART IDENTITY CASCADE;"
  docker compose exec -T postgres pg_dump -U postgres -d glutenfreedb \
    --data-only --no-owner --no-privileges --exclude-table=_prisma_migrations
} | prod_psql -q -v ON_ERROR_STOP=1 --single-transaction >/dev/null

echo "3/3 Row counts (local | production):"
COUNT_SQL="select tablename, (xpath('/row/c/text()', query_to_xml(format('select count(*) as c from %I', tablename), false, true, '')))[1]::text
  from pg_tables where schemaname = 'public' and tablename <> '_prisma_migrations' order by 1;"
paste -d'|' <(local_psql -c "$COUNT_SQL") <(prod_psql -c "$COUNT_SQL" | cut -d'|' -f2) | column -t -s'|'
