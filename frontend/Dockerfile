# Image Docker du frontend Hublot, construite en deux étapes :
# 1. « build » : compile la SPA avec Vite sur l'architecture hôte du runner
#    ($BUILDPLATFORM, sans émulation QEMU), sans les mocks MSW, et génère
#    version.json ;
# 2. « runtime » : nginx sans droits root (multi-architecture amd64 + arm64)
#    qui sert les fichiers et relaie /api vers l'API.
# Utilisée en production par Portainer (deploy/docker-compose.yml) et en local
# par le profil `full` de docker-compose.yml.

# hadolint ignore=DL3029
FROM --platform=$BUILDPLATFORM node:24-alpine AS build
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

COPY . .

ARG GIT_SHA=dev
ARG IMAGE_TAG=dev

# Le build de production n'embarque pas l'API simulée (ni son service worker).
# Les source maps sont retirées pour alléger l'image de production.
ENV VITE_USE_MOCKS=false
RUN npm run build \
    && rm -f dist/mockServiceWorker.js \
    && find dist -name '*.map' -delete \
    && printf '{"version":"%s","commit":"%s"}\n' "$IMAGE_TAG" "$GIT_SHA" > dist/version.json

FROM nginxinc/nginx-unprivileged:stable-alpine AS runtime

COPY nginx/security-headers.conf /etc/nginx/snippets/security-headers.conf
COPY nginx/default.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html

# nginx-unprivileged écoute sur 8080 avec l'utilisateur `nginx` (uid 101).
EXPOSE 8080
