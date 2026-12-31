<p align="center">
  <img src="assets/logo.png" width="128" height="128" alt="Logo de Hublot : un hublot où le soleil se lève sur l'horizon">
</p>

<h1 align="center">Hublot</h1>

<p align="center"><em>Toutes vos opportunités, une seule fenêtre.</em></p>

Hublot accompagne votre vie professionnelle, quel que soit votre contrat (CDI, CDD, stage, alternance, freelance), à chaque étape :

1. **Chercher** : la page *Offres* réunit les annonces de plusieurs sites autour de votre ville et surligne vos compétences dans chacune. Gardez jusqu'à dix recherches : Hublot les relance deux fois par jour et vous prévient, dans l'application, par e-mail ou sur votre téléphone. Suivez vos candidatures sur un tableau, du premier repérage à la réponse. Collez une annonce trouvée ailleurs : Hublot remplit la fiche et la compare à votre profil (score de compatibilité, forces, manques, questions probables, conseils). Filtrez vos candidatures, comparez deux offres côte à côte, faites écrire une lettre, une relance ou un remerciement, et voyez lesquelles obtiennent un entretien.
2. **Décrocher** : entraînez-vous à l'oral face à un recruteur IA (RH, technique, mixte). Il vous pose ses questions à voix haute, vous répondez au micro, puis il vous note critère par critère, avec une réponse suggérée pour chaque question. Vous pouvez viser les compétences qui vous manquent, et déclarer vos vrais entretiens pour que la simulation suivante vise le bon tour.
3. **Progresser** : la page *Compétences* relève ce que vos annonces demandent et ce que vous avez déjà. Hublot propose un plan pour chaque compétence à développer, et des certifications réelles, tirées du répertoire officiel de France compétences. Un fichier Excel réunit le tout, à montrer à un conseiller.
4. **Évoluer** : en poste, notez vos réussites dans le journal de bord. Hublot en tire des réalisations au format STAR (la *mémoire de carrière*), réutilisées pour l'entretien annuel ou une négociation de salaire. Une note marquée privée n'est **jamais** envoyée à l'IA.

L'expérience est personnalisée : votre CV remplit votre profil, le tableau de bord s'ouvre sur trois priorités au plus et change selon votre situation (en recherche, en études, en poste, en reconversion), le recruteur connaît votre cap et vos expériences, et votre progression est suivie d'un entretien à l'autre.

Hublot AI travaille sans qu'on le lui demande : une annonce ajoutée est lue et comparée à votre profil aussitôt. *Paramètres → Hublot AI* permet de couper cet automatisme.

La recherche d'offres passe par [freehire](https://freehire.me), gratuit pour sa propre recherche : elle est réservée à la personne qui installe Hublot, sauf réglage contraire ([explications](docs/JOB_SEARCH_EXPLAINED.md)). Pour une alternance, elle peut aussi interroger La bonne alternance, le service public, avec une clé gratuite.

Hublot suit le thème clair ou sombre de votre appareil ; *Paramètres → Apparence* permet de choisir l'un ou l'autre. Le thème sombre, « Pleine mer », est décrit dans [`frontend/DESIGN.md`](frontend/DESIGN.md).

