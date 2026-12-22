#!/bin/bash
# Tests of the API at a simulated instant (proposition 22 of 07/12/2026): the hours a working day never meets, such as
# the night from Sunday to Monday, the changes of hour, a Monday holiday, 31/12 or 29/02. Node and PostgreSQL read the
# same false clock, moved by the same offset: Node by libfaketime, PostgreSQL by scripts/horloge.c (compiled here with
# gcc), for libfaketime breaks its timeouts. Two keep the true one: Chromium, which crashes under libfaketime
# (scripts/nopreload.cjs), and Valkey, whose start in the background never returns under it; BullMQ hands it the hour of
# Node, and its delays are relative. The instant is in UTC, then come the arguments of vitest (`--project api` if none):
#
#   scripts/heures-simulees.sh '2026-12-13 23:30' --project api apps/api/src/modules/calls/calls.test.ts
#
# Services, thrown away at the end, on ports of their own: by default PostgreSQL 17 and Valkey 8.1 of `pnpm services`
# (Debian packages in a private folder: no root and no Docker, since this machine also runs production);
# HEURES_SIMULEES_SERVICES=docker takes the images of verifier.yml instead, with libfaketime (GitHub Actions).
set -euo pipefail
[ $# -ge 1 ] || { echo "Usage : $0 'AAAA-MM-JJ HH:MM' (UTC) [arguments de vitest…]" >&2; exit 2; }
instant=$1
shift
[ $# -gt 0 ] || set -- --project api
root="$(cd "$(dirname "$0")/.." && pwd)"
cd "$root"
mode="${HEURES_SIMULEES_SERVICES:-paquets}"
seconds=$(($(date -u -d "$instant" +%s) - $(date -u +%s)))
if [ "$seconds" -ge 0 ]; then offset="+$seconds"; else offset="$seconds"; fi
pg_port=55499
valkey_port=56499
# Thrown away with the services: it protects nothing, and is never written anywhere.
password="$(head -c 18 /dev/urandom | base64 | tr -dc 'A-Za-z0-9')"
work="$(mktemp -d)"
dev="${LEGAREC_DEV_HOME:-${XDG_DATA_HOME:-$HOME/.local/share}/legarec-dev}"
bin="$dev/debian/usr/lib/postgresql/17/bin"
libs="$dev/debian/usr/lib/x86_64-linux-gnu"

cleanup() {
  if [ "$mode" = docker ]; then
    docker rm --force legarec-heures-postgres legarec-heures-valkey > /dev/null 2>&1 || true
  else
    if [ -f "$work/postgres/postmaster.pid" ]; then LD_LIBRARY_PATH="$libs" "$bin/pg_ctl" -D "$work/postgres" -m fast -w stop > /dev/null 2>&1 || true; fi
    if [ -f "$work/valkey.pid" ]; then
      valkey_pid="$(cat "$work/valkey.pid")"
      kill "$valkey_pid" 2> /dev/null || true
      # Until it is gone (10 s at most): it writes its log as it stops, in the folder removed below.
      for _ in $(seq 100); do kill -0 "$valkey_pid" 2> /dev/null || break; sleep 0.1; done
    fi
  fi
  rm -rf "$work"
}
trap cleanup EXIT

# libfaketime: that of the system (GitHub Actions installs the package `faketime`), or else the Debian package,
# downloaded (apt-get checks it) and extracted in the private folder of `pnpm services`.
lib=/usr/lib/x86_64-linux-gnu/faketime/libfaketime.so.1
if [ ! -f "$lib" ]; then
  lib="$dev/faketime/usr/lib/x86_64-linux-gnu/faketime/libfaketime.so.1"
  if [ ! -f "$lib" ]; then
    mkdir -p "$dev/faketime/paquets"
    (cd "$dev/faketime/paquets" && apt-get download libfaketime > /dev/null)
    dpkg-deb -x "$(find "$dev/faketime/paquets" -name 'libfaketime_*.deb' | head -n 1)" "$dev/faketime"
  fi
fi
fake() { env LD_PRELOAD="$lib" FAKETIME="$offset" FAKETIME_DONT_FAKE_MONOTONIC=1 "$@"; }
command -v gcc > /dev/null || { echo 'gcc est nécessaire (scripts/horloge.c).' >&2; exit 1; }
gcc -shared -fPIC -O2 -Wall -Wextra -Werror "-DOFFSET=($seconds)" -o "$work/horloge.so" scripts/horloge.c

if [ "$mode" = docker ]; then
  # The images of verifier.yml, named by their digest. PostgreSQL with the false clock, for the server alone, as below:
  # initdb and the server of the first start, run by the entrypoint of the image, keep the true one. The entrypoint ends
  # by `exec postgres`, found first in /usr/local/bin.
  image() { sed -n "s|^ *image: \\($1:[^ ]*\\)\$|\\1|p" .github/workflows/verifier.yml | head -n 1; }
  postgres="$(image postgres)"
  valkey="$(image valkey/valkey)"
  [ -n "$postgres" ] && [ -n "$valkey" ] || { echo 'Images absentes de verifier.yml.' >&2; exit 1; }
  docker build --quiet --tag legarec-heures-postgres --file - "$work" > /dev/null << EOF
FROM $postgres
COPY --chmod=755 horloge.so /usr/local/lib/horloge.so
RUN printf '#!/bin/sh\\nexec env LD_PRELOAD=/usr/local/lib/horloge.so "/usr/lib/postgresql/\$PG_MAJOR/bin/postgres" "\$@"\\n' > /usr/local/bin/postgres && chmod 755 /usr/local/bin/postgres
EOF
  # Kept when it stops, for its log; removed at the end anyway.
  docker run --detach --name legarec-heures-postgres --env "POSTGRES_PASSWORD=$password" --publish "127.0.0.1:$pg_port:5432" \
    legarec-heures-postgres > /dev/null
  docker run --detach --rm --name legarec-heures-valkey --publish "127.0.0.1:$valkey_port:6379" "$valkey" valkey-server --save '' --databases 64 > /dev/null
  admin=postgres
  # Over TCP: the server the image starts for its own setup listens on its socket only.
  ready=false
  for _ in $(seq 90); do
    if docker exec legarec-heures-postgres pg_isready -h 127.0.0.1 -U postgres > /dev/null 2>&1; then ready=true && break; fi
    sleep 1
  done
  [ "$ready" = true ] || { docker logs --tail 40 legarec-heures-postgres >&2 || true; echo 'PostgreSQL ne répond pas.' >&2; exit 1; }
  now() { docker exec --env "PGPASSWORD=$password" legarec-heures-postgres psql -h 127.0.0.1 -U postgres -d postgres -Atc 'SELECT now()'; }
else
  node infra/dev/services.mjs install
  admin=legarec_admin
  printf '%s\n' "$password" > "$work/motdepasse"
  LD_LIBRARY_PATH="$libs" "$bin/initdb" -D "$work/postgres" -U "$admin" --auth=scram-sha-256 --pwfile="$work/motdepasse" \
    --encoding=UTF8 --locale=C.UTF-8 --locale-provider=icu --icu-locale=fr-FR > /dev/null
  rm "$work/motdepasse"
  printf "listen_addresses='127.0.0.1'\nport=%s\nunix_socket_directories=''\ntimezone='UTC'\nfsync=off\nsynchronous_commit=off\nfull_page_writes=off\nmax_connections=200\n" \
    "$pg_port" >> "$work/postgres/postgresql.auto.conf"
  LD_LIBRARY_PATH="$libs" LD_PRELOAD="$work/horloge.so" "$bin/pg_ctl" -D "$work/postgres" -w -l "$work/postgres.log" start > /dev/null
  LD_LIBRARY_PATH="$libs" "$dev/debian/usr/bin/valkey-server" --bind 127.0.0.1 --port "$valkey_port" --dir "$work" --save '' \
    --databases 64 --daemonize yes --pidfile "$work/valkey.pid" --logfile "$work/valkey.log"
  # Its number, for the end: never left running.
  for _ in $(seq 50); do [ -f "$work/valkey.pid" ] && break; sleep 0.1; done
  now() { PGPASSWORD="$password" LD_LIBRARY_PATH="$libs" "$bin/psql" -h 127.0.0.1 -p "$pg_port" -U "$admin" -d postgres -Atc 'SELECT now()'; }
fi

echo "Instant simulé : $(fake env TZ=Europe/Paris date '+%d/%m/%Y %H:%M (%a)') à Paris, $instant UTC ; PostgreSQL : $(now)"
fake env NODE_OPTIONS="${NODE_OPTIONS:-} --require $root/scripts/nopreload.cjs" \
  TEST_ADMIN_DATABASE_URL="postgresql://$admin:$password@127.0.0.1:$pg_port/postgres" \
  TEST_VALKEY_URL="redis://127.0.0.1:$valkey_port/0" \
  pnpm exec vitest run "$@"
