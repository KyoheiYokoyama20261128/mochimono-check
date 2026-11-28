#!/usr/bin/env bash
# Runs the pgTAP tests in supabase/tests on a throwaway plain PostgreSQL cluster, for environments
# without Docker. With Docker, use `npx supabase db start && npx supabase test db` instead.
#
# Requires: PostgreSQL 15+ server binaries, pgTAP for that version and pg_prove
#   (Debian/Ubuntu: apt-get install postgresql-16 postgresql-16-pgtap libtap-parser-sourcehandler-pgtap-perl)
#
# Usage: supabase/tests/local-shim/run.sh [test files...]   (default: all supabase/tests/*.test.sql)
# Env:   PG_BIN (default: newest /usr/lib/postgresql/*/bin), KEEP=1 to leave the cluster running.
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
supabase_dir="$(cd "$here/../.." && pwd)"

if [ -z "${PG_BIN:-}" ]; then
  PG_BIN="$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | sort -V | tail -n 1)"
fi
[ -x "$PG_BIN/initdb" ] || { echo "initdb not found (set PG_BIN)" >&2; exit 1; }
command -v pg_prove >/dev/null || { echo "pg_prove not found" >&2; exit 1; }

# initdb / postgres refuse to run as root: run the server as the `postgres` OS user in that case
as_server_user() {
  if [ "$(id -u)" = 0 ]; then runuser -u postgres -- "$@"; else "$@"; fi
}

work="$(mktemp -d /tmp/mochimono-pgtap.XXXXXX)"
chmod 755 "$work"
[ "$(id -u)" = 0 ] && chown postgres "$work"
data="$work/data"
port="${PGTAP_PORT:-55432}"

cleanup() {
  if [ "${KEEP:-0}" = 1 ]; then
    echo "cluster left running: psql -h $work -p $port -U postgres postgres"
    return
  fi
  as_server_user "$PG_BIN/pg_ctl" -D "$data" -m immediate stop >/dev/null 2>&1 || true
  rm -rf "$work"
}
trap cleanup EXIT

as_server_user "$PG_BIN/initdb" -D "$data" -U postgres -A trust -E UTF8 --locale=C.UTF-8 >/dev/null
as_server_user "$PG_BIN/pg_ctl" -D "$data" -l "$work/server.log" -w \
  -o "-k $work -p $port -c listen_addresses='' -c timezone=UTC -c wal_level=logical" start >/dev/null

export PGHOST="$work" PGPORT="$port" PGUSER=postgres PGDATABASE=postgres
psql_q() { psql -X -q -v ON_ERROR_STOP=1 "$@"; }

psql_q -v DBNAME=postgres -f "$here/shim.psql"
for f in "$supabase_dir"/migrations/*.sql; do
  echo "apply $(basename "$f")"
  psql_q -f "$f"
done

if [ "$#" -gt 0 ]; then
  tests=("$@")
else
  tests=("$supabase_dir"/tests/*.test.sql)
fi
pg_prove --failures "${tests[@]}"
