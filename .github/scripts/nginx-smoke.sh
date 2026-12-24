#!/usr/bin/env bash
# .github/scripts/nginx-smoke.sh
#
# Démarre nginx avec la configuration du dépôt, devant une fausse API, puis
# vérifie les limites de débit de la connexion et de l'inscription, et l'envoi
# d'une réponse orale. Construire l'image ne lit jamais
# frontend/nginx/default.conf : sans ce contrôle, une erreur n'apparaîtrait
# qu'en production, avec un conteneur `web` à l'arrêt.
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

# Fausse API, sous le nom que nginx cherche sur le réseau Docker : `200` à tout,
# sauf à la session sans cookie (`401`). Comme la vraie, elle lit toute la
# réponse orale avant de répondre : le second serveur n'est joint qu'ensuite.
cat > "$work/api.conf" << 'EOF'
server {
  listen 8080;
  client_max_body_size 20m;
  location / { return 200 "ok"; }
  location = /api/auth/me {
    if ($http_cookie = "") { return 401; }
    return 200 "ok";
  }
  location /api/mock-interviews/ { proxy_pass http://127.0.0.1:8081; }
}
server {
  listen 8081;
  client_max_body_size 20m;
  location / { return 200 "ok"; }
}
EOF
docker network create "$name" > /dev/null
docker run -d --name "$name-api" --network "$name" --network-alias hublot-api \
  -v "$work/api.conf:/etc/nginx/conf.d/default.conf:ro" "$image" > /dev/null
# Système de fichiers en lecture seule, comme en production, et un /tmp plus
# petit que la réponse orale envoyée plus bas : la garder échouerait.
docker run -d --name "$name-web" --network "$name" -p 127.0.0.1::8080 \
  --read-only --tmpfs /tmp:size=1m \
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
expect "le visiteur limité garde l'accès au reste" 200 "$(statuses GET 203.0.113.7 /api/dashboard)"

statuses POST 2001:db8:1:2::1 /api/auth/login 60 > /dev/null
expect "même réseau IPv6, autre adresse" 429 \
  "$(statuses POST 2001:db8:1:2:a:b:c:d /api/auth/login)"
expect "réseau IPv6 voisin" 200 "$(statuses POST 2001:db8:1:3::1 /api/auth/login)"

# answer [option curl...] : envoie une réponse orale de 5 Mo, affiche le corps
# reçu puis son statut.
head -c 5000000 /dev/zero > "$work/answer.wav"
answer() {
  curl -s -m 30 -w ' %{http_code}' -F index=0 -F "audio=@$work/answer.wav;type=audio/wav" \
    "$@" "$base/api/mock-interviews/0/answer"
}
# answers_received : nombre de réponses orales arrivées jusqu'à l'API.
answers_received() {
  docker logs "$name-api" 2> /dev/null | grep -c 'POST /api/mock-interviews/0/answer' || true
}
# error_code <réponse> : le code d'erreur du contrat.
error_code() {
  sed -n 's/.*"code":"\([A-Z_]*\)".*/\1/p' <<< "$1"
}

refused="$(answer)"
expect "réponse orale sans session" 401 "${refused##* }"
expect "ce refus suit le format du contrat" UNAUTHENTICATED "$(error_code "$refused")"
expect "l'API n'a rien reçu" 0 "$(answers_received)"

accepted="$(answer -H 'Cookie: hublot_session=smoke')"
expect "réponse orale transmise sans être gardée" 200 "${accepted##* }"
expect "adresse interne invisible des visiteurs" 404 "$(statuses GET 203.0.113.9 /_session)"

docker stop -t 1 "$name-api" > /dev/null
unavailable="$(answer -H 'Cookie: hublot_session=smoke')"
expect "réponse orale quand l'API est arrêtée" 503 "${unavailable##* }"
expect "cette erreur suit le format du contrat" INTERNAL "$(error_code "$unavailable")"
