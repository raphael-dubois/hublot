# Hublot : méthodologie DevOps et déploiement avec Portainer

> **À qui s'adresse ce document ?** À l'humain qui pilote le projet, et aux deux agents IA (Gemini ou autre) qui vont réaliser la suite. Il est **autonome** : un agent qui ne connaît rien du projet doit pouvoir travailler en lisant seulement ce fichier, puis les fichiers du dépôt qu'il cite.
>
> **Mode d'emploi pour l'humain**
> 1. Faites les prérequis humains de la [section 9](#9-actions-humaines-check-list) (visibilité publique du dépôt et des paquets GHCR, serveur Debian avec logs limités à `1m`, conteneur dédié `cloudflared`, Portainer local). Les agents peuvent commencer le sprint 1 avant : il ne touche pas au serveur.
> 2. Ouvrez deux sessions d'agent séparées, chacune dans **sa propre copie du dépôt**. Collez respectivement [`PROMPT_AGENT_A_OPS.md`](PROMPT_AGENT_A_OPS.md) (agent A) et [`PROMPT_AGENT_B_CI.md`](PROMPT_AGENT_B_CI.md) (agent B).
> 3. Relisez et fusionnez vous-même chaque pull request. Les agents ne fusionnent jamais.

État initial vérifié le **16 décembre 2026** sur `main` (`15d2a60`, fusion de la PR #29), plan révisé après la PR #31 (`6398d6b`) pour refléter le passage en dépôt et images GHCR publics, Portainer strictement local (hors Cloudflare) et le déploiement par **GitOps Polling**.

---

## Sommaire

1. [État du projet](#1-état-du-projet)
2. [Ce qui reste à faire](#2-ce-qui-reste-à-faire)
3. [La méthode : Agile pour créer, DevOps pour livrer](#3-la-méthode--agile-pour-créer-devops-pour-livrer)
4. [Architecture cible avec Portainer](#4-architecture-cible-avec-portainer)
5. [Contrat de déploiement (gelé)](#5-contrat-de-déploiement-gelé)
6. [Les deux agents : rôles, branches, fichiers](#6-les-deux-agents--rôles-branches-fichiers)
7. [Règles communes aux agents](#7-règles-communes-aux-agents)
8. [Backlog par sprint](#8-backlog-par-sprint)
9. [Actions humaines (check-list)](#9-actions-humaines-check-list)
10. [Matrice des vérifications](#10-matrice-des-vérifications)
11. [Procédures d'exploitation](#11-procédures-dexploitation)
12. [Pièges connus](#12-pièges-connus)
13. [Prompts prêts à coller](#13-prompts-prêts-à-coller)

---

## 1. État du projet

### 1.1 Le produit

**Hublot** est une application web française d'accompagnement de carrière :
- le suivi des candidatures, avec une analyse IA de chaque offre ;
- des entretiens oraux simulés face à un recruteur IA ;
- un journal de bord transformé en « mémoire de carrière » au format STAR.

Le dépôt est [`raphael-dubois/hublot`](https://github.com/raphael-dubois/hublot). Créé initialement en privé pendant le développement, **il passe en public** (ainsi que ses images GHCR `hublot-api` et `hublot-web`) conformément au cahier des charges de l'étude de cas et pour simplifier l'intégration avec Portainer. Deux collaborateurs y contribuent :

| Membre | Compte GitHub | Rôle jusqu'ici |
|---|---|---|
| Membre A | `Sushi38` | backend (Rust, PostgreSQL), branche `back` |
| Membre B | `raphael-dubois` | frontend (React), visuel et documentation, branche `front` |

### 1.2 La pile technique

| Partie | Technologies | Dossier |
|---|---|---|
| Frontend | React 19, Vite, TypeScript strict, React Router, TanStack Query, MSW (API simulée), Vitest, Playwright | `frontend/` |
| Backend | Rust (Axum, sqlx), migrations embarquées et appliquées au démarrage | `backend/` |
| Base | PostgreSQL 17 | volume Docker |
| Images de production | `ghcr.io/raphael-dubois/hublot-api` et `hublot-web` (publiques ; nginx sert la SPA et relaie `/api`) | `backend/Dockerfile`, `frontend/Dockerfile`, `frontend/nginx/` |
| Production | Docker Compose géré par Portainer CE (local/SSH), derrière un conteneur dédié `cloudflared` publiant uniquement `https://hublot.rdubois.eu` | `deploy/` |
| CI/CD | GitHub Actions + GitOps Polling Portainer sur la branche `production` | `.github/workflows/` |

### 1.3 Ce qui est terminé

- **Phases P0 à P4** : l'application complète, frontend et backend, a été livrée en PR #11 à #20, toutes fusionnées. Les Issues #1 à #10 sont fermées.
- **Phase P5** : intégration et industrialisation, livrées par la PR #29 (fusionnée), qui ferme les Issues #21 à #28. Elle contient :
  - les corrections d'intégration entre le front et le back ;
  - une suite Playwright qui tourne contre la vraie API (`npm run e2e:integration`, workflow `integration.yml`) ;
  - les images de production et leur publication sur GHCR (`docker.yml`) ;
  - la pile de production `deploy/docker-compose.yml` (db, api, web) et le modèle `deploy/cloudflared/docker-compose.yml` ;
  - un premier workflow `deploy.yml` conçu pour un runner GitHub auto-hébergé, suivi de tests en lecture seule du site public (`npm run e2e:smoke`) ;
  - le guide `docs/DEPLOYMENT.md` ;
  - un prompt pour refaire le logo ([`LOGO_ANTIGRAVITY.md`](LOGO_ANTIGRAVITY.md), dans ce dossier).
- **CI sur `main`** : les workflows `backend`, `Frontend`, `integration` et `docker` sont **verts** sur `15d2a60`.

### 1.4 Ce qui n'est pas en place

Ce sont des constats faits avec l'API GitHub et confirmés par l'humain :

| Élément | État constaté |
|---|---|
| Visibilité GitHub / GHCR | dépôt et paquets GHCR encore **privés** (à passer en **public**) |
| Workflow `deploy` | **ignoré** (« skipped ») : la variable `DEPLOY_ENABLED` n'existe pas |
| Runner auto-hébergé | aucun runner enregistré (abandonné) |
| Environnement GitHub `production` | inexistant |
| Protection de la branche `main` | aucune (« Branch not protected ») |
| Conteneur `cloudflared` | ne tourne pas encore ; sera lancé par l'humain dans un **conteneur dédié** |
| Portainer CE | pas encore installé ; sera installé par l'humain **en local / tunnel SSH uniquement** (non exposé sur Cloudflare) |
| Rotation des journaux Docker | l'humain souhaite `max-size: "1m"` par défaut pour tous ses conteneurs (le dépôt force encore `"10m"` dans `deploy/`) |

**Décisions d'architecture verrouillées pour la suite :**
1. **Dépôt et images GHCR publics** : zéro jeton GitHub et zéro registre authentifié à configurer dans Portainer. Toutes les mentions obsolètes (« le dépôt est privé », « images privées sur GHCR », jetons `read:packages`) doivent disparaître de la documentation et des commentaires des Dockerfiles.
2. **Seul Hublot passe par Cloudflare Tunnel** : `cloudflared` tourne dans son propre conteneur dédié sur `cloudflare-net` et publie uniquement `https://hublot.rdubois.eu` (`http://hublot-web:8080`). **Portainer n'est exposé ni sur Cloudflare Tunnel, ni sur Cloudflare Access, ni sur Internet** : on y accède uniquement en local (LAN ou tunnel SSH).
3. **Déploiement continu 100 % sortant par GitOps Polling** : puisque Portainer n'est pas joignable depuis Internet, GitHub Actions n'appelle pas l'API Portainer. Une fois les images `:sha-<7>` publiées sur GHCR, `deploy.yml` met à jour en **fast-forward** la branche dédiée `refs/heads/production` avec le tag immuable `sha-<7>`. Portainer scrute `refs/heads/production` toutes les minutes (**GitOps Polling**) et tire les nouvelles images de façon autonome, après sauvegarde automatique de la base par `db-backup`.
4. **Journaux limités à `1m`** : `/etc/docker/daemon.json` fixe `max-size: "1m"` (`max-file: "3"`) par défaut sur le serveur Debian, et les fichiers `deploy/**/docker-compose.yml` s'alignent sur `"1m"`.

---

## 2. Ce qui reste à faire

Légende des responsables : **H** pour l'humain, **A** pour l'agent Ops / Infra, **B** pour l'agent CI / Qualité / Doc. Le sprint renvoie à la [section 8](#8-backlog-par-sprint).

### 2.1 Pour que la production existe

| # | Tâche | Qui | Sprint | Bloque |
|---|---|---|---|---|
| 1 | Préparer le serveur Debian : Docker Engine, `/etc/docker/daemon.json` (`max-size: "1m"`), réseau `cloudflare-net`, dossier `/var/backups/hublot` (uid `70`) | H | avant S2 | tout le déploiement |
| 2 | Créer le tunnel Cloudflare, lancer le conteneur dédié `cloudflared` et router `hublot.rdubois.eu` vers `http://hublot-web:8080` | H | avant S2 | l'accès public |
| 3 | Installer Portainer CE en local / tunnel SSH uniquement (hors `cloudflare-net` et sans Cloudflare Access) | H | avant S2 | la stack Portainer |
| 4 | Passer le dépôt `raphael-dubois/hublot` **et** les deux paquets GHCR (`hublot-api`, `hublot-web`) en **Public** | H | fin S1 / avant S2 | la stack sans jetons |
| 5 | Adapter la pile de production et `frontend/Dockerfile` : retrait de `build:`, `pull_policy: always`, logs à `1m`, sauvegarde pré-migration `db-backup`, `/version.json`, retrait du commentaire « dépôt privé » | A | S1 | la création de la stack |
| 6 | Réécrire `docs/DEPLOYMENT.md` (dépôt/GHCR publics, `daemon.json` à `1m`, `cloudflared` dédié, Portainer local, GitOps Polling) et créer `docs/RUNBOOK.md` | A | S1 | les tâches 7 et 8 |
| 7 | Initialiser la branche `production` depuis `main`, créer la stack Git `hublot` dans Portainer (GitOps Polling `1m`, variables secrètes) | H (guidé par A) | S2 | le premier déploiement |
| 8 | Vérifier le premier déploiement dans Portainer, puis faire le test de persistance | H (guidé par A) | S2 | la validation |
| 9 | Remplacer `deploy.yml` (runner auto-hébergé) par la publication GitOps en fast-forward sur `refs/heads/production` + attente de `/version.json`, `/api/health` et `e2e:smoke` (Issue #39) | B | S2 | le déploiement continu |
| 10 | Créer l'environnement GitHub `production` (limité à `main`), puis les variables `PUBLIC_URL` et `DEPLOY_ENABLED=true` (aucun secret requis) | H | S2 | le déploiement continu |

### 2.2 Qualité et méthode

| # | Tâche | Qui | Sprint |
|---|---|---|---|
| 11 | Tableau GitHub Projects, jalons des sprints, labels, modèles d'Issue et de PR (Definition of Done) | B (et H pour les droits) | S1 |
| 12 | Faire que les vérifications exigées tournent à chaque PR (remplacer les filtres `paths` bloquants par un filtre conditionnel) | B | S1 |
| 13 | Contrôler les fichiers d'infrastructure en CI : `docker compose config`, hadolint, shellcheck, actionlint | B | S1 |
| 14 | Protéger `main` : PR obligatoire, vérifications exigées, pas de force push | H | fin S1 |
| 15 | Mettre à jour le tableau des PR du README : la ligne P5 dit « #29, en relecture » alors qu'elle est fusionnée. Ajouter P6 à P9 | B | S1 |
| 16 | Supervision : vérification planifiée du site, avec ouverture d'une Issue `incident` en cas de panne | B | S3 |
| 17 | Sécurité : Dependabot, scan des images (Trivy), recherche de secrets (gitleaks) | B | S3 |
| 18 | Mesurer les indicateurs DORA à partir des déploiements GitHub | B | S3 |
| 19 | Exercice de panne : retour arrière via `workflow_dispatch`, restauration de sauvegarde, post-mortem écrit | A (et H pour l'exécution) | S3 |
| 20 | Limites de ressources, vérification de la rotation `1m` des journaux, copie des sauvegardes hors du serveur | A | S3 |

### 2.3 Rendu et soutenance

L'étude de cas note sur 20 points :
- 7 points pour l'application, la base et la persistance ;
- 5 points pour l'usage de GitHub ;
- 5 points pour le README, le logo et les étapes ;
- 3 points pour la maîtrise à l'oral.

| # | Tâche | Qui | Sprint |
|---|---|---|---|
| 21 | Personnaliser les deux sections du README marquées « À relire et personnaliser par le binôme » | H | S4 |
| 22 | Ajouter au README le retour d'expérience sur les agents IA de la phase DevOps : prompts utiles, erreurs corrigées | B (et H) | S4 |
| 23 | Écrire `docs/OPS_EXPLAINED.md` (A) et `docs/CI_EXPLAINED.md` (B), chacun terminé par « Pièges rencontrés et corrections » | A, B | S4 |
| 24 | Préparer la démonstration : CRUD, arrêt puis relance de la stack dans Portainer, données toujours présentes | H | S4 |
| 25 | *Facultatif* : LinkedIn en production (URL de redirection), clé Gemini, nouveau logo ([`LOGO_ANTIGRAVITY.md`](LOGO_ANTIGRAVITY.md)) | H | libre |
| 26 | *Facultatif* : supprimer la branche fusionnée `claude/pensive-pasteur-dvd878` | H | libre |

---

## 3. La méthode : Agile pour créer, DevOps pour livrer

Le cours résume l'articulation ainsi : **Agile organise la création** (« que construire, et dans quel ordre ? »), **DevOps organise la livraison** (« comment tester, livrer et exploiter ce code ? »).

### 3.1 Le cycle DevOps appliqué à Hublot

| Étape | Dans Hublot | Outil |
|---|---|---|
| **Plan** | Issues GitHub (user stories), tableau Projects, jalons de sprint | GitHub |
| **Code** | branches `ops` et `ci`, Conventional Commits, PR vers `main` | Git |
| **Build** | images publiques `hublot-api` et `hublot-web`, publiées sur GHCR avec les tags `latest` et `sha-<commit>` | `docker.yml` |
| **Test** | tests unitaires, de composants, de bout en bout (avec l'API simulée, puis avec la vraie API) ; contrôle des Dockerfiles, du compose et des scripts | `frontend.yml`, `backend.yml`, `integration.yml`, `infra.yml` |
| **Deploy** | `deploy.yml` fige le tag `sha-<commit>` en fast-forward sur `refs/heads/production` ; Portainer le détecte par **GitOps Polling**, `db-backup` sauvegarde la base avant les migrations, puis la pile redémarre | `deploy.yml`, Portainer GitOps |
| **Monitor** | attente de `/version.json` et `e2e:smoke` après chaque déploiement, supervision planifiée, journaux limités à `1m` et état des conteneurs dans Portainer, indicateurs DORA | `deploy.yml`, `monitor.yml`, Portainer |

### 3.2 L'Agile adapté à deux agents et un humain

| Notion Agile | Application |
|---|---|
| **Product Owner** | l'humain : il priorise, répond aux questions, relit et fusionne |
| **Équipe de développement** | agent A (Ops / Infra) et agent B (CI / Qualité / Doc) |
| **Backlog** | la [section 8](#8-backlog-par-sprint), recopiée en Issues GitHub au début de chaque sprint |
| **User story** | « En tant que *rôle*, je veux *action*, afin de *bénéfice* », avec des critères d'acceptation vérifiables |
| **Sprint** | un incrément livrable ; **une Issue et une PR par agent et par sprint** (P6 à P9). Durée indicative : une demi-journée de travail d'agent |
| **Sprint planning** | au début du sprint, l'agent crée son Issue avec une check-list tirée du backlog, puis demande sa validation à l'humain |
| **Daily** | un commentaire d'avancement sur l'Issue à chaque étape importante : fait, à faire, ce qui bloque |
| **Sprint review** | la PR montre ce qui est livré, comment le vérifier et les sorties de commandes. L'humain fait la démonstration |
| **Rétrospective** | une section « Rétrospective » dans la description de la PR (ce qui a marché, ce qui a coincé, ce qu'on change). Les points récurrents vont dans les pièges de la [section 12](#12-pièges-connus) |
| **Tableau Kanban** | GitHub Projects, colonnes `Backlog`, `Prêt`, `En cours`, `En relecture`, `Terminé` |

**Definition of Ready** (une tâche peut commencer quand…) :
- la user story a des critères d'acceptation vérifiables ;
- les dépendances sont identifiées (autre agent, action humaine) et réglées, ou contournables ;
- les noms partagés figurent dans le [contrat de déploiement](#5-contrat-de-déploiement-gelé).

**Definition of Done** (une tâche est terminée quand…) :
- le code ou la configuration est sur la branche de l'agent, la PR est ouverte et la CI est verte ;
- la vérification est **prouvée** : sortie de commande, capture ou lien vers le run, collé dans la PR ;
- la documentation concernée est à jour (guide, README, runbook) ;
- aucun secret n'est commité, et tous les fichiers touchés appartiennent à l'agent ;
- pour tout ce qui touche la production, la PR dit comment revenir en arrière ;
- la check-list de l'Issue est cochée, et la PR contient `Closes #n`.

---

## 4. Architecture cible avec Portainer

### 4.1 Vue d'ensemble

```
                          ┌──────────────────────── GitHub (public) ───────────────────────┐
 push / PR ──> CI (lint, tests, intégration, contrôles infra, build des images)            │
 merge main ─> docker.yml : publie ghcr.io/raphael-dubois/hublot-{api,web} (publics)       │
               tags :latest et :sha-<7>                                                    │
           └─> deploy.yml (runner ubuntu-latest, environnement « production », 0 secret)   │
                 1. commit fast-forward sur refs/heads/production : tag sha-<7>            │
                 2. attend https://hublot.rdubois.eu/version.json == sha-<7>               │
                 3. vérifie /api/health, puis lance npm run e2e:smoke                      │
                          └────────────────────────────▲───────────────────────────────────┘
                                                       │ GitOps Polling sortant (1 min, HTTPS public)
                                                       │ + docker pull depuis ghcr.io public
 ┌─────────────────────────────── Serveur Debian (aucun port public ouvert) ───────────────┐
 │                                                                                         │
 │  portainer (local / tunnel SSH 127.0.0.1:9443 uniquement, hors Cloudflare)              │
 │    └─ pilote la stack Git « hublot » (deploy/docker-compose.yml @ refs/heads/production)│
 │                                                                                         │
 │  cloudflared (conteneur dédié) ──[réseau cloudflare-net]──> hublot-web:8080 (nginx)     │
 │       ▲                                                       │ SPA + /version.json     │
 │       │ tunnel sortant                                        │ + relais /api (app)     │
 │       │                                                       ▼                         │
 │  Cloudflare (HTTPS : hublot.rdubois.eu)                 hublot-api:8080 (Rust)          │
 │       ▲                                                   │   │ depends_on healthy      │
 │       │                                   (réseau interne │   ▼                         │
 │   navigateur                                  database)   │  hublot-db-backup           │
 │                                                           ▼   └─> /var/backups/hublot   │
 │                                                          db (PostgreSQL 17,             │
 │                                                              volume hublot_prod_pgdata) │
 └─────────────────────────────────────────────────────────────────────────────────────────┘
```

### 4.2 Les principes

- **Aucun port entrant** sur Internet, et **Portainer jamais exposé publiquement** : seul `hublot.rdubois.eu` traverse le tunnel Cloudflare (`cloudflared` tourne dans un conteneur indépendant sur `cloudflare-net`). Portainer écoute uniquement sur `127.0.0.1:9443` (accès par tunnel SSH) ou sur le réseau local, sans Cloudflare Access.
- **Dépôt et images GHCR publics = zéro jeton à maintenir** : Portainer lit `https://github.com/raphael-dubois/hublot` sans authentification Git et télécharge `ghcr.io/raphael-dubois/hublot-{api,web}` sans registre authentifié. GitHub Actions n'a besoin d'aucun secret externe (uniquement son `GITHUB_TOKEN` natif).
- **Une branche GitOps dédiée `refs/heads/production` évite toute course entre Git et GHCR** : si Portainer scrutait `main` directement, il pourrait redéployer dès la fusion d'une PR *avant* la fin de la compilation Rust (~5 min dans `docker.yml`). En ne mettant à jour `refs/heads/production` (en **fast-forward**, jamais en `--force`) qu'**après** le succès de `docker.yml`, l'image `:sha-<7>` est garantie présente sur GHCR au moment où Portainer la détecte.
- **Les secrets de production vivent uniquement dans Portainer** : ce sont les variables d'environnement de la stack (`POSTGRES_PASSWORD`, `ENCRYPTION_KEY`, `LINKEDIN_*`). Ils ne quittent jamais le serveur, et le modèle GitOps Polling ne touche jamais aux variables stockées dans Portainer.
- **Sauvegarde automatique garantie avant toute migration** : `db-backup` porte la variable `DEPLOYED_TAG: ${HUBLOT_TAG:-latest}`. À chaque nouvelle version, Docker Compose recrée `db-backup` en premier ; `db-backup` réalise un `pg_dump` immédiat avant de devenir `healthy`, et `api` attend `db-backup` (`condition: service_healthy`) avant de démarrer et d'appliquer ses migrations SQLx.
- **Journaux sobres (`1m`)** : `/etc/docker/daemon.json` limite tous les conteneurs du serveur à `max-size: "1m"` (`max-file: "3"`), et les fichiers compose s'y conforment.

### 4.3 Ce qui devient obsolète dans le dépôt

| Élément | Remplacé par | Qui |
|---|---|---|
| Job `deploy` sur `runs-on: [self-hosted, linux, hublot-prod]` | job sur `ubuntu-latest` qui publie sur `refs/heads/production` puis vérifie le site public | B |
| Étape 5.1 de `docs/DEPLOYMENT.md` (installation du runner) et mentions « dépôt privé » / `read:packages` | conteneur dédié `cloudflared`, Portainer local et stack GitOps publique | A |
| Commentaire `# Les source maps ne sont pas publiées : le dépôt est privé.` dans `frontend/Dockerfile` | commentaire neutre expliquant qu'on allège l'image de production | A |
| `max-size: "10m"` dans `deploy/docker-compose.yml` et `deploy/cloudflared/docker-compose.yml` | `max-size: "1m"` aligné sur `/etc/docker/daemon.json` | A |
| `/srv/hublot/.env`, variables `HUBLOT_ENV_FILE` et `HUBLOT_BACKUP_DIR` | variables de la stack Portainer, service `db-backup` | A et B |
| Section « Mise en production » du README | nouvelle section Portainer + GitOps Polling | B |

---

## 5. Contrat de déploiement (gelé)

Ce contrat joue pour les deux agents le même rôle que `docs/API_CONTRACT.md` pour le front et le back : **chacun le consomme tel quel**, et c'est ce qui permet de travailler en parallèle.
- Un agent qui le trouve faux ou incomplet ouvre une Issue avec le label `contract`, prévient l'humain et continue avec le contrat tel quel.
- Seul l'humain le modifie.

### 5.1 La stack Portainer

| Clé | Valeur |
|---|---|
| Exposition de Portainer | locale uniquement (`-p 127.0.0.1:9443:9443` via tunnel SSH, ou IP LAN), **hors `cloudflare-net`** et **sans Cloudflare Access** |
| Conteneur du tunnel | conteneur dédié `cloudflared` sur `cloudflare-net` (`--env-file /etc/cloudflared/cloudflared.env`), géré hors de la stack `hublot` ; route unique `hublot.rdubois.eu` → `http://hublot-web:8080` |
| Défaut démon Docker (`/etc/docker/daemon.json`) | `log-driver: "json-file"`, `log-opts: { "max-size": "1m", "max-file": "3" }` (repris à l'identique dans `x-logging` des fichiers compose) |
| Nom de la stack | `hublot` (même nom que `name: hublot` dans le compose) |
| Type | *Repository* (Git) |
| URL du dépôt | `https://github.com/raphael-dubois/hublot` (dépôt **public**) |
| Authentification Git | **désactivée** (*Authentication* décoché) |
| Référence suivie | `refs/heads/production` |
| Chemin du compose | `deploy/docker-compose.yml` |
| Mises à jour GitOps | **activées** — mécanisme **Polling**, intervalle **`1m`**, **Re-pull image** activé, **Force redeployment** désactivé |
| Registre GHCR dans Portainer | **aucun** : les paquets `ghcr.io/raphael-dubois/hublot-api` et `hublot-web` sont **publics** |
| Conteneurs de la stack | `hublot-db-1`, `hublot-db-backup-1`, `hublot-api-1`, `hublot-web-1` |
| Volume de données | `hublot_prod_pgdata` (nom fixe) : **ne jamais le supprimer** |
| Réseau externe | `cloudflare-net` ; dans la stack `hublot`, seul `web` s'y connecte sous l'alias `hublot-web` |

### 5.2 Les variables de la stack

Elles se règlent une seule fois dans l'interface Portainer. La liste de référence documentée dans le dépôt reste `deploy/.env.example`.

| Variable | Rôle | Valeur dans Portainer |
|---|---|---|
| `PUBLIC_URL` | origine publique, CORS, redirection LinkedIn | `https://hublot.rdubois.eu` |
| `POSTGRES_PASSWORD` | mot de passe de la base | `openssl rand -hex 24` (lettres et chiffres seulement) |
| `ENCRYPTION_KEY` | chiffre les clés Gemini des utilisateurs | `openssl rand -base64 32`. **En garder une copie hors du serveur** |
| `SESSION_TTL_DAYS` | durée des sessions | `30` |
| `BACKUP_RETENTION_DAYS` | **nouvelle** : nombre de jours de conservation des sauvegardes | `14` |
| `GEMINI_TEXT_MODEL`, `GEMINI_TTS_MODEL` | ordre d'essai des modèles Gemini (vide = listes par défaut). Pas de clé Gemini côté serveur : chaque utilisateur ajoute la sienne. Ne définissez pas `AI_DEMO_MODE` (refusé en production) | facultatif |
| `LINKEDIN_CLIENT_ID`, `LINKEDIN_CLIENT_SECRET` | connexion LinkedIn (vide = bouton masqué) | facultatif |
| `HUBLOT_TAG` | surcharge manuelle de secours du tag d'image | **ne pas définir dans Portainer en temps normal** (voir règle ci-dessous) |

> **Règle essentielle sur `HUBLOT_TAG`** : sur `main`, `deploy/docker-compose.yml` écrit `${HUBLOT_TAG:-latest}` ; sur `refs/heads/production`, la CI réécrit cette valeur par défaut en `${HUBLOT_TAG:-sha-<7>}`. Si `HUBLOT_TAG` était définie dans les variables de la stack Portainer (par exemple à `latest`), elle prendrait le dessus sur le tag immuable `sha-<7>` poussé par la CI. Il faut donc la laisser **absente** dans Portainer, sauf dépannage manuel ponctuel.

### 5.3 Les points de contrôle HTTP

| Requête | Réponse attendue | Fourni par |
|---|---|---|
| `GET /api/health` | `200 {"status":"ok","database":"ok"}` | API (existe déjà) |
| `GET /healthz` | `200` | nginx (existe déjà) |
| `GET /version.json` | `200 {"version":"sha-abc1234","commit":"<40 caractères>"}` avec `Cache-Control: no-store` | **nouveau**, image `hublot-web` (A). La valeur `version` vaut `dev` pour une image construite hors CI |

### 5.4 La sauvegarde pré-déploiement et quotidienne

- Le conteneur `hublot-db-backup-1` (service `db-backup`, image `postgres:17-alpine`, réseau `database`, montage `/var/backups/hublot:/backups`) reçoit la variable `DEPLOYED_TAG: ${HUBLOT_TAG:-latest}`.
- À chaque changement de tag sur `refs/heads/production`, Docker Compose recrée `db-backup` **avant** `api` (`api` déclare `depends_on` sur `db` **et** sur `db-backup` avec `condition: service_healthy`).
- Au démarrage, `db-backup` :
  1. écrit `/tmp/hublot-backup.sh` (la stack Git de Portainer CE ne monte pas de fichier relatif du dépôt) ;
  2. exécute immédiatement `/tmp/hublot-backup.sh` (`pg_dump -U hublot -d hublot | gzip`, suppression des fichiers de plus de `BACKUP_RETENTION_DAYS` jours, affichage du chemin créé sur la dernière ligne) ;
  3. crée le fichier témoin `/tmp/backup-ready` **uniquement si la sauvegarde a réussi** (`exit 0`), puis refait une sauvegarde toutes les 24 heures.
- Son `healthcheck` vérifie `test -f /tmp/backup-ready` : si la sauvegarde échoue (disque plein, droits incorrects), `db-backup` reste `unhealthy` et **empêche la nouvelle `api` de démarrer et de jouer ses migrations**.
- Commande de sauvegarde manuelle à la demande sur le serveur : `sudo docker exec hublot-db-backup-1 sh /tmp/hublot-backup.sh`.
- Fichiers : `/var/backups/hublot/hublot-AAAAMMJJTHHMMSSZ.sql.gz` sur l'hôte (dossier appartenant à `70:70`, l'utilisateur `postgres` d'Alpine).

### 5.5 Le côté GitHub

| Nom | Type | Portée | Valeur |
|---|---|---|---|
| Visibilité du dépôt | réglage dépôt | `raphael-dubois/hublot` | **Public** |
| Visibilité des paquets GHCR | réglage paquet | `hublot-api` et `hublot-web` | **Public** (à basculer manuellement dans *Package settings*) |
| `production` | branche Git | `refs/heads/production` | branche GitOps alimentée en **fast-forward uniquement** par `deploy.yml` |
| `production` | environnement GitHub | branches autorisées : `main` seulement | trace l'historique des déploiements (utilisé par DORA) |
| `DEPLOY_ENABLED` | variable du dépôt | dépôt | `true` une fois la stack Portainer créée |
| `PUBLIC_URL` | variable du dépôt | dépôt | `https://hublot.rdubois.eu` |

Aucun secret GitHub (`PORTAINER_*`, `CF_ACCESS_*`) n'est nécessaire : `deploy.yml` n'utilise que le jeton temporaire `secrets.GITHUB_TOKEN` avec `permissions: contents: write`.

### 5.6 Le protocole GitOps de publication

1. **Construction (`docker.yml`)** : sur `main`, construit et pousse `ghcr.io/raphael-dubois/hublot-api` et `hublot-web` avec les tags `latest` et `sha-<7>` (7 premiers caractères du commit), en passant `GIT_SHA` et `IMAGE_TAG=sha-<7>` en arguments de build.
2. **Publication GitOps (`deploy.yml`)** : déclenché après `docker.yml` réussi sur `main` (ou manuellement via `workflow_dispatch` avec un `tag` choisi, par ex. `sha-xxxxxxx` pour un retour arrière) :
   - lit `deploy/docker-compose.yml` sur le commit cible et y remplace `${HUBLOT_TAG:-latest}` par `${HUBLOT_TAG:-<tag>}` ;
   - ajoute un commit **fast-forward** (`chore(deploy): release <tag>`) sur `refs/heads/production` et le pousse avec `GITHUB_TOKEN`. **Interdiction absolue de `git push --force`** sur `refs/heads/production` : une réécriture d'historique bloquerait le cache Git interne du poller Portainer.
3. **Synchronisation Portainer** : dans la minute qui suit (intervalle `1m`), Portainer détecte le nouveau commit sur `refs/heads/production`, télécharge les images `:sha-<7>`, exécute la sauvegarde via `db-backup`, puis bascule `api` et `web`.
4. **Vérification post-déploiement (`deploy.yml`)** : attend jusqu'à 3 minutes que `https://hublot.rdubois.eu/version.json` affiche `"version": "<tag>"` (si `<tag>` commence par `sha-`), vérifie `GET /api/health`, puis exécute `npm run e2e:smoke`.

### 5.7 Les vérifications à exiger sur `main`

Une fois la tâche 12 faite, l'humain exige ces noms de jobs : `fmt, clippy, tests`, `Lint, types, tests, build, e2e`, `Frontend + API (Playwright)`, `hublot-api`, `hublot-web`, `Infra lint`. Ce dernier est **nouveau** et fourni par B.

---

## 6. Les deux agents : rôles, branches, fichiers

| | **Agent A : Ops / Infra** | **Agent B : CI / Qualité / Doc** |
|---|---|---|
| Compte GitHub | `Sushi38` | `raphael-dubois` |
| Identité Git (auteur **et** committer) | `Sushi38 <345188432+Sushi38@users.noreply.github.com>` | `raphael-dubois <336007256+raphael-dubois@users.noreply.github.com>` |
| Branche | `ops` (créée depuis `main`) | `ci` (créée depuis `main`) |
| Label des Issues | `ops` (et `devops`) | `ci` (et `devops`) |
| Titres | `Ops P6 : …` à `Ops P9 : …` | `CI P6 : …` à `CI P9 : …` |
| Mission | rendre la pile déployable et exploitable par Portainer en GitOps : compose, images, logs `1m`, sauvegardes, guides d'installation et d'exploitation | automatiser et prouver : pipeline CI/CD, contrôles d'infra, déploiement GitOps sur `refs/heads/production`, supervision, sécurité, DORA, README |
| **Fichiers autorisés** | `deploy/**`, `docker-compose.yml` (racine), `backend/Dockerfile`, `backend/.dockerignore`, `frontend/Dockerfile`, `frontend/.dockerignore`, `frontend/nginx/**`, `docs/DEPLOYMENT.md`, `docs/RUNBOOK.md`, `docs/OPS_EXPLAINED.md` | `.github/**` (workflows, scripts, modèles, `dependabot.yml`), `frontend/tests/smoke/**`, `frontend/playwright.smoke.config.ts`, la section `scripts` de `frontend/package.json`, `README.md`, `docs/CI_CD.md`, `docs/CI_EXPLAINED.md` |
| **Interdits** | tout le reste, en particulier `.github/**` et `README.md` | tout le reste, en particulier `deploy/**`, les Dockerfiles et `frontend/nginx/**` |

**Interdits pour les deux agents, sauf accord écrit de l'humain :**
- le code applicatif : `backend/crates/**`, `backend/migrations/**`, `frontend/src/**` ;
- les contrats et les documents d'agents : `docs/API_CONTRACT.md` et tout le dossier `docs/ai-agents/` (ce plan, les prompts) ;
- les autres documents : `docs/BACKEND_EXPLAINED.md`, `docs/FRONTEND_EXPLAINED.md`, `docs/LINKEDIN_SETUP.md` ;
- le `.gitignore` racine et `assets/**`.

Un besoin dans un fichier qui ne vous appartient pas se traite ainsi : ouvrez une Issue assignée au propriétaire (ou à l'humain), décrivez exactement le changement attendu, puis continuez sans y toucher.

**Les dépendances entre les deux agents** passent par le contrat :
- B peut écrire `deploy.yml` et `gitops-release.sh` avant que A ait fini la pile, car les noms (`${HUBLOT_TAG:-latest}`, `/version.json`, `refs/heads/production`) sont figés ;
- l'humain fusionne la PR de A **avant** celle de B quand B dépend d'un livrable de A (par exemple `/version.json`) ;
- chaque agent signale ces dépendances dans sa PR (« À fusionner après #n »).

---

## 7. Règles communes aux agents

### 7.1 Git et GitHub

1. **Travaillez dans votre propre copie du dépôt** (clone séparé ou `git worktree`), jamais dans celle de l'autre agent. Exemple : `git worktree add ../hublot-ops -b ops origin/main`.
2. Avant le premier commit, réglez l'identité **dans le dépôt** (`git config user.name …`, `git config user.email …`). Vérifiez avec `git var GIT_AUTHOR_IDENT` et `git var GIT_COMMITTER_IDENT`. Avant chaque push, lancez aussi la commande suivante, qui doit afficher **une seule ligne**, avec votre identité :

   ```bash
   git log origin/main..HEAD --format='%an <%ae> | %cn <%ce>' | sort -u
   ```
3. Avant chaque sprint : `git fetch origin && git merge origin/main` sur votre branche. Ne réécrivez jamais un historique déjà poussé, ni `main`, ni `production`.
4. **Une Issue par sprint et par agent**, avec une check-list tirée du backlog et vos labels. **Une PR par sprint**, de votre branche vers `main`, avec `Closes #n`. Une seule PR ouverte à la fois par branche : poussez le sprint suivant seulement **après** la fusion de la précédente.
5. **Ne fusionnez jamais** et n'activez pas la fusion automatique : c'est le rôle de l'humain.
6. Commits : **Conventional Commits en anglais** (`ci(deploy): …`, `build(deploy): …`, `docs(runbook): …`), au moins **10 commits par agent** sur l'ensemble des sprints, jamais un commit « big bang ». Corps du commit :

   ```
   What: ce qui change
   Why: pourquoi
   How to test: la commande ou la manipulation qui le prouve
   Refs #<issue>
   ```
7. Langue : identifiants, noms de jobs et messages de commit en anglais ; commentaires, documentation et textes destinés aux humains en français.
8. Accès push : l'humain fournit l'authentification du bon compte. N'écrivez **jamais** un jeton dans une URL, un fichier du dépôt ou un log, et ne changez pas le compte actif de l'outil `gh`.

### 7.2 Sécurité et production

- **Aucun secret dans Git** : pas de `.env`, de jeton, de mot de passe ni de clé, même dans un exemple. Les modèles s'appellent `*.env.example` et ont des valeurs vides. Le dépôt étant public, toute fuite est immédiatement exposée.
- **Aucune action directe sur le serveur, sur Portainer, chez Cloudflare ou dans les réglages GitHub** : vous n'y avez pas accès. Écrivez la procédure exacte (commandes, écrans, valeurs attendues), et c'est l'humain qui l'exécute puis vous rapporte le résultat.
- Commandes **interdites** dans toute documentation de production, sauf dans une procédure de restauration explicitement signalée comme destructive :
  - `docker compose down -v` ;
  - `docker volume rm hublot_prod_pgdata` ;
  - `DROP DATABASE` ;
  - « Delete stack » avec suppression des volumes ;
  - `git push --force` sur `main` ou `production`.
- Dans les workflows : `permissions:` minimales (`contents: read` partout, sauf `contents: write` sur le seul job qui met à jour `refs/heads/production` et `issues: write` sur `monitor.yml`), actions épinglées à une version majeure, aucun `echo` de secret.

### 7.3 Communication avec l'humain

- Dès qu'une décision revient à l'humain ou qu'un vrai doute subsiste, **posez la question dans le chat** (ou via `AskUserQuestion` si l'outil est disponible) : le contexte en une phrase, deux à quatre options concrètes, votre recommandation en premier avec « (Recommandé) ». Puis **attendez la réponse**.
- Ne devinez pas une valeur propre au serveur (version de Portainer, mémoire, CPU, mode d'accès SSH/LAN) : demandez-la.
- À la fin de chaque sprint, faites un compte rendu court : ce qui est livré, comment le vérifier, ce que l'humain doit faire, et ce qui n'a pas pu être vérifié.
- Soyez honnête sur les vérifications : « non testé, faute d'accès au serveur » vaut mieux qu'un faux « ça marche ».

---

## 8. Backlog par sprint

Chaque élément suit la même forme : **user story**, puis **tâches**, puis **critères d'acceptation**. Les identifiants (A1, B1…) servent dans les check-lists d'Issue.

### Sprint 1 : P6, « Préparer la pile Portainer GitOps et la chaîne de vérification »

Ce sprint n'exige aucun accès au serveur.

**A1. La pile de production prête pour Portainer et les journaux à `1m`.**
*En tant qu'exploitant, je veux une pile que Portainer déploie depuis GitHub/GHCR publics sans rien compiler et avec des journaux plafonnés à 1 Mo, afin que chaque déploiement soit rapide, sobre et reproductible.*
- Dans `deploy/docker-compose.yml` :
  - retirer les sections `build:` de `api` et `web` (la compilation locale reste disponible via le profil `full` du `docker-compose.yml` racine) ;
  - conserver exactement la syntaxe `${HUBLOT_TAG:-latest}` sur les images `api` et `web` (consommée par le script GitOps de B6) ;
  - ajouter `pull_policy: always` à `api` et `web` ;
  - passer `max-size` de `"10m"` à `"1m"` dans `x-logging` (aligné sur `/etc/docker/daemon.json`) ;
  - garder `name: hublot`, les réseaux, les alias (`hublot-api`, `hublot-web`), le durcissement `x-hardening` et le volume `hublot_prod_pgdata` ;
  - mettre à jour l'en-tête du fichier (stack GitOps Portainer sur `refs/heads/production` à la place de `--env-file /srv/hublot/.env`).
- Dans `deploy/cloudflared/docker-compose.yml` et `deploy/.env.example` :
  - passer aussi `max-size` à `"1m"` dans `deploy/cloudflared/docker-compose.yml`, et préciser en commentaire l'équivalent en conteneur dédié `docker run` ;
  - documenter `BACKUP_RETENTION_DAYS=14` et la règle sur `HUBLOT_TAG` (à ne pas fixer dans Portainer en fonctionnement normal) dans `deploy/.env.example`.
- Critères :
  - `docker compose -f deploy/docker-compose.yml config -q` passe avec des variables factices ;
  - aucun chemin relatif du dépôt n'est monté ;
  - aucun port n'est publié ;
  - aucune mention `10m` ne subsiste dans `deploy/`.

**A2. La sauvegarde pré-déploiement et quotidienne intégrée à la pile.**
*En tant qu'exploitant, je veux une sauvegarde automatique avant chaque montée de version ainsi que toutes les 24 heures, afin de pouvoir revenir en arrière après une migration ratée sans dépendre d'un appel distant à Portainer.*
- Service `db-backup` conforme à la [section 5.4](#54-la-sauvegarde-pré-déploiement-et-quotidienne) :
  - image `postgres:17-alpine`, réseau `database`, montage `/var/backups/hublot:/backups`, journalisation `*logging`, durcissement compatible (`read_only: true` + `tmpfs: [/tmp]`) ;
  - variables `PGPASSWORD: ${POSTGRES_PASSWORD}`, `BACKUP_RETENTION_DAYS: ${BACKUP_RETENTION_DAYS:-14}` et `DEPLOYED_TAG: ${HUBLOT_TAG:-latest}` (force sa recréation à chaque nouveau tag) ;
  - au démarrage, écrit `/tmp/hublot-backup.sh`, lance immédiatement une sauvegarde (`pg_dump` + `gzip` + purge au-delà de `BACKUP_RETENTION_DAYS` + affichage du chemin sur la dernière ligne), crée `/tmp/backup-ready` uniquement si `pg_dump` a réussi, puis boucle toutes les 24 h ;
  - `healthcheck` vérifiant `test -f /tmp/backup-ready` ;
  - ajouter `db-backup: { condition: service_healthy }` dans `depends_on` du service `api`.
- Documenter les droits du dossier hôte `/var/backups/hublot` : propriété `70:70` (`postgres` sous Alpine) et mode `750`.
- Critères :
  - en local, le démarrage de la pile produit immédiatement une archive `.sql.gz` avant que `api` ne devienne `healthy` ;
  - `docker exec hublot-db-backup-1 sh /tmp/hublot-backup.sh` sort avec 0 et affiche le chemin du fichier créé ;
  - la restauration du fichier dans une base vide fonctionne, et la procédure est écrite dans le runbook.

**A3. La version déployée visible et le nettoyage des mentions « dépôt privé ».**
*En tant que pipeline, je veux lire la version servie sur `/version.json`, afin de prouver que le polling Portainer a bien déployé le nouveau tag.*
- Dans `frontend/Dockerfile` :
  - remplacer le commentaire `# Les source maps ne sont pas publiées : le dépôt est privé.` par un commentaire exact (le dépôt est public ; les source maps sont retirées pour alléger l'image de production) ;
  - ajouter `ARG GIT_SHA=dev` et `ARG IMAGE_TAG=dev` à l'étape **build** ;
  - y générer `dist/version.json` (`{"version":"<IMAGE_TAG>","commit":"<GIT_SHA>"}`). L'étape `runtime` (`nginx-unprivileged`) tourne sans droits root et ne peut pas écrire dans `/usr/share/nginx/html`.
- Dans `frontend/nginx/default.conf` : `location = /version.json` avec `Cache-Control: no-store`. Attention, un `add_header` dans une `location` annule ceux du niveau supérieur : réinclure `security-headers.conf`.
- Critères :
  - `docker build --build-arg IMAGE_TAG=sha-test --build-arg GIT_SHA=$(git rev-parse HEAD) frontend` produit une image dont `/version.json` renvoie ces valeurs ;
  - sans arguments, la valeur est `dev` ;
  - les en-têtes de sécurité restent présents sur `/version.json`.

**A4. Le guide de déploiement Portainer (dépôt/GHCR publics, Portainer local, GitOps Polling).**
*En tant qu'humain, je veux un pas-à-pas exact et sans reliquat de l'ancienne architecture, afin d'installer la production sans deviner.*
- Réécrire `docs/DEPLOYMENT.md` :
  - retirer toutes les mentions de dépôt privé, d'images GHCR privées, de jetons `read:packages`, de runner auto-hébergé, de `/srv/hublot/.env` et de Cloudflare Access sur Portainer ;
  - détailler dans l'ordre :
    1. préparation du serveur Debian : Docker Engine, configuration `/etc/docker/daemon.json` (`max-size: "1m"`, `max-file: "3"`), création du réseau `cloudflare-net` et du dossier `/var/backups/hublot` (`chown 70:70`) ;
    2. passage en **Public** du dépôt GitHub **et** des deux paquets GHCR `hublot-api` et `hublot-web` (*Package settings → Change visibility*), puis création initiale de la branche `production` ;
    3. lancement du conteneur dédié `cloudflared` (`--network cloudflare-net --env-file /etc/cloudflared/cloudflared.env`) et route unique `hublot.rdubois.eu` → `http://hublot-web:8080` ;
    4. installation de Portainer CE en local / tunnel SSH uniquement (`-p 127.0.0.1:9443:9443`, hors `cloudflare-net`, compte admin créé dans les 5 minutes) ;
    5. création de la stack Git `hublot` dans Portainer (valeurs exactes de la [section 5.1](#51-la-stack-portainer) : sans authentification Git, référence `refs/heads/production`, GitOps Polling `1m` avec *Re-pull image* activé et *Force redeployment* désactivé, variables de la [section 5.2](#52-les-variables-de-la-stack) sans définir `HUBLOT_TAG`) ;
    6. activation côté GitHub (environnement `production`, variables `PUBLIC_URL` et `DEPLOY_ENABLED=true`, zéro secret) ;
  - garder la check-list « Ce qu'il vous reste à faire » en tête et mettre à jour le tableau de dépannage (retard de polling, force-push accidentel sur `production`, paquets GHCR restés privés, etc.).
- Critère : une personne qui suit le guide sans autre aide obtient une stack `hublot` « healthy » mise à jour automatiquement. La PR liste honnêtement ce qui n'a pas pu être testé faute d'accès au serveur.

**A5. Le runbook d'exploitation.**
*En tant qu'exploitant d'astreinte, je veux savoir quoi faire en cas d'incident, afin de rétablir le service vite (Time to Restore).*
- Créer `docs/RUNBOOK.md` avec :
  - les contrôles quotidiens (état des 4 conteneurs de la stack + `cloudflared`, présence de la sauvegarde du jour, `/version.json`) ;
  - l'accès à Portainer par tunnel SSH et la lecture des journaux (Portainer et `docker logs`) ;
  - le retour arrière (via `Actions > deploy > Run workflow` avec un tag `sha-xxxxxxx`, ou en secours local via Portainer) ;
  - la restauration d'une sauvegarde PostgreSQL (marquée **DESTRUCTIVE**, précédée d'une sauvegarde) ;
  - la rotation des secrets (`TUNNEL_TOKEN` de `cloudflared`, `POSTGRES_PASSWORD`) ;
  - la réinitialisation du cache Git de Portainer si `refs/heads/production` diverge ;
  - le scénario « vendredi 16 h, écriture en base bloquée » (du support de cours) ;
  - un **modèle de post-mortem** sans recherche de coupable : chronologie, impact, cause racine, actions.
- Critère : chaque procédure tient en commandes copiables, avec le résultat attendu.

**B1. Le cadre Agile dans GitHub.**
*En tant que Product Owner, je veux voir l'avancement sur un tableau, afin de prioriser.*
- Écrire :
  - `.github/ISSUE_TEMPLATE/user-story.yml` (rôle, besoin, bénéfice, critères d'acceptation, dépendances) ;
  - `.github/ISSUE_TEMPLATE/incident.yml` (symptôme, début, impact, actions) ;
  - `.github/pull_request_template.md` (résumé, Definition of Done à cocher, preuves, retour arrière, rétrospective).
- Préparer les commandes `gh` des labels (`ops`, `ci`, `incident`, `sprint`) et des jalons « Sprint P6 » à « Sprint P9 » (l'humain les exécute si l'agent n'a pas les droits, ainsi que le tableau GitHub Projects).
- Critère : une nouvelle Issue propose les modèles, et une nouvelle PR est pré-remplie.

**B2. Des vérifications exigibles.**
*En tant que Product Owner, je veux que `main` n'accepte qu'une PR verte, afin qu'aucune régression n'y entre.*
- Dans `backend.yml`, `frontend.yml`, `integration.yml` et `docker.yml` :
  - limiter les déclencheurs `push` à `branches: [main]` (pour ne jamais déclencher de CI inutile sur la branche `production`, même en cas de push manuel) ;
  - remplacer les filtres `paths` des déclencheurs `pull_request` par un job `changes` (par exemple `dorny/paths-filter`) ;
  - conditionner les jobs à ce résultat : un job sauté par une condition `if` compte comme réussi pour une vérification exigée ;
  - garder exactement les noms de jobs de la [section 5.7](#57-les-vérifications-à-exiger-sur-main).
- Critères :
  - une PR qui ne touche que la documentation montre toutes les vérifications, vertes ou sautées ;
  - une PR qui touche `backend/` lance bien les tests backend.

**B3. Les contrôles d'infrastructure.**
*En tant qu'équipe, je veux que les erreurs de configuration soient détectées avant la production.*
- Nouveau workflow `infra.yml`, avec un job nommé exactement `Infra lint` :
  - `docker compose config -q` sur `docker-compose.yml`, `deploy/docker-compose.yml` et `deploy/cloudflared/docker-compose.yml`, avec des variables factices ;
  - `hadolint` sur les deux Dockerfiles ;
  - `shellcheck` sur `.github/scripts/*.sh` (s'il en existe) ;
  - `actionlint` sur les workflows.
- Critère : une erreur volontaire (variable manquante, faute dans un workflow) fait échouer le job. Montrez-le dans la PR, puis retirez l'erreur.

**B4. Les images portent leur version.**
- Dans `docker.yml`, passer `GIT_SHA=${{ github.sha }}` et `IMAGE_TAG=sha-<7 premiers caractères>` en `build-args` (le même format que le tag produit par `docker/metadata-action`).
- Critère : sur `main`, l'image `hublot-web:sha-xxxxxxx` sert `/version.json` avec cette valeur, une fois A3 fusionné.

**B5. README à jour.**
- Tableau des PR : P5 passe à « #29, fusionnée » ; ajouter la PR #31 et préparer les lignes P6 à P9 au fil de l'eau.
- Section « Organisation GitHub » : décrire la méthode Agile et les deux agents de la phase DevOps.
- Critère : aucun lien ni statut faux, vérifiés avec `gh pr list --state all` et `gh issue list --state all`.

### Sprint 2 : P7, « Déploiement continu GitOps par Portainer »

Prérequis : les tâches humaines 1 à 4 sont faites, et les PR du sprint 1 de A et de B sont fusionnées.

**A6. Le premier déploiement accompagné.**
*En tant qu'humain, je veux être guidé pas à pas pendant la première mise en production.*
- A prépare dans l'Issue une check-list d'exécution reprenant le guide A4, avec pour chaque étape la commande et la valeur attendue. L'humain l'exécute et colle les résultats.
- Les points à vérifier :
  - `docker info` confirme le `Logging Driver: json-file` et `daemon.json` limite bien les logs à `1m` ;
  - `cloudflared` est connecté au tunnel et `portainer` n'expose rien hors local / `127.0.0.1:9443` ;
  - la stack `hublot` démarre les 4 conteneurs sans aucun jeton Git ni registre GHCR dans Portainer ;
  - `https://hublot.rdubois.eu/api/health` répond `{"status":"ok","database":"ok"}` et `/version.json` répond ;
  - une sauvegarde initiale est présente dans `/var/backups/hublot`.
- **Test de persistance** (objectif 2 de l'étude de cas) : créer un compte et une candidature, arrêter puis relancer la stack dans Portainer, et constater que les données sont toujours là.
- A corrige le guide pour chaque écart constaté.

**A7. La restauration testée.**
- Restaurer la dernière sauvegarde dans une base temporaire (conteneur jetable sur le réseau `database`) et compter les lignes de `users`. **Jamais sur la base de production.**
- Critère : la procédure du runbook est jouée par l'humain, et le résultat est collé dans l'Issue.

**B6. Le déploiement GitOps via `refs/heads/production`.**
*En tant qu'équipe, je veux que chaque fusion sur `main` arrive en production sans port entrant ni secret externe, de façon traçable et réversible.*
- Réécrire `deploy.yml` :
  - mêmes déclencheurs (`workflow_run` de `docker` sur `main` réussi après un push, et `workflow_dispatch` avec une entrée `tag`) ;
  - même garde `vars.DEPLOY_ENABLED == 'true'` et même `concurrency` (`deploy-production`, sans annulation) ;
  - job `deploy` sur `ubuntu-latest`, avec `environment: { name: production, url: ... }` et `permissions: contents: write` ;
  - extrait le commit cible (`github.event.workflow_run.head_sha || github.sha`) et appelle `.github/scripts/gitops-release.sh <tag> HEAD` ;
  - enchaîne (dans le même job ou un job `verify` dépendant) l'attente de la prise en compte par le poller Portainer :
    - attend que `https://hublot.rdubois.eu/version.json` renvoie `"version": "<tag>"` (jusqu'à 3 minutes, par pas de 10 s ; si `<tag>` vaut `latest`, vérifie simplement un statut HTTP 200) ;
    - vérifie `/api/health` ;
    - lance `npm run e2e:smoke` (avec `EXPECTED_VERSION=<tag>` si `<tag>` commence par `sha-`) ;
    - publie le rapport Playwright en cas d'échec.
- Squelette de référence pour `.github/scripts/gitops-release.sh` :

```bash
#!/usr/bin/env bash
# .github/scripts/gitops-release.sh <tag> [source_ref]
# Met à jour deploy/docker-compose.yml sur la branche GitOps `production` en
# fast-forward strict (jamais de --force, qui bloquerait le poller Portainer).
set -euo pipefail

tag="${1:?usage: gitops-release.sh <tag> [source_ref]}"
source_ref="${2:-HEAD}"

case "$tag" in
  latest|sha-[0-9a-f]*) ;;
  *) echo "::error::Tag invalide : $tag (attendu : latest ou sha-xxxxxxx)"; exit 1 ;;
esac

compose_tmp="$(mktemp)"
trap 'rm -f "$compose_tmp"' EXIT

git show "${source_ref}:deploy/docker-compose.yml" \
  | sed -E "s/\\\$\{HUBLOT_TAG:-latest\}/\${HUBLOT_TAG:-${tag}}/g" > "$compose_tmp"

grep -Fq "\${HUBLOT_TAG:-${tag}}" "$compose_tmp" \
  || { echo "::error::Impossible d'injecter le tag $tag dans deploy/docker-compose.yml"; exit 1; }

if git ls-remote --exit-code --heads origin production >/dev/null 2>&1; then
  git fetch origin production
  git checkout -B production origin/production
else
  git checkout -B production "$source_ref"
fi

cp "$compose_tmp" deploy/docker-compose.yml
git config user.name "github-actions[bot]"
git config user.email "41898282+github-actions[bot]@users.noreply.github.com"
git add deploy/docker-compose.yml
git commit --allow-empty -m "chore(deploy): release ${tag}"
git push origin HEAD:refs/heads/production
echo "Branche production avancée en fast-forward vers ${tag}"
```

- Critères :
  - une fusion sur `main` fait avancer `refs/heads/production` en fast-forward, Portainer déploie dans la minute, `/version.json` affiche le nouveau `sha-<7>` et le déploiement GitHub `production` passe au vert ;
  - `workflow_dispatch` avec un ancien tag `sha-xxxxxxx` fait revenir le site en arrière, puis le push suivant remet le dernier tag ;
  - aucun secret externe n'est requis dans GitHub.

**B7. Le test de version dans la suite de vérification.**
- Dans `frontend/tests/smoke/` : un test qui lit `/version.json` et, si la variable `EXPECTED_VERSION` est définie, vérifie qu'elle correspond.
- Critère : `SMOKE_URL=http://localhost:8081 EXPECTED_VERSION=dev npm run e2e:smoke` passe contre le profil `full`.

**B8. La documentation du pipeline.**
- Créer `docs/CI_CD.md` : chaque workflow, ses déclencheurs, ses jobs, les vérifications exigées, le schéma du flux GitOps (`main` → GHCR → branche `production` → Portainer Polling → `e2e:smoke`), et la marche à suivre quand un job est rouge.
- Mettre à jour la section « Mise en production » du README (dépôt et GHCR publics, Portainer local en GitOps Polling, `cloudflared` dédié, liens vers `docs/DEPLOYMENT.md` et `docs/CI_CD.md`).

### Sprint 3 : P8, « Exploiter, sécuriser, mesurer »

**B9. La supervision.**
*En tant qu'équipe, je veux être prévenue si le site tombe, sans dépendre d'un humain qui vérifie.*
- Nouveau workflow `monitor.yml`, planifié toutes les 30 minutes et lançable à la main :
  - il vérifie `/api/health` et `/version.json` ;
  - en cas d'échec, il ouvre une Issue `incident`, ou commente celle qui est déjà ouverte (permission `issues: write`) ;
  - quand le site est rétabli, il commente l'Issue mais ne la ferme pas : la fermeture appartient à l'humain, après le post-mortem.
- Critère : une exécution manuelle avec une mauvaise URL ouvre bien l'Issue (le montrer, puis la fermer).

**B10. La sécurité de la chaîne.**
- `dependabot.yml` : npm (`/frontend`), cargo (`/backend`), github-actions, docker, chaque semaine.
- Scan Trivy des images dans `docker.yml`, qui échoue sur une vulnérabilité `CRITICAL` corrigeable.
- `gitleaks` sur chaque PR (d'autant plus indispensable que le dépôt est public).
- Critère : les trois tournent, et les résultats existants sont triés dans une Issue.

**B11. Les indicateurs DORA.**
- Nouveau workflow `dora.yml` (manuel et hebdomadaire). Il lit les déploiements GitHub de l'environnement `production` et les Issues `incident`, puis écrit dans le résumé du run :
  - la **fréquence de déploiement** ;
  - le **délai de mise en production** (de la date du commit au déploiement réussi) ;
  - le **taux d'échec des changements** (déploiements suivis d'un retour arrière ou d'un incident) ;
  - le **temps de rétablissement** (de l'ouverture à la fermeture d'une Issue `incident`).
- Critère : les quatre chiffres s'affichent, et leur méthode de calcul est expliquée dans `docs/CI_CD.md`.

**A8. Une pile sobre et robuste.**
- Ajouter des limites mémoire et CPU (`mem_limit`, `cpus`) adaptées au serveur : demander sa taille à l'humain.
- Vérifier que la rotation des journaux à `1m` (`max-size: "1m"`, `max-file: "3"`) est bien active partout, et `restart: unless-stopped` sur chaque service.
- Documenter la copie des sauvegardes **hors du serveur** (par exemple `rsync` planifié par l'humain vers une autre machine), avec `ENCRYPTION_KEY` et le volume `portainer_data`.
- *Facultatif* : une pile de supervision locale (Uptime Kuma) consultable par tunnel SSH comme Portainer.

**A9. L'exercice de panne.**
*En tant qu'équipe, je veux avoir déjà répété un retour arrière, afin de ne pas le découvrir pendant un vrai incident.*
- Scénario joué par l'humain, guidé par le runbook :
  1. déployer volontairement un tag ancien via `workflow_dispatch` (ou constater un échec simulé) ;
  2. observer la détection ;
  3. revenir à la version stable avec `workflow_dispatch` ;
  4. mesurer le temps de rétablissement (incluant la minute de polling Portainer).
- Critère : `docs/RUNBOOK.md` contient le post-mortem de l'exercice.

### Sprint 4 : P9, « Clôture et soutenance »

- **A10** : `docs/OPS_EXPLAINED.md` explique chaque fichier de `deploy/`, chaque Dockerfile et la configuration nginx, puis se termine par « Pièges rencontrés et corrections ».
- **B12** : `docs/CI_EXPLAINED.md` en fait autant pour chaque workflow et script. Le README est finalisé :
  - tableau des PR P0 à P9 ;
  - méthode Agile et DevOps ;
  - retour d'expérience sur les agents IA utilisés en phase DevOps (deux prompts utiles, au moins une erreur corrigée), signalé « À relire et personnaliser par le binôme » ;
  - indicateurs DORA mesurés.
- **Humain** :
  - personnaliser le README ;
  - vérifier que le dépôt et les paquets GHCR sont bien accessibles publiquement sans compte connecté (fenêtre de navigation privée) ;
  - répéter la démonstration : CRUD, persistance après arrêt/relance dans Portainer, un déploiement GitOps en direct, un retour arrière.

---

## 9. Actions humaines (check-list)

Les agents n'ont aucun accès au serveur, à Portainer, à Cloudflare ni aux réglages GitHub : tout ce qui suit revient à l'humain.

### Avant le sprint 2

- [ ] **Visibilité publique (GitHub + GHCR)** :
  1. Passer le dépôt en public :
     ```bash
     gh repo edit raphael-dubois/hublot --visibility public --accept-visibility-change-consequences
     ```
  2. **Passer aussi les 2 paquets GHCR en public** (ils restent privés par défaut même quand le dépôt devient public !) : sur GitHub, ouvrir **Packages → `hublot-api` → Package settings → Danger Zone → Change visibility → Public**, puis faire de même pour **`hublot-web`**.
- [ ] **Serveur Debian et logs limités à `1m` par défaut** :
  1. Installer Docker Engine et le plugin Compose (`docs/DEPLOYMENT.md`, étape 1).
  2. Configurer la rotation globale des logs à **1 Mo** pour tous les conteneurs du serveur dans `/etc/docker/daemon.json` :
     ```bash
     sudo mkdir -p /etc/docker
     sudo tee /etc/docker/daemon.json > /dev/null <<'EOF'
     {
       "log-driver": "json-file",
       "log-opts": {
         "max-size": "1m",
         "max-file": "3"
       }
     }
     EOF
     sudo systemctl restart docker
     ```
  3. Créer le réseau partagé du tunnel et le dossier des sauvegardes (uid `70` = utilisateur `postgres` de l'image Alpine) :
     ```bash
     sudo docker network create cloudflare-net
     sudo mkdir -p /var/backups/hublot
     sudo chown 70:70 /var/backups/hublot
     sudo chmod 750 /var/backups/hublot
     ```
- [ ] **Conteneur dédié `cloudflared` (publie uniquement Hublot)** :
  1. Dans Cloudflare Zero Trust > Networks > Tunnels, créer le tunnel et copier son jeton, puis configurer **une seule route publique** : `hublot.rdubois.eu` → service `HTTP` → `hublot-web:8080`.
  2. Sur le serveur Debian, stocker le jeton dans un fichier `chmod 600` (évite d'exposer le jeton dans `ps aux` et `.bash_history`) et lancer le conteneur dédié :
     ```bash
     sudo mkdir -p /etc/cloudflared
     sudo sh -c 'umask 077 && echo "TUNNEL_TOKEN=COLLE_TON_TOKEN_ICI" > /etc/cloudflared/cloudflared.env'

     sudo docker run -d \
       --name cloudflared \
       --restart=unless-stopped \
       --network cloudflare-net \
       --env-file /etc/cloudflared/cloudflared.env \
       --read-only \
       --security-opt no-new-privileges:true \
       cloudflare/cloudflared:latest \
       tunnel --no-autoupdate run

     sudo docker logs cloudflared 2>&1 | grep -i "registered tunnel connection"
     ```
- [ ] **Portainer CE (strictement local / tunnel SSH, hors Cloudflare)** :
  ```bash
  sudo docker volume create portainer_data

  # 127.0.0.1:9443:9443 = accessible uniquement par tunnel SSH (remplacer par 9443:9443 pour un accès LAN local)
  sudo docker run -d \
    --name portainer \
    --restart=always \
    -p 127.0.0.1:9443:9443 \
    -v /var/run/docker.sock:/var/run/docker.sock \
    -v portainer_data:/data \
    portainer/portainer-ce:lts
  ```
  - Depuis votre Mac : `ssh -L 9443:127.0.0.1:9443 <utilisateur>@<serveur>`, puis ouvrir `https://localhost:9443`.
  - Créer le compte administrateur **dans les 5 minutes** suivant le démarrage (sinon `sudo docker restart portainer`).
- [ ] **Informations à donner aux agents** (ce ne sont pas des secrets) : la version de Portainer installée, ainsi que la mémoire et les CPU du serveur.

### Pendant le sprint 2

Ces étapes suivent le guide écrit par A (aucun jeton GitHub ni registre GHCR à créer).

- [ ] **Initialiser la branche `production`** (une fois les PR du sprint 1 fusionnées sur `main`) :
  ```bash
  git fetch origin
  git push origin origin/main:refs/heads/production
  ```
- [ ] **Portainer** :
  - **Stacks > Add stack > Repository** ;
  - Name : `hublot` ;
  - Repository URL : `https://github.com/raphael-dubois/hublot` (*Authentication* décoché) ;
  - Repository reference : `refs/heads/production` ;
  - Compose path : `deploy/docker-compose.yml` ;
  - **GitOps updates** : **Activé** — Mechanism : **Polling**, Fetch interval : **`1m`**, **Re-pull image** : **Activé**, **Force redeployment** : **Désactivé** ;
  - Variables d'environnement : saisir celles de la [section 5.2](#52-les-variables-de-la-stack) (**sans** ajouter `HUBLOT_TAG`) ;
  - cliquer sur **Deploy the stack**.
- [ ] **GitHub** :
  - **Settings > Environments > New environment** : `production`, limité à la branche `main` ;
  - **Settings > Secrets and variables > Actions > Variables** (variables de dépôt) : `PUBLIC_URL=https://hublot.rdubois.eu` et `DEPLOY_ENABLED=true` (aucun secret à créer).
- [ ] **Si une ancienne pile `hublot` tourne hors de Portainer** : l'arrêter **sans** `-v` (`docker compose -p hublot -f deploy/docker-compose.yml down`) avant de déployer la stack. Le volume `hublot_prod_pgdata` est conservé.

### À la fin du sprint 1, puis du sprint 3

- [ ] **Protéger `main`** (Settings > Rules ou Branches) :
  - PR obligatoire ;
  - les vérifications de la [section 5.7](#57-les-vérifications-à-exiger-sur-main) ;
  - force push et suppression bloqués ;
  - une approbation de l'autre membre du binôme, si vous le souhaitez.
- [ ] **Protéger `production` contre le force-push** (Settings > Rules) : interdire le force-push et la suppression sur `refs/heads/production`, tout en laissant GitHub Actions pousser en fast-forward.
- [ ] **Cloudflare** : Rocket Loader désactivé (la CSP le refuse), et une exception au Bot Fight Mode pour `/api/health` et `/version.json` si la vérification de la CI est bloquée.
- [ ] **Sauvegardes hors du serveur** : `/var/backups/hublot`, le volume `portainer_data` et une copie de `ENCRYPTION_KEY`.

---

## 10. Matrice des vérifications

| Moment | Vérification | Où | Bloquant |
|---|---|---|---|
| Chaque PR | lint, format, types, tests unitaires et de composants, e2e avec l'API simulée | `Frontend` | oui |
| Chaque PR | `cargo fmt`, `clippy`, tests backend | `backend` | oui |
| Chaque PR | e2e contre la vraie API (21 scénarios) | `integration` | oui |
| Chaque PR | construction des deux images | `docker` | oui |
| Chaque PR | `docker compose config`, hadolint, shellcheck, actionlint | `Infra lint` (B3) | oui |
| Chaque PR | recherche de secrets (dépôt public) | gitleaks (B10) | oui |
| Chaque PR | relecture humaine, Definition of Done cochée | GitHub | oui |
| Fusion sur `main` | publication sur GHCR public (`latest`, `sha-<7>`) et scan Trivy | `docker` | oui |
| Déploiement | commit fast-forward sur `refs/heads/production` avec `${HUBLOT_TAG:-sha-<7>}` | `deploy` | oui |
| Sur le serveur | sauvegarde pré-migration réussie (`db-backup` `healthy` avant démarrage de `api`) | Portainer / Compose | oui |
| Après déploiement | `/version.json` correspond au tag dans les 3 min, `/api/health` est OK, `e2e:smoke` | `deploy` | oui (sinon retour arrière) |
| Toutes les 30 minutes | santé et version du site | `monitor` (B9) | alerte par Issue |
| Chaque semaine | mises à jour de dépendances, indicateurs DORA | Dependabot, `dora` | non |
| Chaque jour | sauvegarde de la base | `db-backup` | contrôle dans le runbook |
| Chaque mois | essai de restauration dans une base temporaire | runbook (A7) | non |
| Soutenance | CRUD, persistance après arrêt et relance de la stack | humain | — |

Pour reproduire la production en local :

```bash
docker compose --profile full up --build      # db + api + web : http://localhost:8081
SMOKE_URL=http://localhost:8081 npm --prefix frontend run e2e:smoke
E2E_BASE_URL=http://localhost:8081 npm --prefix frontend run e2e:integration   # jamais contre la production
```

---

## 11. Procédures d'exploitation

Le détail de chaque procédure sera dans `docs/RUNBOOK.md` (A5). En voici le principe :

- **Déploiement courant** : fusionner une PR sur `main`. `docker.yml` publie les images `:sha-<7>` sur GHCR, `deploy.yml` fait avancer `refs/heads/production`, Portainer détecte le commit dans la minute, sauvegarde la base via `db-backup`, bascule les conteneurs, puis `deploy.yml` valide `/version.json` et `e2e:smoke`.
- **Déploiement manuel ou retour arrière** : **Actions > deploy > Run workflow**, en saisissant un tag `sha-xxxxxxx` précédent (visible dans les journaux de `docker` ou sur l'onglet **Packages** public du dépôt). `deploy.yml` pousse un nouveau commit fast-forward sur `refs/heads/production` pointant vers cet ancien tag, et Portainer le déploie automatiquement dans la minute.
  - En secours local (si GitHub est indisponible) : ouvrir Portainer par tunnel SSH, ajouter temporairement `HUBLOT_TAG=sha-xxxxxxx` dans la stack, cliquer sur **Pull and redeploy**, puis retirer `HUBLOT_TAG` une fois l'incident clos.
  - Les migrations ne se défont pas : si la version abandonnée en avait appliqué une, il faut aussi **restaurer** la sauvegarde prise par `db-backup` juste avant son déploiement.
- **Restauration** :
  1. arrêter `hublot-api-1` ;
  2. recréer la base ;
  3. réinjecter le fichier `.sql.gz` ;
  4. relancer l'API.

  Procédure destructive, signalée comme telle, et précédée d'une sauvegarde.
- **Incident** :
  1. lire l'alerte et les journaux (tunnel SSH vers Portainer > conteneur > Logs, ou `docker logs`) ;
  2. isoler le commit fautif (`git log`, tag déployé dans `/version.json`) ;
  3. revenir en arrière via `workflow_dispatch` ;
  4. corriger dans une PR ;
  5. écrire le post-mortem, sans recherche de coupable.

---

## 12. Pièges connus

| Piège | Conséquence | Parade |
|---|---|---|
| Rendre le dépôt public sans changer la visibilité des paquets GHCR existants | les paquets `hublot-api` et `hublot-web` restent **privés** et Portainer échoue avec `pull access denied` | passer manuellement chaque paquet en **Public** dans *Package settings → Change visibility* |
| Faire pointer le GitOps Polling de Portainer sur `main` au lieu de `production` | Portainer détecte le commit *avant* la fin du build Rust (~5 min) et tire une ancienne image ou échoue sur un tag inexistant | la CI ne fait avancer `refs/heads/production` qu'**après** le succès de `docker.yml` |
| Faire un `git push --force` sur `refs/heads/production` | le clone Git interne de Portainer diverge et le poller cesse de se mettre à jour | **fast-forward uniquement** dans `gitops-release.sh` ; en cas d'accident, désactiver/réactiver *GitOps updates* dans Portainer pour réinitialiser son cache |
| Définir `HUBLOT_TAG=latest` dans les variables Portainer | écrase la valeur par défaut `${HUBLOT_TAG:-sha-<7>}` du compose : les tags immuables et les retours arrière ne prennent plus effet | laisser `HUBLOT_TAG` **absent** dans Portainer en fonctionnement normal |
| Activer *Force redeployment* dans le GitOps Polling de Portainer | Portainer relance `docker compose up` toutes les minutes même sans nouveau commit | laisser *Force redeployment* **désactivé** (seul *Re-pull image* est activé) |
| Configurer `/etc/docker/daemon.json` à `1m` mais laisser `max-size: "10m"` dans les fichiers compose | la directive `logging:` du compose écrase le défaut du démon | passer aussi `max-size` à `"1m"` dans `deploy/**/docker-compose.yml` (A1), et recréer les conteneurs créés avant le redémarrage de Docker |
| Passer `--token` en argument de ligne de commande à `cloudflared` | le jeton du tunnel est lisible par tous les processus du serveur dans `ps aux` et reste dans `.bash_history` | utiliser `--env-file /etc/cloudflared/cloudflared.env` en `chmod 600` |
| Laisser `build:` dans le compose de production | si le téléchargement échoue, le serveur tente de compiler (lent, ou échec) | retirer `build:` (A1) |
| Monter un fichier relatif du dépôt dans une stack Git | non pris en charge par Portainer CE (fonction de la version Business) | script écrit au démarrage dans `/tmp` (A2) |
| Droits du dossier `/var/backups/hublot` appartenant à `root` seul | `postgres:17-alpine` (`uid 70`) ne peut pas écrire la sauvegarde, `db-backup` reste `unhealthy` et bloque `api` | `sudo chown 70:70 /var/backups/hublot && sudo chmod 750 /var/backups/hublot` |
| Vérifications exigées avec filtres `paths` | une PR de documentation reste bloquée « Expected — Waiting » | job `changes` et conditions `if` (B2) |
| Un `add_header` nginx dans une `location` | les en-têtes de sécurité disparaissent sur cette route | réinclure `security-headers.conf` (A3) |
| Cloudflare Rocket Loader | scripts réécrits, CSP violée, page blanche | le désactiver |
| Bot Fight Mode | la vérification de la CI reçoit un défi Cloudflare | règle d'exception sur `/api/health` et `/version.json` |
| Création du compte admin Portainer après 5 minutes | Portainer verrouillé | `sudo docker restart portainer` |
| Perte de `ENCRYPTION_KEY` | clés Gemini des utilisateurs illisibles | copie hors du serveur |
| `docker compose down -v`, ou suppression de la stack avec ses volumes | **perte de toutes les données** | interdit en production ; le volume a un nom fixe |
| Suite `e2e:integration` lancée contre la production | création de comptes de test en production | jamais : seul `e2e:smoke`, en lecture seule, vise la production |
| Workflows planifiés d'un dépôt public sans activité pendant 60 jours | GitHub les désactive | relancer `monitor` à la main si nécessaire |
| `cloudflared` géré dans la même stack Portainer que l'application | une erreur sur la stack coupe le tunnel | garder `cloudflared` dans son conteneur dédié indépendant |

---

## 13. Prompts prêts à coller

Chaque prompt est dans son propre fichier, à coller dans une **session séparée**, ouverte dans **la copie du dépôt propre à l'agent**. Les prompts renvoient à ce document plutôt que de le recopier.

| Agent | Compte | Branche | Prompt |
|---|---|---|---|
| A : Ops / Infra | `Sushi38` | `ops` | [`PROMPT_AGENT_A_OPS.md`](PROMPT_AGENT_A_OPS.md) |
| B : CI / Qualité / Doc | `raphael-dubois` | `ci` | [`PROMPT_AGENT_B_CI.md`](PROMPT_AGENT_B_CI.md) |
