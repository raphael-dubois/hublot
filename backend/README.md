# Hublot : backend (Rust · Axum · PostgreSQL)

API HTTP de Hublot. Elle implémente exactement le contrat [`docs/API_CONTRACT.md`](../docs/API_CONTRACT.md).
Explications détaillées, fichier par fichier : [`docs/BACKEND_EXPLAINED.md`](../docs/BACKEND_EXPLAINED.md).

## Prérequis

| Outil | Version | Rôle |
|---|---|---|
| Docker + Docker Compose | récent | base PostgreSQL (et, au choix, l'API elle-même) |
| Rust (rustup) | stable ≥ 1.85 (édition 2024) | compiler et lancer l'API |
| Windows uniquement | « Build Tools for Visual Studio », charge de travail C++ | éditeur de liens MSVC exigé par Rust |

> **Windows et Git Bash :** Git Bash fournit sa propre commande `link.exe` qui masque celle de Visual Studio.
> Lancez `cargo` depuis PowerShell (ou l'invite « Developer PowerShell »), pas depuis Git Bash.

## Lancement (identique au contrat, section 0)

Depuis la racine du dépôt :

```bash
# 1. Base de données
docker compose up -d db

# 2. Backend (les migrations s'appliquent automatiquement au démarrage)
cp backend/.env.example backend/.env
cd backend && cargo run -p hublot-api
```

L'API écoute sur `http://localhost:8080`. Vérification rapide :

```bash
curl http://localhost:8080/api/health   # {"status":"ok","database":"ok"}
curl http://localhost:8080/api/config
```

### Sans installer Rust : tout dans Docker

```bash
docker compose --profile full up --build
```

Ce profil compile l'API dans une image (`backend/Dockerfile`, build multi-étapes) et la lance à côté de la base.
Le fichier `backend/.env` est lu s'il existe (clé Gemini, LinkedIn…), mais il n'est pas obligatoire.

## Variables d'environnement

Toutes sont documentées dans [`.env.example`](.env.example). Une variable vide vaut « absente ».

| Variable | Défaut | Rôle |
|---|---|---|
| `APP_ENV` | `development` | `production` active les cookies `Secure` et rend `ENCRYPTION_KEY` obligatoire |
| `API_HOST` / `API_PORT` | `127.0.0.1` / `8080` | adresse d'écoute |
| `DATABASE_URL` | – (obligatoire) | `postgres://hublot:hublot@localhost:5433/hublot` en local |
| `FRONTEND_URL` | `http://localhost:5173` | origine autorisée par CORS, cible des redirections LinkedIn |
| `SESSION_TTL_DAYS` | `30` | durée de vie d'une session |
| `ENCRYPTION_KEY` | vide | 32 octets en base64 (`openssl rand -base64 32`) pour chiffrer les clés API personnelles |
| `GEMINI_API_KEY` | vide | vide = **mode démo IA** |
| `GEMINI_TEXT_MODEL` | `gemini-3.8-flash` | modèle Flash multimodal (texte + audio) |
| `GEMINI_TTS_MODEL` | `gemini-3.8-flash-tts` | modèle de synthèse vocale |
| `AI_DAILY_QUOTA` | `30` | appels IA par utilisateur et par jour avec la clé Hublot |
| `LINKEDIN_CLIENT_ID` / `_SECRET` / `_REDIRECT_URI` | vides | vide = LinkedIn désactivé ([guide](../docs/LINKEDIN_SETUP.md)) |

## Mode démo IA

Sans `GEMINI_API_KEY`, `GET /api/config` renvoie `"mock_mode": true` et toutes les routes IA utilisent un
fournisseur simulé (`MockProvider`) : réponses **déterministes, réalistes et en français**. Le parcours complet
(analyse d'offre, extraction STAR, simulation d'entretien, évaluation) reste testable sans aucune clé.
Seule exception : un utilisateur qui a enregistré sa propre clé Gemini utilise toujours le vrai Gemini.

## Tests

Les tests d'intégration ont besoin de PostgreSQL : chaque test crée sa propre base temporaire
(`#[sqlx::test]`) à partir de `DATABASE_URL`, lue dans `backend/.env`.

```bash
docker compose up -d db
cd backend
cargo fmt --all --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace
```

La CI ([`.github/workflows/backend.yml`](../.github/workflows/backend.yml)) exécute les mêmes commandes
à chaque push ou PR qui touche `backend/`.

## Persistance des données

Les données vivent dans le volume Docker nommé `hublot_pgdata` :

```bash
docker compose down      # arrête la base : les données sont CONSERVÉES
docker compose up -d db  # redémarre : les comptes, candidatures, notes… sont toujours là
docker compose down -v   # SEULE commande qui efface les données (supprime le volume)
```

## Architecture

```
backend/
├── Cargo.toml            workspace (versions des dépendances centralisées)
├── .env.example          variables commentées
├── Dockerfile            image de l'API (build multi-étapes)
├── migrations/           schéma SQL, appliqué au démarrage (sqlx::migrate!)
└── crates/
    ├── hublot-core/      BIBLIOTHÈQUE métier, sans Axum (réutilisable par la future app desktop Tauri)
    │   └── src/
    │       ├── error.rs      CoreError : un code du contrat par variante
    │       ├── messages.rs   textes français affichés à l'utilisateur
    │       ├── interview/    limites, personnages, notation et déroulé des simulations
    │       └── repo/         accès PostgreSQL, une fonction par requête
    └── hublot-api/       BINAIRE Axum : config, routes, extracteurs, conversion des erreurs
        ├── src/
        │   ├── main.rs       démarrage (config → base → migrations → serveur)
        │   ├── config.rs     lecture et validation des variables d'environnement
        │   ├── error.rs      CoreError → statut HTTP + JSON du contrat
        │   ├── state.rs      état partagé (pool, configuration)
        │   ├── startup.rs    connexion à la base avec nouvelles tentatives, migrations
        │   └── routes/       un fichier par groupe de routes du contrat
        └── tests/            tests d'intégration HTTP (base temporaire par test)
```

## Schéma de la base

| Table | Contenu | Relations |
|---|---|---|
| `users` | comptes (e-mail unique, hash Argon2id facultatif, `linkedin_sub` unique) | – |
| `sessions` | hash SHA-256 du jeton de session, expiration | `user_id` → `users` (cascade) |
| `profiles` | profil professionnel (1-1), JSONB pour expériences / formations / emploi actuel | `user_id` → `users` (cascade) |