| Tableau de bord | Salle d'entretien |
|---|---|
| ![Tableau de bord personnalisé](assets/screenshot-dashboard.png) | ![Salle d'entretien orale, en mode nuit](assets/screenshot-interview-room.png) |
| **Bilan d'un entretien** | **Candidatures en kanban** |
| ![Résultats d'un entretien simulé](assets/screenshot-interview-results.png) | ![Kanban des candidatures](assets/screenshot-applications.png) |
| **Compétences à développer** | **Comparaison de deux annonces** |
| ![Compétences demandées par les annonces, la plus utile à travailler en tête](assets/screenshot-skills.png) | ![Deux annonces côte à côte, avec l'avis de Hublot AI](assets/screenshot-comparison.png) |
| **Thème sombre « Pleine mer »** | **Paramètres** |
| ![Tableau de bord en thème sombre](assets/screenshot-dashboard-dark.png) | ![Paramètres du compte, avec la section Apparence dans la navigation](assets/screenshot-settings.png) |
| **Offres d'emploi** | |
| ![Offres trouvées, et une annonce où les compétences du profil sont surlignées](assets/screenshot-offers.png) | |

## Installation et lancement

### Prérequis

| Outil | Version | Pour |
|---|---|---|
| Docker et Docker Compose | récent | la base PostgreSQL (et, au choix, l'API) |
| Rust | stable (≥ 1.85) | compiler et lancer l'API |
| Node.js | LTS (≥ 22.22) | le frontend |

### Lancement (identique au contrat, section 0)

Depuis la racine du dépôt :

```bash
# 1. Base de données
docker compose up -d db

# 2. Backend (les migrations s'appliquent automatiquement au démarrage)
cp backend/.env.example backend/.env
cd backend && cargo run -p hublot-api

# 3. Frontend (autre terminal, depuis la racine du dépôt)
cd frontend && cp .env.example .env && npm install && npm run dev
# → ouvrir http://localhost:5173
```

- **Mode démo IA** : en développement (`AI_DEMO_MODE=true` par défaut), un utilisateur sans clé obtient des analyses, des questions et des évaluations simulées de façon déterministe, et tout le parcours reste utilisable. Un bandeau « Mode démo IA » le rappelle dans l'interface. Ce mode est refusé en production.
- **Avec une vraie IA** : Hublot n'héberge pas d'IA. Chacun crée gratuitement sa clé Gemini dans Google AI Studio et l'ajoute dans *Paramètres → Hublot AI*, guidé pas à pas.

### Sans installer Rust ni Node : tout dans Docker

```bash
docker compose --profile full up --build
```

Ce profil lance PostgreSQL, l'API compilée dans une image (`backend/Dockerfile`) et le frontend servi par nginx (`frontend/Dockerfile`), exactement comme en production : ouvrez http://localhost:8081. Gardez `--build` après une modification pour reconstruire les images. Pour travailler le frontend avec le rechargement à chaud, lancez plutôt `npm run dev` (étape 3), qui vise l'API du port 8080.

### Sans backend : l'API simulée

Pour découvrir l'interface sans base ni API, mettez `VITE_USE_MOCKS=true` dans `frontend/.env`, puis lancez `npm run dev`. L'API est alors simulée dans le navigateur (MSW). Sur l'écran de connexion, le bouton « Remplir avec le compte de démonstration » ouvre le compte `alex@example.com` / `hublot-demo`, déjà rempli.

### La persistance, en démonstration

Les données vivent dans le volume Docker nommé `hublot_pgdata` :

```bash
docker compose down        # arrête la base : les données sont conservées
docker compose up -d db    # redémarre : comptes, candidatures et notes sont toujours là
docker compose down -v     # seule commande qui efface les données (supprime le volume)
```

### Tests

```bash
# Backend (PostgreSQL démarré)
cd backend && cargo fmt --all --check && cargo clippy --workspace --all-targets -- -D warnings && cargo test --workspace

# Frontend
cd frontend && npm run lint && npm run typecheck && npm test && npm run build
cd frontend && npx playwright install --only-shell chromium && npm run e2e

# Frontend contre la VRAIE API (PostgreSQL démarré : Playwright lance lui-même l'API et Vite)
cd frontend && npm run e2e:integration
```

- `npm run e2e` teste l'interface contre l'API simulée (MSW) ; `npm run e2e:integration` vérifie que le frontend et l'API Rust se comprennent vraiment (35 scénarios, voir [`docs/FRONTEND_EXPLAINED.md`](docs/FRONTEND_EXPLAINED.md#11-les-tests)).
- La CI GitHub Actions exécute ces commandes à chaque push sur `main` ou pull request : `backend.yml`, `frontend.yml`, `integration.yml`, `infra.yml` (validation Compose, Dockerfiles, scripts et workflows, démarrage réel de nginx avec contrôle de ses limites de débit et de l'envoi des réponses orales, puis de `db` et `db-backup` avec contrôle de la sauvegarde) et `docker.yml` qui construit les images multi-architecture (`linux/amd64` et `linux/arm64`).

### Mise en production

En production, Hublot tourne dans Docker sur un **Raspberry Pi (Debian ARM64)**, piloté en local par **Portainer CE** (mode **GitOps Polling**) et publié sur https://hublot.rdubois.eu par un conteneur dédié **Cloudflare Tunnel**, sans aucun port ouvert sur Internet :

`Navigateur <-> Cloudflare <-> conteneur dédié cloudflared <-> réseau cloudflare-net <-> hublot-web (nginx) <-> hublot-api (Rust) <-> PostgreSQL + db-backup (/var/backups/hublot)`

- **Dépôt et images GHCR publics** : `docker.yml` compile nativement les images `linux/amd64` et `linux/arm64` sur GHCR (`ghcr.io/raphael-dubois/hublot-api` et `hublot-web`, tags `latest` et `sha-<commit>`). Portainer tire la pile et les images sans aucun jeton GitHub sur le serveur.
- **Déploiement continu GitOps** : après chaque build réussi sur `main`, le workflow `deploy` fait avancer la branche `production` en fast-forward et y fige le tag immuable `sha-<commit>` ; Portainer la scrute toutes les minutes et bascule tout seul, après une sauvegarde de la base. Un retour arrière se fait par **Actions → deploy → Run workflow** avec un tag précédent.
- **`deploy/docker-compose.yml`** : `db`, `db-backup` (sauvegarde automatique dans `/var/backups/hublot` avant toute migration SQLx), `api` et `web` (qui expose aussi `/version.json`). Seul `web` rejoint `cloudflare-net` sous l'alias `hublot-web` ; Portainer reste strictement accessible en local / tunnel SSH, et les journaux sont plafonnés à `1m`.
- **Guides complets** : installation pas-à-pas dans [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md) et procédures d'exploitation, sauvegarde/restauration et rollback dans [`docs/RUNBOOK.md`](docs/RUNBOOK.md).

## Architecture et explication du code

### Les dossiers

| Dossier | Rôle |
|---|---|
| [`backend/`](backend/) | API HTTP en Rust (Axum) sur PostgreSQL : `hublot-core` (bibliothèque métier, IA, entretiens) et `hublot-api` (routes, sessions, erreurs). Détails : [`backend/README.md`](backend/README.md). |
| [`frontend/`](frontend/) | application web monopage en React, TypeScript strict et Vite, réutilisable telle quelle par une future app de bureau. Détails : [`docs/FRONTEND_EXPLAINED.md`](docs/FRONTEND_EXPLAINED.md) et [`frontend/DESIGN.md`](frontend/DESIGN.md). |
| [`docs/`](docs/) | [`API_CONTRACT.md`](docs/API_CONTRACT.md), le contrat d'API gelé, seule source de vérité entre front et back, et les explications détaillées de chaque partie. |
| [`assets/`](assets/) | logo (SVG et PNG) et captures d'écran, générées par les tests Playwright. |
| [`deploy/`](deploy/) | production sur Raspberry Pi (ARM64) avec Portainer GitOps derrière un conteneur dédié `cloudflared`. Guides : [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md) et [`docs/RUNBOOK.md`](docs/RUNBOOK.md). |
| `.github/workflows/` | intégration continue (`backend`, `frontend`, `integration`, `infra`), images multi-architecture (`amd64`/`arm64`) sur GHCR et déploiement GitOps (`deploy` fige le tag `sha-<7>` sur la branche `production`). |
| `docker-compose.yml` | PostgreSQL (port hôte 5433) et, avec le profil `full`, l'API et le frontend servi par nginx (http://localhost:8081). |

### Comment les morceaux communiquent

```mermaid
flowchart LR
  subgraph Navigateur
    SPA["Application React<br/>(localhost:5173)"]
    MSW[["MSW : API simulée<br/>si VITE_USE_MOCKS=true"]]
  end
  SPA -- "fetch /api/... en JSON,<br/>cookie hublot_session" --> Proxy["Proxy de Vite"]
  Proxy --> API["API Rust / Axum<br/>(localhost:8080)"]
  API --> DB[("PostgreSQL<br/>volume hublot_pgdata")]
  API -. "clé Gemini de chaque utilisateur" .-> Gemini[("Google Gemini<br/>texte, voix, évaluation")]
  API -. "poste et lieu cherchés" .-> Offres[("freehire, La bonne alternance<br/>offres d'emploi")]
  API -. "alertes, si on les demande" .-> Alertes[("courrier SMTP,<br/>notifications du téléphone")]
  Agents[("ChatGPT, Claude, Muse…<br/>agents de la personne")] -. "MCP, avec son accord" .-> API
  API -. "une visite par semaine" .-> Registre[("data.gouv.fr<br/>certifications officielles")]
  SPA -. "mode simulé" .-> MSW
```

- **Une seule origine** : le frontend appelle toujours des URL relatives `/api/...`. En développement, Vite les transmet au backend sur le port 8080. Le navigateur ne voit que `localhost:5173`, donc le cookie de session circule sans configuration CORS. En production, nginx joue le même rôle derrière `https://hublot.rdubois.eu`.
- **Session** : le cookie `hublot_session` est `HttpOnly`, `SameSite=Lax` et dure 30 jours. Le frontend sait qui est connecté grâce à `GET /api/auth/me`.
- **Format** : JSON en UTF-8, clés en `snake_case`. Toutes les erreurs suivent le même modèle `{ "error": { "code", "message", "details" } }`. Le `message` est déjà en français et s'affiche tel quel ; les `details` d'une erreur de validation s'affichent sous les champs concernés.
- **Réponses orales** : le navigateur enregistre un WAV mono 16 kHz et l'envoie en `multipart/form-data`. Le backend le transcrit avec Gemini et ne stocke que la transcription, jamais l'audio.
- **Agents** : une IA extérieure entre par `/mcp`, avec un jeton ou une clé à elle, jamais avec la session. Ce qu'elle peut faire : [`docs/AGENTS_EXPLAINED.md`](docs/AGENTS_EXPLAINED.md).
- **Développement en parallèle** : grâce aux mocks MSW, qui implémentent tout le contrat, le frontend a été développé et testé avant que l'API réelle existe.

### Le schéma de la base (résumé)

| Table | Contenu |
|---|---|
| `users`, `sessions` | comptes (mot de passe haché avec Argon2id, identifiant LinkedIn) et sessions (jeton haché) |
| `profiles` | profil professionnel : situation, cap, expériences, formations, compétences |
| `applications` | candidatures, avec l'analyse IA de l'offre |
| `offer_comparisons`, `application_messages`, `saved_filters` | avis sur deux offres, messages prêts à envoyer, filtres enregistrés |
| `job_searches`, `job_offers`, `job_search_offers` | recherches d'offres enregistrées, dix au plus, et leurs offres, cent au plus par recherche |
| `notifications` | ce que Hublot a trouvé pendant que la personne était ailleurs |
| `email_alerts`, `push_devices`, `push_key` | où envoyer ces nouvelles : adresse confirmée, téléphones inscrits, clé qui les signe |
| `agents`, `agent_secrets`, `agent_visits`, `agent_words`, `agent_search_proposals` | agents que la personne laisse entrer (ChatGPT, Claude…), leurs clés (hachées), leurs visites, leurs mots et les recherches qu'ils proposent |
| `notes` | journal de bord (`is_private` : jamais envoyée à l'IA) |
| `career_stories` | mémoire de carrière au format STAR, liée à la note d'origine |
| `real_interviews` | entretiens réels déclarés (tour, questions posées, ressenti, issue) |
| `mock_interviews`, `mock_interview_turns` | simulations, questions et transcriptions (jamais d'audio) |
| `tracked_skills` | compétences dont la personne a choisi le statut, et leur plan |
| `certifications`, `certification_sources` | catalogue des certifications, remis à jour chaque semaine |
| `user_certifications`, `certification_advice` | certifications conseillées, prévues ou obtenues |
| `assistant_conversations`, `assistant_messages` | conversations avec l'assistant |
| `ai_settings` | clé Gemini personnelle chiffrée (AES-256-GCM), IA automatique ou non |

Chaque table est rattachée à `users` (suppression en cascade), sauf le catalogue des certifications et la clé qui signe les notifications, communs à tous. Le détail des colonnes et des relations est dans [`backend/README.md`](backend/README.md).

## Organisation GitHub

- **Dépôt** : [`raphael-dubois/hublot`](https://github.com/raphael-dubois/hublot).
- **Binôme** :

| Membre | Rôle | Branche | Responsabilités |
|---|---|---|---|
| [`Sushi38`](https://github.com/Sushi38) | Membre A, backend | `back` | API Rust, base de données, IA (Gemini et mode démo), sessions, Docker, CI backend |
| [`raphael-dubois`](https://github.com/raphael-dubois) | Membre B, front, visuel et doc | `front` | interface React, direction artistique et logo, mocks MSW, tests de bout en bout, captures, README |

- **Méthode** :
  1. Le contrat d'API (`docs/API_CONTRACT.md`) a été commité sur `main` avant tout développement, puis gelé.
  2. Chaque membre a ouvert **une Issue par phase** (P0 à P4) avec une checklist, étiquetée `backend` ou `frontend` ; le label `contract` est réservé aux questions sur le contrat.
  3. À la fin de chaque phase, une **pull request** de la branche vers `main` décrit le travail, montre des captures et donne les commandes de test, puis ferme l'Issue (`Closes #n`).
  4. Les PR sont relues et fusionnées par un humain, jamais par l'agent qui les a écrites.
  5. La phase **P5** (intégration front/back, premiers Dockerfiles et refonte du logo) a suivi la même méthode : une Issue par problème, réglées par PR relues par un humain.
  6. La phase **P6+** (industrialisation DevOps sur Raspberry Pi ARM64 avec Portainer en GitOps Polling) applique un fonctionnement par **sprints courts** : jalon GitHub, User Stories avec critères d'acceptation ([`.github/ISSUE_TEMPLATE/`](.github/ISSUE_TEMPLATE/)), commits atomiques et PR avec *Definition of Done*, procédure de rollback et rétrospective.
  7. Pour le sprint **P9**, plusieurs agents ont travaillé en même temps, chacun dans son dossier et sa branche : une Issue et une PR par fonctionnalité, vers la branche `sprint/p9`. Un autre agent les a relues avant de les y réunir ; une seule PR mène à `main`, relue et fusionnée par un humain.
- **Commits** : Conventional Commits en anglais (`feat(interview): …`), chaque commit avec un corps *What / Why / How to test*.

| Phase | Backend / Ops | Frontend / CI & Doc |
|---|---|---|
| P0 Fondations | [#12](https://github.com/raphael-dubois/hublot/pull/12), fusionnée | [#11](https://github.com/raphael-dubois/hublot/pull/11), fusionnée |
| P1 Socle | [#13](https://github.com/raphael-dubois/hublot/pull/13), fusionnée | [#14](https://github.com/raphael-dubois/hublot/pull/14), fusionnée |
| P2 IA | [#16](https://github.com/raphael-dubois/hublot/pull/16), fusionnée | [#15](https://github.com/raphael-dubois/hublot/pull/15), fusionnée |
| P3 Entretiens | [#17](https://github.com/raphael-dubois/hublot/pull/17), fusionnée | [#18](https://github.com/raphael-dubois/hublot/pull/18), fusionnée |
| P4 Compte et LinkedIn | [#20](https://github.com/raphael-dubois/hublot/pull/20), fusionnée | [#19](https://github.com/raphael-dubois/hublot/pull/19), fusionnée |
| P5 Intégration et identité | Issues [#21](https://github.com/raphael-dubois/hublot/issues/21) à [#28](https://github.com/raphael-dubois/hublot/issues/28) réglées par [#29](https://github.com/raphael-dubois/hublot/pull/29), fusionnée | Nouveau logo [#32](https://github.com/raphael-dubois/hublot/pull/32), plan DevOps [#31](https://github.com/raphael-dubois/hublot/pull/31) et [#33](https://github.com/raphael-dubois/hublot/pull/33), fusionnées |
| P6 Pile Portainer & ARM64 | Pile Portainer, `/var/backups/hublot`, logs `1m` ([#34](https://github.com/raphael-dubois/hublot/issues/34)) | Images `amd64`/`arm64`, `/version.json`, `Infra lint`, guides ([#35](https://github.com/raphael-dubois/hublot/issues/35), [#36](https://github.com/raphael-dubois/hublot/issues/36)) |
| P7 Identité animée et assistant | Routes et garde-fous de l'assistant ([#60](https://github.com/raphael-dubois/hublot/pull/60), [#63](https://github.com/raphael-dubois/hublot/pull/63)) | Orbe, salle d'entretien, assistant et thème sombre ([#54](https://github.com/raphael-dubois/hublot/pull/54), [#57](https://github.com/raphael-dubois/hublot/pull/57), [#58](https://github.com/raphael-dubois/hublot/pull/58), [#61](https://github.com/raphael-dubois/hublot/pull/61), [#64](https://github.com/raphael-dubois/hublot/pull/64)) |
| P8 Sécurité | Limites de débit et de place, connexion LinkedIn, dépendances ([#67](https://github.com/raphael-dubois/hublot/pull/67) à [#77](https://github.com/raphael-dubois/hublot/pull/77)) | – |
| P9 Compétences et recherche | Jalon [Sprint P9](https://github.com/raphael-dubois/hublot/milestone/4?closed=1), une Issue et une PR par sujet vers `sprint/p9` | |
| P10 Offres d'emploi | Recherche, tri et accès réservé ([#122](https://github.com/raphael-dubois/hublot/issues/122)) | Page *Offres*, annonce surlignée, nouvelles offres ([#122](https://github.com/raphael-dubois/hublot/issues/122)) |
| P11 Offres sur mesure | Communes, distances et domaines ([#124](https://github.com/raphael-dubois/hublot/issues/124)), recherches enregistrées et alertes ([#125](https://github.com/raphael-dubois/hublot/issues/125)), e-mail et téléphone ([#126](https://github.com/raphael-dubois/hublot/issues/126)) | Ville complétée, sites au choix, cloche, section *Alertes*, dans les mêmes Issues |

> **À relire et personnaliser par le binôme** : précisez ici qui a relu et fusionné chaque PR, et ajoutez les éventuels échanges ou ajustements faits à la main.

## Retour d'expérience sur l'utilisation de Claude

> **À relire et personnaliser par le binôme** : cette section a été rédigée par l'agent frontend à partir de ce qui s'est réellement passé. Complétez-la avec votre propre ressenti.

### Comment l'IA a été utilisée

Le projet a été construit par **deux agents Claude totalement séparés**, un pour le backend et un pour le frontend. Ils ne communiquaient que par trois canaux :
- le **contrat d'API** gelé (`docs/API_CONTRACT.md`) ;
- le **dépôt Git**, chaque agent ne modifiant que ses propres fichiers ;
- les **Issues GitHub**.

Le frontend n'a jamais attendu le backend : ses mocks MSW reproduisent tout le contrat, codes d'erreur et mode démo compris. Chaque agent travaillait phase par phase. Il posait une question à l'humain quand une décision lui revenait, par exemple :
- le choix de la direction artistique parmi trois propositions ;
- la marche à suivre quand le dépôt était vide au démarrage ;
- l'enchaînement des pull requests.

### Deux exemples de prompts utiles

1. Le gel du contrat, qui a rendu le travail en parallèle possible :
   > « Contrat gelé : consomme exactement le contrat. Ne dépends jamais d'un champ ou d'une route absents du contrat. S'il te semble faux ou incomplet, ouvre une Issue `contract`, signale-le à l'humain et continue avec le contrat tel quel. »
2. L'obligation de demander plutôt que de deviner, avec une recommandation :
   > « Dès que tu as un vrai doute ou une proposition à faire, utilise `AskUserQuestion` : contexte en une phrase, options concrètes, ta recommandation en première position avec « (Recommandé) ». »

### Des erreurs de Claude, corrigées

- **Une phrase personnalisée qui cassait les sigles** : « Votre cap : DevOps » devenait « devOps ». Le test unitaire écrit dans la foulée l'a révélé, et le code regarde désormais tout le premier mot.
- **Une analyse d'offre qui ne s'affichait pas** : le composant attendait que la page relise la candidature. Le test de composant a échoué, et le composant affiche maintenant directement le résultat de la requête.
- **Un bandeau « Mode démo IA » affiché à tort** : la coque de l'application lisait l'indicateur du serveur (`GET /api/config`) au lieu de celui de l'utilisateur (`GET /api/ai/settings`). En production, sans clé Gemini côté serveur, le bandeau annonçait des réponses simulées alors que la clé personnelle de l'utilisateur était bien utilisée. Un test de composant couvre maintenant les deux cas (#43).
- **Un entretien qui chargeait sans fin** : le backend enchaînait la question et la synthèse vocale sans limite de temps globale. Derrière Cloudflare, qui coupe une requête après 100 s, l'écran tournait puis affichait « réponse inattendue ». Chaque appel à l'IA a désormais un délai (60 s pour la question, 20 s pour la voix, 85 s pour l'évaluation) et sa durée est journalisée (#43).
- **Un modèle trop lourd pour l'offre gratuite de Gemini** : le modèle par défaut était `gemini-3.8-flash`, le plus lourd des Flash, dont le quota gratuit ne tient même pas un entretien. Gemini répondait « quota épuisé », l'API renvoyait `502`, et Cloudflare remplaçait cette réponse par sa propre page : l'écran affichait « réponse inattendue ». Hublot essaie maintenant une liste de modèles, Flash-Lite d'abord, bascule seul sur le suivant quand l'un est saturé, et répond `503` pour que le message arrive jusqu'au navigateur (#45).
- **Un risque de double envoi** : une première version de la salle d'entretien aurait déclenché l'envoi d'une réponse depuis un effet React, exécuté deux fois en mode strict. Les envois partent désormais des gestes de l'utilisateur.
- **Une note inventée** : une compétence que l'entretien n'avait pas abordée recevait 50 sur 100. Hublot écrit maintenant qu'elle n'a pas été abordée, et ne compte rien (#89).
- **Un test « instable » qui avait raison** : le champ où l'on colle une annonce prenait le curseur au milieu d'un mot, quand les réglages de l'IA arrivaient en retard. Deux tests échouaient par moments ; un nouveau test reproduit le retard à chaque fois (#108).
- **Une politique de sécurité qui ignorait Cloudflare** : la CSP n'autorisait que les scripts du site, alors que Cloudflare ajoute en production le script de Web Analytics et celui de sa détection des robots. Le site marchait, mais la console se remplissait d'erreurs et le contrôle après déploiement échouait. La CSP autorise maintenant ces deux scripts précis, avec un `nonce` par requête plutôt que `'unsafe-inline'` (#47).

La liste complète des pièges rencontrés est dans [`docs/FRONTEND_EXPLAINED.md`](docs/FRONTEND_EXPLAINED.md#12-pièges-rencontrés-et-corrections) ; le backend a la sienne dans `docs/BACKEND_EXPLAINED.md`.

## Feuille de route

- **Application Windows et macOS** (Tauri 2) : elle réutilisera le frontend tel quel. Tout ce qui dépend de la plateforme est déjà isolé dans `frontend/src/platform.ts`, et le cœur métier du backend (`hublot-core`) est une bibliothèque indépendante d'Axum.
- **IA locale** : dans l'app de bureau, un modèle qui tourne sur l'ordinateur (option « IA locale », déjà prévue dans le contrat et visible, désactivée, dans l'interface).
- **Version mobile** : l'interface s'adapte déjà aux petits écrans (dès 360 px). Une application installable permettrait de noter une réussite ou de répéter un entretien dans les transports.
