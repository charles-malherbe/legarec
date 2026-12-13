#!/bin/sh
# Copies the certificate of ftp.legarec.fr, obtained and renewed by Caddy, to vsftpd, and restarts vsftpd when it changed
# (13/12/2026). Installed as /usr/local/sbin/legarec-ftp-certificat, run each night by /etc/cron.d/legarec-ftp-certificat.
set -eu
FOLDER=/var/lib/docker/volumes/legarec-app_caddy-data/_data/caddy/certificates
CERT=/etc/ssl/certs/vsftpd-legarec.pem
KEY=/etc/ssl/private/vsftpd-legarec.key

found=$(find "$FOLDER" -type f -name 'ftp.legarec.fr.crt' -printf '%T@ %p\n' 2>/dev/null | sort -rn | head -1 | cut -d' ' -f2-)
[ -n "$found" ] || { echo 'ftp.legarec.fr: no certificate from Caddy yet' >&2; exit 1; }
key="${found%.crt}.key"
[ -f "$key" ] || { echo 'ftp.legarec.fr: certificate without its key' >&2; exit 1; }
# The certificate and its key must belong together, or vsftpd would not start.
[ "$(openssl x509 -noout -pubkey -in "$found" | openssl sha256)" = "$(openssl pkey -pubout -in "$key" | openssl sha256)" ] || {
  echo 'ftp.legarec.fr: key does not match' >&2
  exit 1
}
if cmp -s "$found" "$CERT" && cmp -s "$key" "$KEY"; then exit 0; fi
install -o root -g root -m 644 "$found" "$CERT"
install -o root -g root -m 600 "$key" "$KEY"
systemctl restart vsftpd
echo 'ftp.legarec.fr: certificate renewed for vsftpd'
