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
| `AI_DEMO_MODE` | `true` en développement, `false` en production | réponses IA simulées pour qui n'a pas de clé ; `true` est refusé en production |
| `GEMINI_TEXT_MODEL` | Flash-Lite d'abord (voir `config.rs`) | modèles multimodaux (texte + audio), séparés par des virgules, dans l'ordre d'essai |
| `GEMINI_TTS_MODEL` | Flash-Lite TTS d'abord (voir `config.rs`) | modèles de synthèse vocale, même principe |
| `JOB_SEARCH_ACCESS` | `owner` | qui peut chercher des offres d'emploi : le premier compte, des adresses e-mail, `everyone` ou `off` ([guide](../docs/JOB_SEARCH_EXPLAINED.md)) |
| `JOB_SEARCH_DEMO` | `true` en développement, `false` en production | offres inventées, sans contacter le service ; `true` est refusé en production |
| `LA_BONNE_ALTERNANCE_KEY` | vide | clé de La bonne alternance, interrogée en plus pour une alternance ([pas à pas](../docs/DEPLOYMENT.md#la-bonne-alternance)) |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USERNAME`, `SMTP_PASSWORD` | – (port `465`) | compte de courrier des alertes par e-mail ; sans `SMTP_HOST`, elles ne sont pas proposées ([guide](../docs/JOB_SEARCH_EXPLAINED.md), section 7) |
| `MAIL_FROM` | `SMTP_USERNAME` | adresse d'où partent les e-mails |
| `PUSH_DEMO` | `true` en développement, `false` en production | notifications du téléphone acceptées sans rien envoyer ; `true` est refusé en production |
| `LINKEDIN_CLIENT_ID` / `_SECRET` / `_REDIRECT_URI` | vides | vide = LinkedIn désactivé ([guide](../docs/LINKEDIN_SETUP.md)) |

## Mode démo IA

Avec `AI_DEMO_MODE=true` (le défaut en développement), `GET /api/config` renvoie `"mock_mode": true` et un
utilisateur **sans clé** obtient des réponses simulées (`MockProvider`) : **déterministes, réalistes et en
français**. Le parcours complet (analyse d'offre, extraction STAR, simulation d'entretien, évaluation) reste
testable sans aucune clé. Un utilisateur qui a enregistré sa propre clé Gemini utilise toujours le vrai Gemini.
En production, le mode démo est refusé au démarrage.

## IA : une clé Gemini par utilisateur

Hublot n'héberge pas d'IA et n'a pas de clé à lui : chacun crée gratuitement sa clé dans Google AI Studio et
l'ajoute dans *Paramètres → Hublot AI* (ou à l'étape « Votre IA » de l'onboarding). Il n'y a pas de quota côté Hublot :
seules les limites de l'offre gratuite de Google s'appliquent, par clé.

| Situation | Fournisseur |
|---|---|
| `own_key` avec une clé enregistrée | Gemini avec la clé de l'utilisateur |
| `own_key` sans clé, `AI_DEMO_MODE=true` | mode démo (`MockProvider`) |
| `own_key` sans clé, `AI_DEMO_MODE=false` | aucun : `409 AI_NOT_CONFIGURED` (« Ajoutez votre clé Gemini… ») |
| `local` | refusé sur le web (`400 LOCAL_AI_DESKTOP_ONLY`), réservé à la future app desktop |

- La clé personnelle est **testée auprès de Google** avant d'être enregistrée, puis **chiffrée en AES-256-GCM**
  (nonce aléatoire, identifiant de l'utilisateur en données associées). Seuls ses 4 derniers caractères sont renvoyés.
- Chaque appel est personnalisé par un **contexte** (`hublot-core/src/ai/context.rs`) : profil, candidature et offre,
  8 histoires STAR les plus pertinentes, entretiens réels, axes d'amélioration, notes liées. **Les notes privées
  n'y entrent jamais**, ni les histoires STAR tirées d'une note devenue privée.
- Les prompts système sont des fichiers lisibles : `hublot-core/src/ai/prompts/fr/*.md` et `.../en/*.md`. Les données
  de l'utilisateur sont délimitées (`<<<USER_DATA>>>`) et le modèle a pour consigne d'ignorer toute instruction
  qu'elles contiennent (protection contre l'injection de prompt). Avant l'envoi, `sanitize` retire les caractères
  invisibles (texte caché, espaces de largeur nulle) et neutralise toute imitation des délimiteurs.
- Gemini est appelé en REST (`generateContent`) avec une sortie JSON structurée (`responseJsonSchema`), validée par
  serde, avec un seul nouvel essai avant `503 AI_PROVIDER_ERROR`. `GEMINI_TEXT_MODEL` et `GEMINI_TTS_MODEL` sont
  des listes ordonnées : un modèle saturé (`429`), introuvable, en panne ou trop lent passe la main au suivant et
  reste quelque temps « au repos » pour cette clé (`hublot-core/src/ai/routing.rs`).

## Simulations orales (cœur du produit)

1. **Création** (`POST /api/mock-interviews`) : un personnage selon le type (Claire, chargée de recrutement ; Thomas,
   lead développeur ; Nadia, responsable d'équipe ; Marc, manager ; Isabelle, DRH), le tour visé (prochain entretien
   réel prévu pour la candidature, sinon le dernier + 1) et la question 0, générée avec le contexte personnalisé puis lue par la voix Gemini
   du personnage (PCM 24 kHz emballé en WAV, encodé en base64).
2. **Réponse** (`POST /api/mock-interviews/{id}/answer`, multipart, limite 12 Mo) : WAV PCM 16 bits mono 16 kHz
   (sinon `415` ; au-delà de 10 Mio, l'envoi est lu jusqu'au bout puis refusé en `413`) ou texte. **Un seul
   appel** multimodal transcrit la réponse et produit la question suivante ; le recruteur peut relancer, mais le
   nombre de questions est respecté. Seule la transcription est stockée, **jamais l'audio**. Si la synthèse vocale
   échoue, `question_audio` vaut `null` et le navigateur lit la question. Avec des compétences visées
   (`focus_skills`), la majorité des questions portent sur elles, et chacune reçoit sa note à la fin.
3. **Fin** (`POST /api/mock-interviews/{id}/finish`) : évaluation selon la grille fixe du type ; le backend calcule
   lui-même le score global (moyenne des critères) et le verdict. Sans aucune réponse, la simulation est `abandoned`.

Le moteur est dans `hublot-core/src/interview/engine.rs` ; les prompts du recruteur et du jury dans
`hublot-core/src/ai/prompts/{fr,en}/interviewer.md` et `evaluate.md`.

## Compte, RGPD et LinkedIn

- `POST /api/auth/password` : le mot de passe actuel est exigé quand le compte en a un ; les autres sessions sont
  fermées. Un compte créé via LinkedIn peut définir son premier mot de passe avec `current_password: null`.
- `GET /api/account/export` : fichier `hublot-export.json` avec toutes les données de l'utilisateur, **sans** hash de
  mot de passe, clé IA ni clé d'agent.
- `DELETE /api/account` avec `{ "confirm": "SUPPRIMER" }` : suppression du compte et de toutes ses données (cascade).
- **LinkedIn** (OpenID Connect, scopes `openid profile email`) : désactivé tant que `LINKEDIN_CLIENT_ID` est vide
  (`404 LINKEDIN_DISABLED`). Guide de configuration : [`docs/LINKEDIN_SETUP.md`](../docs/LINKEDIN_SETUP.md).

Pour comprendre chaque fichier et préparer l'oral : [`docs/BACKEND_EXPLAINED.md`](../docs/BACKEND_EXPLAINED.md).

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
    │       ├── domain/       objets du contrat, saisies validées, énumérations
    │       ├── repo/         accès PostgreSQL, une fonction par requête
    │       ├── agents/       agents de la personne : accord, identité, outils
    │       ├── ai/           trait AiProvider, Gemini, mode démo, contexte, prompts
    │       ├── interview/    limites, personnages, notation et déroulé des simulations
    │       ├── excel/        fichier Excel à montrer à un conseiller
    │       ├── account.rs    export RGPD des données
    │       ├── auth.rs       Argon2id et jetons de session
    │       ├── crypto.rs     chiffrement AES-256-GCM des clés API
    │       ├── error.rs      CoreError : un code du contrat par variante
    │       └── messages.rs   textes français affichés à l'utilisateur
    └── hublot-api/       BINAIRE Axum : config, routes, extracteurs, conversion des erreurs
        ├── src/
        │   ├── main.rs       démarrage (config → base → migrations → serveur)
        │   ├── config.rs     lecture et validation des variables d'environnement
        │   ├── error.rs      CoreError → statut HTTP + JSON du contrat
        │   ├── gate.rs       file d'attente devant Argon2, les exports et la lecture d'un CV
        │   ├── mcp.rs        protocole MCP, parlé par les agents
        │   ├── upload.rs     lecture d'un fichier envoyé (réponse orale, CV)
        │   ├── state.rs      état partagé (pool, configuration, service IA)
        │   ├── extract.rs    extracteurs : session, JSON validé, paramètres, identifiant
        │   ├── session.rs    cookie de session hublot_session
        │   ├── linkedin.rs   client OpenID Connect de LinkedIn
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
| `applications` | candidatures (statut, dates de candidature et de relance, analyse IA en JSONB), et trois colonnes calculées pour les filtres (`search_text`, `score`, `offer_skills`) | `user_id` → `users` (cascade) |
| `saved_filters` | filtres de candidatures enregistrés sous un nom, unique par compte | `user_id` → `users` (cascade) |
| `offer_comparisons` | avis de Hublot sur deux candidatures, une ligne par paire (critères en JSONB) | `user_id` → `users`, `first_id` et `second_id` → `applications` (cascade) |
| `application_messages` | lettres, relances et remerciements, une ligne par version | `user_id` → `users` (cascade), `application_id` → `applications` (cascade) |
| `job_searches` | recherches d'offres enregistrées, dix au plus par compte : nom, critères, alerte, dernière date | `user_id` → `users` (cascade) |
| `job_offers` | offres trouvées, une seule fois par compte ; les écartées restent deux mois, sans leur texte, et celles qu'un agent a gardées aussi, avec | `user_id` → `users` (cascade) |
| `job_search_offers` | quelle recherche a trouvé quelle offre : lieu affiché, distance, exacte ou proche | `search_id` → `job_searches`, `offer_id` → `job_offers` (cascade) |
| `notifications` | ce que Hublot a à dire à la personne, effacé après deux mois ; ce qui en est déjà parti par e-mail ou sur un téléphone | `user_id` → `users` (cascade) |
| `email_alerts` | alertes par e-mail (1-1) : adresse confirmée, empreinte du code en attente, jour du dernier message | `user_id` → `users` (cascade) |
| `push_devices` | téléphones inscrits, dix au plus par compte : adresse et clés données par le navigateur | `user_id` → `users` (cascade) |
| `push_key` | clé qui signe les notifications du serveur, chiffrée (une seule ligne) | – |
| `agents` | agents reliés ou coupés : nom, site, droits ; dix au plus par compte | `user_id` → `users` (cascade) |
| `agent_secrets` | empreinte SHA-256 des clés d'accès, des codes et des jetons, avec leur fin | `agent_id` → `agents` (cascade) |
| `agent_visits` | vingt dernières visites de chaque agent : offres lues, mots laissés | `agent_id` → `agents` (cascade) |
| `agent_words` | mots laissés, un par agent et par sujet | `agent_id` → `agents`, `offer_id` → `job_offers`, `application_id` → `applications` (cascade) |
| `notes` | journal de bord (`is_private` : jamais envoyée à l'IA, tags `text[]`) | `user_id` → `users` (cascade), `application_id` → `applications` (mis à NULL) |
| `ai_settings` | fournisseur IA, clé personnelle chiffrée (nonce + texte chiffré), 4 derniers caractères | `user_id` → `users` (cascade) |
| `career_stories` | mémoire de carrière au format STAR | `user_id` → `users` (cascade), `source_note_id` → `notes` (mis à NULL) |
| `tracked_skills` | compétences dont la personne a choisi le statut, plan d'apprentissage en JSONB | `user_id` → `users` (cascade) |
| `certifications` | catalogue commun à tous : registre national et liste mondiale (`active` à faux quand une certification sort du registre) | – |
| `certification_sources` | date des données de chaque liste, prochaine visite au registre | – |
| `user_certifications` | certifications conseillées, prévues, obtenues ou écartées | `user_id` → `users` (cascade), `certification_id` → `certifications` |
| `certification_advice` | empreinte de ce qui a servi aux derniers conseils (1-1) | `user_id` → `users` (cascade) |
| `real_interviews` | entretiens réels déclarés (tour, questions posées, ressenti, issue) | `user_id` → `users` (cascade), `application_id` → `applications` (mis à NULL) |
| `mock_interviews` | simulations (type, difficulté, personnage, compétences visées, statut, évaluation en JSONB) | `user_id` → `users` (cascade), `application_id` → `applications` (mis à NULL) |
| `mock_interview_turns` | questions et transcriptions des réponses (jamais d'audio) | `interview_id` → `mock_interviews` (cascade) |

Les énumérations du contrat sont stockées en `text` avec une contrainte `CHECK` ; `updated_at` est mis à jour par l'application.

## Ce que prouvent les tests d'intégration

| Fichier | Vérifie |
|---|---|
| `tests/system.rs` | health (base disponible ou non), config, format d'erreur sur route inconnue |
| `tests/auth.rs` | inscription (cookie conforme), doublon d'e-mail, validation, connexion, même erreur pour e-mail inconnu et mot de passe faux, déconnexion (jeton révoqué), `401` sans session, `413` sur corps trop gros, `429` quand la file des mots de passe est pleine |
| `tests/profile.rs` | profil vide à l'inscription, remplacement complet, validation, nom affiché, onboarding |
| `tests/profile_import.rs` | CV lu puis proposé sans rien enregistrer, réponse de l'IA nettoyée et acceptée par `PUT /api/profile`, `422` sur `file`, `413` après lecture complète (vrai port TCP), `409` sans clé, `429` quand la file est pleine, isolation |
| `tests/applications.rs` | CRUD complet, PATCH partiel avec `null`, filtres, recherche, tris, pagination, notes détachées à la suppression |
| `tests/application_filters.rs` | chaque filtre et leurs combinaisons, recherche sans accents, tris, forme légère, total de chaque page, facettes, `422` sur le paramètre fautif, isolation |
| `tests/saved_filters.rs` | enregistrer, renommer, supprimer ; critères relus comme ceux de la liste ; 20 au plus, un par nom ; compte plein, export, suppression du compte, isolation |
| `tests/application_messages.rs` | écrire, corriger, supprimer ; ce que l'IA lit (rien de privé, le dernier entretien, la version précédente) ; réponse à trous redemandée une fois ; compte plein, export, suppression avec la candidature ou le compte, isolation, `409` sans clé |
| `tests/offer_reading.rs` | annonce collée lue sans rien enregistrer, texte refusé avant tout appel à l'IA, `409` sans clé ; candidatures semblables (forme exacte du contrat, isolation, cinq au plus) |
| `tests/offer_comparison.rs` | un avis par paire, dans les deux sens ; aucune préférence entre deux annonces jumelles ; périmé après une modification, même pendant l'appel ; ce que l'IA lit ; `422`, `404` et `409` sans rien enregistrer ; compte plein, export, suppression, isolation |
| `tests/job_search.rs` | dix recherches au plus, relancées seulement si leurs critères changent ; offre partagée gardée une fois, vue, écartée ou suivie partout ; panne sans perte, candidature créée une seule fois ; accès selon `JOB_SEARCH_ACCESS`, export, suppression, isolation, recherche d'avant la migration 0015 |
| `tests/job_alerts.rs` | un passage des alertes à l'heure choisie : offres nouvelles, offre ancienne qui prend une place libre, rien de neuf, panne, nuit, accès retiré, absence d'un mois ; notification remplacée ou lue, oubli après deux mois, isolation |
| `tests/towns.rs` | communes proposées à toute personne connectée, recherche enregistrée avant elles qui trouve la sienne au passage suivant, réponse incomplète qui ne retire aucune offre déjà trouvée, sans les laisser s'accumuler |
| `tests/alert_settings.rs` | code à six chiffres (trente minutes, cinq essais, trois par jour), panne du courrier, téléphone inscrit et joint, adresse inconnue refusée sans appel, clé de chiffrement changée, export, suppression, isolation |
| `tests/mcp.rs` | un agent sans accès apprend où le demander ; les deux générations du protocole ; offres lues sans être « vues » ; droits retirés ou donnés sur-le-champ, rien de privé ; mots bornés, offre gardée même perdue par la recherche, offre écartée ; isolation |
| `tests/agent_oauth.rs` | accord complet (fiche publiée ou enregistrement), refus, adresse de retour inconnue, code volé, rejoué ou expiré, renouvellement rejoué, deux échanges en même temps, même agent accepté deux fois |
| `tests/agents.rs` | clé montrée une fois et jamais gardée, coupure immédiate, dix agents au plus, visites, export sans clé, isolation |
| `tests/postman.rs` | un passage du facteur à l'heure choisie : rien de neuf, avant 8 h, deux fois le même jour, déjà lu, appareil disparu, panne puis retour, adresse sans accord, isolation ; de la recherche de fond au téléphone |
| `tests/notes.rs` | CRUD, valeurs par défaut, filtres, tri, lien interdit vers la candidature d'un autre utilisateur |
| `tests/certifications.rs` | recherche, conseils tirés du seul catalogue, choix définitifs, isolation, export et suppression, compte plein, `409` sans clé, mise à jour du registre tout ou rien |
| `tests/storage_limit.rs` | compte plein : `409` à la création et à l'ajout de texte, même avec des requêtes simultanées ; raccourcir, supprimer et exporter reste possible ; aucun appel à l'IA |
| `tests/dashboard.rs` | compteurs par statut, relances dues, notes de la semaine |
| `tests/priorities.rs` | forme exacte de chaque action, ce qui la fait disparaître (réponse reçue, message écrit, relance reportée, simulation terminée), profil vide, isolation |
| `tests/isolation.rs` | l'utilisateur B reçoit `404` sur toutes les données de A |
| `tests/persistence.rs` | données et session toujours là après fermeture du pool et reconstruction complète de l'application |
| `tests/ai_settings.rs` | `own_key` par défaut, `hublot` refusé, clé personnelle testée, chiffrée, jamais renvoyée ; clé refusée, IA locale refusée |
| `tests/ai_features.rs` | analyse d'offre, extraction STAR, `403 NOTE_PRIVATE`, CRUD de la mémoire de carrière (mode démo) |
| `tests/ai_access.rs` | `409 AI_NOT_CONFIGURED` sans clé, mode démo seulement sans clé, panne de Google sans rien enregistrer, table du quota supprimée |
| `tests/skills.rs` | suivi des compétences : statut déduit ou choisi, compétence acquise ajoutée au profil, annonce à relire après un changement, isolation, export et suppression |
| `tests/skills_ai.rs` | plan d'apprentissage : écrit, coché, refait ; ce que l'IA reçoit (jamais une note privée ni le nom), rien d'enregistré sans clé ou en cas d'échec |
| `tests/real_interviews.rs` | CRUD, entreprise recopiée depuis la candidature, validation, isolation, entretiens à venir |
| `tests/mock_interviews.rs` | parcours complet (réponse texte, réponse audio WAV générée dans le test, fin, score 0–100), `415`, `413` (y compris sur un vrai port TCP : l'envoi trop lourd est lu jusqu'au bout avant la réponse), `409`, index faux, abandon, tour visé, isolation, relance, voix WAV en base64 ou `null` |
| `tests/targeted_practice.rs` | simulation ciblée : questions qui nomment la compétence, note de chacune, résumé dans le suivi, validations, isolation, `409` sans clé, compétence oubliée par l'IA, export, et reprise d'une base remplie avant la migration |
| `tests/excel.rs` | fichier Excel relu avec un autre outil : contenu des cinq feuilles, vraies dates et liens intacts, rien d'une note privée ni de ce qui est écarté, compte vide, isolation, `401`, `429` |
| `tests/progress.rs` | progression vide, puis scores, moyennes par critère et tendance |
| `tests/search_review.rs` | bilan vide, puis taux d'entretien par source, contrat et compatibilité, groupe mis en avant, isolation |
| `tests/account.rs` | changement de mot de passe (ancien exigé, autres sessions fermées), export complet sans secret, suppression confirmée de toutes les données |
| `tests/linkedin.rs` | routes désactivées sans configuration, redirection avec `state` et `nonce`, création puis reconnexion, `state`/`nonce` invalides, annulation, adresse déjà utilisée jamais rattachée à la connexion, mode `link`, déliaison |

Tests unitaires de `hublot-core` : calcul du score et du verdict, en-tête WAV, chiffrement aller-retour,
constructeur de contexte (notes privées exclues, classement des histoires), délimiteurs anti-injection, évaluation
reconstruite par le backend, tendance, mode démo déterministe, validation des saisies, etc.
