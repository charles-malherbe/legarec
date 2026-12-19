#!/bin/bash
# What must be true of the enrichment service once deployed, seen from three places. Changes nothing, sends no e-mail.
#   infra/enrichissement/verifier.sh cabinet    from an authorised address (the office): certificate, health, keys, documentation
#   infra/enrichissement/verifier.sh dehors     from any other address (a phone, Wi-Fi off): refused, the rest of the API open
#   sudo infra/enrichissement/verifier.sh serveur    on the server: container, port, backup, SMTP identity
# In `cabinet`, a key may be given when asked (nothing is shown, nor put on a command line); without it, one check is skipped.
set -uo pipefail
host="${ENRICHMENT_HOST:-api.legarec.fr}"
failed=0
ok() { echo "ok      $1"; }
ko() { echo "ÉCHEC   $1"; failed=1; }
skip() { echo "ignoré  $1"; }
# curl checks the certificate by itself, and says 000 when it is wrong.
status() { curl --silent --max-time 20 --output /dev/null --write-out '%{http_code}' "$@"; }
expect() { # what, expected, then the options of curl
  local what="$1" wanted="$2" got
  shift 2
  got="$(status "$@")"
  if [ "$got" = "$wanted" ]; then ok "$what ($got)"; else ko "$what : $got au lieu de $wanted"; fi
}
closed() { # address
  if timeout 5 bash -c "exec 3<>/dev/tcp/$1/3100" 2>/dev/null; then ko "port 3100 joignable sur $1"; else ok "port 3100 injoignable sur $1"; fi
}

case "${1:-}" in
  cabinet)
    expect 'certificat valide et service en marche' 200 "https://$host/v1/health"
    expect 'sans clé : refusé' 401 "https://$host/v1/enrich" --request POST --header 'Content-Type: application/json' --data '{}'
    expect 'fausse clé : refusée' 401 "https://$host/v1/enrich" --request POST --header 'Content-Type: application/json' --header 'Authorization: Bearer lgr_fausse' --data '{}'
    expect 'documentation fermée' 404 "https://$host/v1/openapi.json"
    expect 'application principale intacte' 200 "https://$host/health"
    closed "$host"
    key=''
    if [ -t 0 ]; then read -rsp "Clé d'API (Entrée pour passer) : " key; echo; fi
    if [ -n "$key" ]; then
      # By the standard input: a key on a command line is seen by the whole machine.
      authorised() { printf 'header = "Authorization: Bearer %s"\n' "$key" | status --config - "$@"; }
      got="$(authorised "https://$host/v1/verify" --request POST --header 'Content-Type: application/json' --data '{"email":"sans-arobase"}')"
      if [ "$got" = 200 ]; then ok "avec la clé : répond ($got)"; else ko "avec la clé : $got au lieu de 200"; fi
    else
      skip 'réponse avec une clé : aucune clé donnée'
    fi
    ;;
  dehors)
    expect 'adresse non autorisée : refusée' 403 "https://$host/v1/health"
    expect 'adresse prétendue autorisée : refusée' 403 "https://$host/v1/health" --header 'X-Forwarded-For: 127.0.0.1'
    expect 'application principale ouverte' 200 "https://$host/health"
    closed "$host"
    ;;
  serveur)
    [ "$(id -u)" = 0 ] || { echo 'À lancer par root (sudo).' >&2; exit 2; }
    cd "$(dirname "$0")/../.." || exit 2
    compose() { docker compose --file docker-compose.yml --env-file /etc/legarec/version.env "$@"; }
    run() { compose exec --no-TTY enrichissement node --env-file=/run/secrets/enrichissement dist/cli.js "$@"; }
    id="$(compose ps --quiet enrichissement 2>/dev/null)"
    [ -n "$id" ] || { ko 'conteneur absent'; exit 1; }
    if [ "$(docker inspect --format '{{.State.Health.Status}}' "$id")" = healthy ]; then ok 'conteneur en bonne santé'; else ko 'conteneur en mauvaise santé'; fi
    if [ -z "$(docker port "$id")" ]; then ok 'aucun port publié'; else ko 'un port est publié'; fi
    closed 127.0.0.1
    last="$(run backup list)"; last="${last%%$'\n'*}"
    if [ -n "$last" ] && [ "$(date -u -d '26 hours ago' +%Y%m%d%H%M%S)" -lt "$(tr -cd 0-9 <<< "$last")" ]; then ok "sauvegarde de moins de 26 heures ($last)"; else ko "pas de sauvegarde récente (${last:-aucune})"; fi
    if grep -qxE 'ENRICHMENT_SMTP_CHECK=(true|1)' /etc/legarec/enrichissement.env; then
      if run smtp check; then ok 'identité SMTP cohérente'; else ko 'identité SMTP incohérente : la sonde reste coupée'; fi
    else
      skip 'identité SMTP : sonde coupée (ENRICHMENT_SMTP_CHECK)'
    fi
    ;;
  *)
    echo "Utilisation : $0 cabinet | dehors | serveur" >&2
    exit 2
    ;;
esac
[ "$failed" = 0 ] && echo 'Tout est bon.'
exit "$failed"
