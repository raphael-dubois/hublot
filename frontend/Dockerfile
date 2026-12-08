# Image Docker du frontend Hublot, construite en deux étapes :
# 1. « build » : compile la SPA avec Vite (Node LTS), sans les mocks MSW ;
# 2. « runtime » : nginx sans droits root qui sert les fichiers et relaie
#    /api vers l'API, pour que le navigateur ne voie qu'une seule origine.
# Utilisée par deploy/docker-compose.yml (production, derrière cloudflared)
# et par le profil `full` de docker-compose.yml.

FROM node:24-alpine AS build
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

COPY . .
# Le build de production n'embarque pas l'API simulée (ni son service worker).
# Les source maps ne sont pas publiées : le dépôt est privé.
ENV VITE_USE_MOCKS=false
RUN npm run build \
    && rm -f dist/mockServiceWorker.js \
    && find dist -name '*.map' -delete

FROM nginxinc/nginx-unprivileged:stable-alpine AS runtime

COPY nginx/security-headers.conf /etc/nginx/snippets/security-headers.conf
COPY nginx/default.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html

# nginx-unprivileged écoute sur 8080 avec l'utilisateur `nginx` (uid 101).
EXPOSE 8080
