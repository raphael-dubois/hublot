#!/usr/bin/env bash
# .github/scripts/nginx-smoke.sh
#
# Démarre nginx avec la configuration du dépôt, devant une fausse API, puis
# vérifie les limites de débit de la connexion et de l'inscription. Construire
# l'image ne lit jamais frontend/nginx/default.conf : sans ce contrôle, une
# erreur n'apparaîtrait qu'en production, avec un conteneur `web` à l'arrêt.
#
# Variable facultative : NGINX_IMAGE (défaut : l'image de frontend/Dockerfile).
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
image="${NGINX_IMAGE:-$(sed -n 's/^FROM \(nginx[^ ]*\).*/\1/p' "$root/frontend/Dockerfile")}"
name="hublot-nginx-smoke-$$"
work="$(mktemp -d)"

cleanup() {
  docker rm -f "$name-api" "$name-web" > /dev/null 2>&1 || true
  docker network rm "$name" > /dev/null 2>&1 || true
  rm -rf "$work"
}
trap cleanup EXIT

# Fausse API : `200` à tout, sous le nom que nginx cherche sur le réseau Docker.
echo 'server { listen 8080; location / { return 200 "ok"; } }' > "$work/api.conf"
docker network create "$name" > /dev/null
docker run -d --name "$name-api" --network "$name" --network-alias hublot-api \
  -v "$work/api.conf:/etc/nginx/conf.d/default.conf:ro" "$image" > /dev/null
docker run -d --name "$name-web" --network "$name" -p 127.0.0.1::8080 \
  -v "$root/frontend/nginx/default.conf:/etc/nginx/conf.d/default.conf:ro" \
  -v "$root/frontend/nginx/security-headers.conf:/etc/nginx/snippets/security-headers.conf:ro" \
  "$image" > /dev/null

if ! base="http://$(docker port "$name-web" 8080/tcp)" \
  || ! curl -fsS -o /dev/null --retry 15 --retry-delay 1 --retry-all-errors "$base/healthz"; then
  echo "::error::nginx ne démarre pas avec frontend/nginx/default.conf" >&2
  docker logs "$name-web" >&2
  exit 1
fi

# statuses <méthode> <adresse du visiteur> <chemin> [nombre] : un statut par ligne.
statuses() {
  curl -s -o /dev/null -w '%{http_code}\n' -X "$1" -H "CF-Connecting-IP: $2" \
    "$base$3?n=[1-${4:-1}]"
}

# expect <description> <attendu> <obtenu>
expect() {
  if [ "$2" != "$3" ]; then
    echo "::error::$1 : attendu $2, obtenu $3" >&2
    exit 1
  fi
  echo "OK : $1 ($3)"
}

for path in /api/auth/login /api/auth/register; do
  results="$(statuses POST 203.0.113.7 "$path" 60)"
  accepted="$(grep -c '^200$' <<< "$results" || true)"
  # La première demande et la rafale de 40, plus celles permises entre-temps.
  if [ "$accepted" -lt 41 ] || [ "$accepted" -gt 50 ]; then
    echo "::error::$path : $accepted demandes acceptées sur 60, au lieu d'environ 41" >&2
    exit 1
  fi
  expect "$path, après la rafale" 429 "$(tail -n 1 <<< "$results")"
  expect "$path, autre visiteur" 200 "$(statuses POST 203.0.113.8 "$path")"
done

expect "l'erreur suit le format du contrat" RATE_LIMITED \
  "$(curl -s -X POST -H 'CF-Connecting-IP: 203.0.113.7' "$base/api/auth/login" \
    | sed -n 's/.*"code":"\([A-Z_]*\)".*/\1/p')"
expect "le visiteur limité reste connecté" 200 "$(statuses GET 203.0.113.7 /api/auth/me)"

statuses POST 2001:db8:1:2::1 /api/auth/login 60 > /dev/null
expect "même réseau IPv6, autre adresse" 429 \
  "$(statuses POST 2001:db8:1:2:a:b:c:d /api/auth/login)"
expect "réseau IPv6 voisin" 200 "$(statuses POST 2001:db8:1:3::1 /api/auth/login)"
