#!/usr/bin/env bash
# Signs the file of Google Play with the upload key of the firm, on the computer that holds this key: never in GitHub
# Actions, never on the server. The password is asked on the keyboard and is written nowhere.
# Usage: scripts/signer-android.sh legarec-play.aab /path/to/legarec-importation.jks
set -euo pipefail
file="${1:?fichier .aab attendu}"
key="${2:?clé .jks attendue}"
signed="${file%.aab}-signe.aab"
command -v jarsigner >/dev/null || { echo 'Java (JDK 17 ou plus) est nécessaire : jarsigner est absent.' >&2; exit 1; }
[ ! -e "$signed" ] || { echo "$signed existe déjà : le déplacer d'abord." >&2; exit 1; }
[ -t 0 ] && printf 'Mot de passe de la clé : ' >&2
IFS= read -rs LEGAREC_KEY_PASSWORD
export LEGAREC_KEY_PASSWORD
[ -t 0 ] && echo >&2
work="$(mktemp -d)"
trap 'rm -r "$work"' EXIT
cp "$file" "$work/app.aab"
# The public key of the trials, put there by the build: Google Play refuses it.
zip -q -d "$work/app.aab" 'META-INF/*.SF' 'META-INF/*.RSA' 'META-INF/MANIFEST.MF' || [ $? -eq 12 ]
jarsigner -keystore "$key" -storepass:env LEGAREC_KEY_PASSWORD -sigalg SHA256withRSA -digestalg SHA-256 "$work/app.aab" legarec >/dev/null
jarsigner -verify "$work/app.aab" | grep -q 'jar verified'
mv "$work/app.aab" "$signed"
echo "Signé : $signed"
