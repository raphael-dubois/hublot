# Image Docker de l'API Hublot, construite en deux étapes (amd64 et arm64) :
# 1. « builder » : compile le binaire en mode release avec la chaîne Rust officielle ;
# 2. « runtime » : image Debian minimale qui ne contient que le binaire.
# Utilisée par `docker compose --profile full up` (docker-compose.yml) et en
# production sur Raspberry Pi / serveur Debian par deploy/docker-compose.yml.

FROM rust:1-trixie AS builder
WORKDIR /app

# Les migrations sont embarquées dans le binaire par `sqlx::migrate!` :
# elles doivent être présentes au moment de la compilation.
COPY Cargo.toml Cargo.lock ./
COPY crates ./crates
COPY migrations ./migrations

RUN cargo build --release --locked -p hublot-api

FROM debian:trixie-slim AS runtime

# Certificats racine : nécessaires pour appeler Gemini et LinkedIn en HTTPS.
# curl : sonde de santé du conteneur (`GET /api/health`, voir les fichiers compose).
# Les versions exactes des paquets Debian suivent les correctifs de sécurité de trixie-slim.
# hadolint ignore=DL3008
RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates curl \
    && rm -rf /var/lib/apt/lists/* \
    && useradd --system --uid 10001 --no-create-home hublot

COPY --from=builder /app/target/release/hublot-api /usr/local/bin/hublot-api

# UID numérique explicite (hadolint DL3066) : vérifiable par l'hôte sans lire /etc/passwd.
USER 10001
# MALLOC_MMAP_THRESHOLD_ (octets) : au-delà de cette taille, un bloc de mémoire
# est rendu au système dès qu'il ne sert plus. Sans ce réglage, la bibliothèque C
# garde pour elle la place des réponses orales, longtemps après une séance.
ENV API_HOST=0.0.0.0 \
    API_PORT=8080 \
    MALLOC_MMAP_THRESHOLD_=131072
EXPOSE 8080

CMD ["hublot-api"]
