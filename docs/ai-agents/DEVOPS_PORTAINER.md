# Hublot : méthodologie DevOps et déploiement avec Portainer

> **À qui s'adresse ce document ?** À l'humain qui pilote le projet, et aux deux agents IA (Gemini ou autre) qui vont réaliser la suite. Il est **autonome** : un agent qui ne connaît rien du projet doit pouvoir travailler en lisant seulement ce fichier, puis les fichiers du dépôt qu'il cite.
>
> **Mode d'emploi pour l'humain**
> 1. Faites les prérequis humains de la [section 9](#9-actions-humaines-check-list) (serveur, tunnel, Portainer). Les agents peuvent commencer le sprint 1 avant : il ne touche pas au serveur.
> 2. Ouvrez deux sessions d'agent séparées, chacune dans **sa propre copie du dépôt**. Collez respectivement [`PROMPT_AGENT_A_OPS.md`](PROMPT_AGENT_A_OPS.md) (agent A) et [`PROMPT_AGENT_B_CI.md`](PROMPT_AGENT_B_CI.md) (agent B).
> 3. Relisez et fusionnez vous-même chaque pull request. Les agents ne fusionnent jamais.

État vérifié le **16 décembre 2026**, sur `main` au commit `15d2a60` (fusion de la PR #29).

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

Le dépôt est [`raphael-dubois/hublot`](https://github.com/raphael-dubois/hublot). Il est **privé**, et deux collaborateurs y ont accès :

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
| Images de production | `ghcr.io/raphael-dubois/hublot-api` et `hublot-web` (nginx sert la SPA et relaie `/api`) | `backend/Dockerfile`, `frontend/Dockerfile`, `frontend/nginx/` |
| Production | Docker Compose derrière un tunnel Cloudflare, sur un serveur Debian, à l'adresse `https://hublot.rdubois.eu` | `deploy/` |
| CI | GitHub Actions | `.github/workflows/` |

### 1.3 Ce qui est terminé

- **Phases P0 à P4** : l'application complète, frontend et backend, a été livrée en PR #11 à #20, toutes fusionnées. Les Issues #1 à #10 sont fermées.
- **Phase P5** : intégration et industrialisation, livrées par la PR #29 (fusionnée), qui ferme les Issues #21 à #28. Elle contient :
  - les corrections d'intégration entre le front et le back ;
  - une suite Playwright qui tourne contre la vraie API (`npm run e2e:integration`, workflow `integration.yml`) ;
  - les images de production et leur publication sur GHCR (`docker.yml`) ;
  - la pile de production `deploy/docker-compose.yml` (db, api, web) et la pile du tunnel `deploy/cloudflared/docker-compose.yml` ;
  - un déploiement **par runner GitHub auto-hébergé** (`deploy.yml`) suivi de tests en lecture seule du site public (`npm run e2e:smoke`) ;
  - le guide `docs/DEPLOYMENT.md` ;
  - un prompt pour refaire le logo ([`LOGO_ANTIGRAVITY.md`](LOGO_ANTIGRAVITY.md), dans ce dossier).
- **CI sur `main`** : les workflows `backend`, `Frontend`, `integration` et `docker` sont **verts** sur `15d2a60`.

### 1.4 Ce qui n'est pas en place

Ce sont des constats faits avec l'API GitHub :

| Élément | État constaté |
|---|---|
| Workflow `deploy` | **ignoré** (« skipped ») : la variable `DEPLOY_ENABLED` n'existe pas |
| Runner auto-hébergé | aucun runner enregistré |
| Environnement GitHub `production` | inexistant |
| Protection de la branche `main` | aucune (« Branch not protected ») |
| Serveur, tunnel Cloudflare, `/srv/hublot/.env` | non vérifiables depuis GitHub. La check-list de `docs/DEPLOYMENT.md` est entièrement décochée |
| Portainer | pas encore installé. **L'humain s'en charge** |

**Décision prise pour la suite** : le déploiement passe par **Portainer**. Le runner auto-hébergé est abandonné avant même d'avoir été installé. Le serveur Debian, le tunnel Cloudflare et l'adresse `hublot.rdubois.eu` sont conservés.

---

## 2. Ce qui reste à faire

Légende des responsables : **H** pour l'humain, **A** pour l'agent Ops / Infra, **B** pour l'agent CI / Qualité / Doc. Le sprint renvoie à la [section 8](#8-backlog-par-sprint).

### 2.1 Pour que la production existe

| # | Tâche | Qui | Sprint | Bloque |
|---|---|---|---|---|
| 1 | Préparer le serveur Debian : Docker Engine, plugin Compose, réseau `cloudflare-net`, dossier `/srv/hublot/backups` | H | avant S2 | tout le déploiement |
| 2 | Créer le tunnel Cloudflare et lancer cloudflared (`docs/DEPLOYMENT.md`, étape 3) | H | avant S2 | l'accès public |
| 3 | Installer Portainer CE et le publier par le tunnel (`portainer.rdubois.eu`), protégé par Cloudflare Access | H | avant S2 | le déploiement par la CI |
| 4 | Adapter la pile de production à Portainer : service de sauvegarde, `version.json`, pas de `build:` | A | S1 | la création de la stack |
| 5 | Réécrire `docs/DEPLOYMENT.md` pour Portainer et créer `docs/RUNBOOK.md` | A | S1 | les tâches 6 et 7 |
| 6 | Créer la stack Git `hublot` dans Portainer, le registre GHCR et les variables d'environnement | H (guidé par A) | S2 | le premier déploiement |
| 7 | Faire un premier déploiement à la main dans Portainer, puis le test de persistance | H (guidé par A) | S2 | la validation |
| 8 | Remplacer `deploy.yml` (runner auto-hébergé) par un appel à l'API Portainer, suivi de la vérification du site | B | S2 | le déploiement continu |
| 9 | Créer l'environnement GitHub `production` avec ses variables et secrets, puis `DEPLOY_ENABLED=true` | H | S2 | le déploiement continu |

### 2.2 Qualité et méthode

| # | Tâche | Qui | Sprint |
|---|---|---|---|
| 10 | Tableau GitHub Projects, jalons des sprints, labels, modèles d'Issue et de PR (Definition of Done) | B (et H pour les droits) | S1 |
| 11 | Faire que les vérifications exigées tournent à chaque PR (aujourd'hui, les filtres `paths` les empêchent d'être rendues obligatoires) | B | S1 |
| 12 | Contrôler les fichiers d'infrastructure en CI : `docker compose config`, hadolint, shellcheck, actionlint | B | S1 |
| 13 | Protéger `main` : PR obligatoire, vérifications exigées, pas de force push | H | fin S1 |
| 14 | Mettre à jour le tableau des PR du README : la ligne P5 dit « #29, en relecture » alors qu'elle est fusionnée. Ajouter P6 à P9 | B | S1 |
| 15 | Supervision : vérification planifiée du site, avec ouverture d'une Issue `incident` en cas de panne | B | S3 |
| 16 | Sécurité : Dependabot, scan des images (Trivy), recherche de secrets (gitleaks) | B | S3 |
| 17 | Mesurer les indicateurs DORA à partir des déploiements GitHub | B | S3 |
| 18 | Exercice de panne : retour arrière, restauration de sauvegarde, post-mortem écrit | A (et H pour l'exécution) | S3 |
| 19 | Limites de ressources et rotation des journaux dans la pile ; copie des sauvegardes hors du serveur | A | S3 |

### 2.3 Rendu et soutenance

L'étude de cas note sur 20 points :
- 7 points pour l'application, la base et la persistance ;
- 5 points pour l'usage de GitHub ;
- 5 points pour le README, le logo et les étapes ;
- 3 points pour la maîtrise à l'oral.

| # | Tâche | Qui | Sprint |
|---|---|---|---|
| 20 | **Visibilité du dépôt** : l'énoncé demande un dépôt **public**, or il est privé. Sans runner auto-hébergé, le passer en public ne pose plus de problème de sécurité. Sinon, inviter le formateur | H | S1 |
| 21 | Personnaliser les deux sections du README marquées « À relire et personnaliser par le binôme » | H | S4 |
| 22 | Ajouter au README le retour d'expérience sur les agents Gemini : prompts utiles, erreurs corrigées | B (et H) | S4 |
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
| **Build** | images `hublot-api` et `hublot-web`, publiées sur GHCR avec les tags `latest` et `sha-<commit>` | `docker.yml` |
| **Test** | tests unitaires, de composants, de bout en bout (avec l'API simulée, puis avec la vraie API) ; contrôle des Dockerfiles, du compose et des scripts | `frontend.yml`, `backend.yml`, `integration.yml`, contrôles d'infrastructure |
| **Deploy** | sauvegarde de la base, puis redéploiement Git de la stack Portainer avec le tag `sha-<commit>` | `deploy.yml`, API Portainer |
| **Monitor** | vérification du site après chaque déploiement, supervision planifiée, journaux et état des conteneurs dans Portainer, indicateurs DORA | `deploy.yml`, `monitor.yml`, Portainer |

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
                          ┌──────────────────────── GitHub ─────────────────────────┐
 push / PR ──> CI (lint, tests, intégration, contrôles infra, build des images)     │
 merge main ─> docker.yml : publie ghcr.io/raphael-dubois/hublot-{api,web}           │
               :latest et :sha-<7>                                                   │
           └─> deploy.yml (runner GitHub hébergé, environnement « production »)      │
                 1. API Portainer : exec « sauvegarde » dans hublot-db-backup-1      │
                 2. API Portainer : redéploiement Git de la stack, HUBLOT_TAG=sha-<7> │
                 3. vérification : /version.json == sha-<7>, /api/health, e2e:smoke │
                          └────────────────────────────┬────────────────────────────┘
                                                       │ HTTPS + jeton de service Cloudflare Access
                                                       ▼
 navigateur ─HTTPS─> Cloudflare ─tunnel sortant─> cloudflared ──┐ réseau Docker cloudflare-net
                                                                 ├──> portainer:9443 (portainer.rdubois.eu)
                                                                 └──> hublot-web:8080 (hublot.rdubois.eu)
                                                                        │ SPA + relais /api   (réseau app)
                                                                        └──> hublot-api:8080 ──(réseau database, interne)──> db (PostgreSQL 17)
                                                                                                   hublot-db-backup ──┘
                                                                                                   └─> /srv/hublot/backups (hôte)
```

### 4.2 Les principes

- **Aucun port entrant** sur le serveur. Cloudflare publie Hublot **et** Portainer par le tunnel, et l'accès à Portainer est filtré par **Cloudflare Access** : un code à usage unique par e-mail pour les humains, un **jeton de service** pour la CI.
- **Portainer lit la pile dans Git** : la stack `hublot` est de type *Git repository* et pointe sur `deploy/docker-compose.yml` de `main`. Le fichier compose versionné reste donc la seule source de vérité.
- **Les secrets vivent dans Portainer** : ce sont les variables d'environnement de la stack. Ils ne vont ni dans Git ni dans les secrets GitHub. Le fichier `/srv/hublot/.env` de l'ancien guide disparaît.
- **La CI pilote le déploiement** : les mises à jour automatiques GitOps de Portainer (polling, webhook) restent **désactivées**. `deploy.yml` appelle l'API Portainer **après** la publication des images, avec un tag immuable `sha-<7>`. Le déploiement est ainsi traçable, et un retour arrière consiste à redéployer un ancien tag.
- **On construit une fois, on déploie partout** : le serveur ne compile jamais d'image, il télécharge celles de GHCR.
- **Les migrations sont irréversibles** : chaque déploiement sauvegarde d'abord la base.

### 4.3 Ce qui devient obsolète dans le dépôt

| Élément | Remplacé par | Qui |
|---|---|---|
| Job `deploy` sur `runs-on: [self-hosted, linux, hublot-prod]` | job sur `ubuntu-latest` qui appelle l'API Portainer | B |
| Étape 5.1 de `docs/DEPLOYMENT.md` (installation du runner) | étapes Portainer | A |
| `/srv/hublot/.env`, variables `HUBLOT_ENV_FILE` et `HUBLOT_BACKUP_DIR` | variables de la stack Portainer, service `db-backup` | A et B |
| Section « Mise en production » du README | nouvelle section Portainer | B |

---

## 5. Contrat de déploiement (gelé)

Ce contrat joue pour les deux agents le même rôle que `docs/API_CONTRACT.md` pour le front et le back : **chacun le consomme tel quel**, et c'est ce qui permet de travailler en parallèle.
- Un agent qui le trouve faux ou incomplet ouvre une Issue avec le label `contract`, prévient l'humain et continue avec le contrat tel quel.
- Seul l'humain le modifie.

### 5.1 La stack Portainer

| Clé | Valeur |
|---|---|
| Environnement Portainer | l'environnement Docker *standalone* local du serveur. Son identifiant numérique est noté `PORTAINER_ENDPOINT_ID` |
| Nom de la stack | `hublot` (même nom que `name: hublot` dans le compose) |
| Type | *Repository* (Git) |
| URL du dépôt | `https://github.com/raphael-dubois/hublot` |
| Référence | `refs/heads/main` |
| Chemin du compose | `deploy/docker-compose.yml` |
| Authentification Git | jeton GitHub *fine-grained*, permission **Contents : Read-only**, limité à ce dépôt |
| Mises à jour GitOps (polling ou webhook) | **désactivées**, car c'est la CI qui déclenche |
| Registre | `ghcr.io`, avec un jeton GitHub *classic* portant la seule permission `read:packages` (inutile si les paquets deviennent publics) |
| Identifiant de la stack | noté `PORTAINER_STACK_ID`, lisible dans l'URL de la stack |
| Conteneurs | `hublot-db-1`, `hublot-api-1`, `hublot-web-1`, `hublot-db-backup-1` |
| Volume de données | `hublot_prod_pgdata` (nom fixe) : **ne jamais le supprimer** |
| Réseau externe | `cloudflare-net` ; `web` y porte l'alias `hublot-web` |

### 5.2 Les variables de la stack

Elles se règlent dans Portainer. La liste de référence est `deploy/.env.example`.

| Variable | Rôle | Valeur |
|---|---|---|
| `PUBLIC_URL` | origine publique, CORS, redirection LinkedIn | `https://hublot.rdubois.eu` |
| `HUBLOT_TAG` | tag des images | `latest` au départ. **La CI la remplace** par `sha-<7>` à chaque déploiement |
| `POSTGRES_PASSWORD` | mot de passe de la base | `openssl rand -hex 24` (lettres et chiffres seulement) |
| `ENCRYPTION_KEY` | chiffre les clés Gemini des utilisateurs | `openssl rand -base64 32`. **En garder une copie hors du serveur** |
| `SESSION_TTL_DAYS` | durée des sessions | `30` |
| `GEMINI_API_KEY`, `GEMINI_TEXT_MODEL`, `GEMINI_TTS_MODEL`, `AI_DAILY_QUOTA` | IA (vide = mode démo) | facultatif |
| `LINKEDIN_CLIENT_ID`, `LINKEDIN_CLIENT_SECRET` | connexion LinkedIn (vide = bouton masqué) | facultatif |
| `BACKUP_RETENTION_DAYS` | **nouvelle** : nombre de jours de conservation des sauvegardes | `14` |

### 5.3 Les points de contrôle HTTP

| Requête | Réponse attendue | Fourni par |
|---|---|---|
| `GET /api/health` | `200 {"status":"ok","database":"ok"}` | API (existe déjà) |
| `GET /healthz` | `200` | nginx (existe déjà) |
| `GET /version.json` | `200 {"version":"sha-abc1234","commit":"<40 caractères>"}` avec `Cache-Control: no-store` | **nouveau**, image `hublot-web` (A). La valeur `version` vaut `dev` pour une image construite hors CI |

### 5.4 La sauvegarde à la demande

- Le conteneur `hublot-db-backup-1` (service `db-backup`, image `postgres:17-alpine`) fait une sauvegarde au démarrage, puis toutes les 24 heures. Il supprime celles qui ont plus de `BACKUP_RETENTION_DAYS` jours.
- Commande de sauvegarde immédiate, utilisée par la CI : `["sh", "/tmp/hublot-backup.sh"]`, exécutée dans ce conteneur.
  - Elle sort avec le code 0 en cas de succès, et sa dernière ligne affiche le chemin du fichier.
  - Le script est écrit dans `/tmp` (tmpfs) par la commande de démarrage du conteneur, car la stack Git de Portainer CE ne monte pas de fichier relatif du dépôt.
- Fichiers : `/srv/hublot/backups/hublot-AAAAMMJJTHHMMSSZ.sql.gz` sur l'hôte (montage `/backups` dans le conteneur).

### 5.5 Le côté GitHub

| Nom | Type | Portée | Valeur |
|---|---|---|---|
| `production` | environnement | branches : `main` seulement. Relecteurs exigés : au choix de l'humain | — |
| `DEPLOY_ENABLED` | variable du dépôt | dépôt | `true` quand tout est prêt |
| `PUBLIC_URL` | variable du dépôt | dépôt | `https://hublot.rdubois.eu` |
| `PORTAINER_URL` | variable | environnement `production` | `https://portainer.rdubois.eu` |
| `PORTAINER_ENDPOINT_ID` | variable | environnement `production` | identifiant numérique |
| `PORTAINER_STACK_ID` | variable | environnement `production` | identifiant numérique |
| `PORTAINER_API_TOKEN` | **secret** | environnement `production` | jeton d'accès Portainer (`ptr_…`) |
| `CF_ACCESS_CLIENT_ID`, `CF_ACCESS_CLIENT_SECRET` | **secrets** | environnement `production` | jeton de service Cloudflare Access |

### 5.6 Les appels à l'API Portainer

| But | Requête |
|---|---|
| En-têtes de chaque appel | `X-API-Key: $PORTAINER_API_TOKEN`, `CF-Access-Client-Id`, `CF-Access-Client-Secret` |
| Version de Portainer | `GET /api/system/status` |
| Lire la stack et ses variables | `GET /api/stacks/{id}` (champ `Env` : `[{ "name", "value" }]`) |
| Redéployer depuis Git | `PUT /api/stacks/{id}/git/redeploy?endpointId={ep}` avec `{"Env": [...complet...], "Prune": true, "RepullImageAndRedeploy": true, "PullImage": true}` |
| Sauvegarde : créer l'exec | `POST /api/endpoints/{ep}/docker/containers/hublot-db-backup-1/exec` avec `{"Cmd":["sh","/tmp/hublot-backup.sh"],"AttachStdout":true,"AttachStderr":true}` |
| Sauvegarde : lancer l'exec | `POST /api/endpoints/{ep}/docker/exec/{execId}/start` avec `{"Detach":false,"Tty":true}` |
| Sauvegarde : code de sortie | `GET /api/endpoints/{ep}/docker/exec/{execId}/json` (champ `ExitCode`) |

> **Règle vitale pour `Env`**, d'après le code source de Portainer (`stack_update_git_redeploy.go`) :
> - si `Env` est **absent** (ou `null`), les variables de la stack sont conservées ;
> - si `Env` est **présent**, il **remplace toutes** les variables. Un `[]` efface donc les secrets de production.
>
> Pour changer `HUBLOT_TAG`, il faut donc relire `Env`, modifier cette seule entrée, puis renvoyer la liste **complète**. `PullImage` est déprécié depuis la version 2.36 au profit de `RepullImageAndRedeploy` : envoyez les deux. Vérifiez ces noms dans la documentation de l'API de la version installée, avant le premier appel.

### 5.7 Les vérifications à exiger sur `main`

Une fois la tâche 11 faite, l'humain exige ces noms de jobs : `fmt, clippy, tests`, `Lint, types, tests, build, e2e`, `Frontend + API (Playwright)`, `hublot-api`, `hublot-web`, `Infra lint`. Ce dernier est **nouveau** et fourni par B.

---

## 6. Les deux agents : rôles, branches, fichiers

| | **Agent A : Ops / Infra** | **Agent B : CI / Qualité / Doc** |
|---|---|---|
| Compte GitHub | `Sushi38` | `raphael-dubois` |
| Identité Git (auteur **et** committer) | `Sushi38 <345188432+Sushi38@users.noreply.github.com>` | `raphael-dubois <336007256+raphael-dubois@users.noreply.github.com>` |
| Branche | `ops` (créée depuis `main`) | `ci` (créée depuis `main`) |
| Label des Issues | `ops` (et `devops`) | `ci` (et `devops`) |
| Titres | `Ops P6 : …` à `Ops P9 : …` | `CI P6 : …` à `CI P9 : …` |
| Mission | rendre la pile déployable et exploitable par Portainer : compose, images, sauvegardes, guides d'installation et d'exploitation | automatiser et prouver : pipeline CI/CD, contrôles, déploiement par l'API, supervision, sécurité, DORA, README |
| **Fichiers autorisés** | `deploy/**`, `docker-compose.yml` (racine), `backend/Dockerfile`, `backend/.dockerignore`, `frontend/Dockerfile`, `frontend/.dockerignore`, `frontend/nginx/**`, `docs/DEPLOYMENT.md`, `docs/RUNBOOK.md`, `docs/OPS_EXPLAINED.md` | `.github/**` (workflows, scripts, modèles, `dependabot.yml`), `frontend/tests/smoke/**`, `frontend/playwright.smoke.config.ts`, la section `scripts` de `frontend/package.json`, `README.md`, `docs/CI_CD.md`, `docs/CI_EXPLAINED.md` |
| **Interdits** | tout le reste, en particulier `.github/**` et `README.md` | tout le reste, en particulier `deploy/**`, les Dockerfiles et `frontend/nginx/**` |

**Interdits pour les deux agents, sauf accord écrit de l'humain :**
- le code applicatif : `backend/crates/**`, `backend/migrations/**`, `frontend/src/**` ;
- les contrats et les documents d'agents : `docs/API_CONTRACT.md` et tout le dossier `docs/ai-agents/` (ce plan, les prompts) ;
- les autres documents : `docs/BACKEND_EXPLAINED.md`, `docs/FRONTEND_EXPLAINED.md`, `docs/LINKEDIN_SETUP.md` ;
- le `.gitignore` racine et `assets/**`.

Un besoin dans un fichier qui ne vous appartient pas se traite ainsi : ouvrez une Issue assignée au propriétaire (ou à l'humain), décrivez exactement le changement attendu, puis continuez sans y toucher.

**Les dépendances entre les deux agents** passent par le contrat :
- B peut écrire `deploy.yml` avant que A ait fini la pile, car les noms sont figés ;
- l'humain fusionne la PR de A **avant** celle de B quand B dépend d'un livrable de A (par exemple `version.json`) ;
- chaque agent signale ces dépendances dans sa PR (« À fusionner après #n »).

---

## 7. Règles communes aux agents

### 7.1 Git et GitHub

1. **Travaillez dans votre propre copie du dépôt** (clone séparé ou `git worktree`), jamais dans celle de l'autre agent. Exemple : `git worktree add ../hublot-ops -b ops origin/main`.
2. Avant le premier commit, réglez l'identité **dans le dépôt** (`git config user.name …`, `git config user.email …`). Vérifiez avec `git var GIT_AUTHOR_IDENT` et `git var GIT_COMMITTER_IDENT`. Avant chaque push, lancez aussi la commande suivante, qui doit afficher **une seule ligne**, avec votre identité :

   ```bash
   git log origin/main..HEAD --format='%an <%ae> | %cn <%ce>' | sort -u
   ```
3. Avant chaque sprint : `git fetch origin && git merge origin/main` sur votre branche. Ne réécrivez jamais un historique déjà poussé ni `main`.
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

- **Aucun secret dans Git** : pas de `.env`, de jeton, de mot de passe ni de clé, même dans un exemple. Les modèles s'appellent `*.env.example` et ont des valeurs vides.
- **Aucune action directe sur le serveur, sur Portainer, chez Cloudflare ou dans les réglages GitHub** : vous n'y avez pas accès. Écrivez la procédure exacte (commandes, écrans, valeurs attendues), et c'est l'humain qui l'exécute puis vous rapporte le résultat.
- Commandes **interdites** dans toute documentation de production, sauf dans une procédure de restauration explicitement signalée comme destructive :
  - `docker compose down -v` ;
  - `docker volume rm hublot_prod_pgdata` ;
  - `DROP DATABASE` ;
  - « Delete stack » avec suppression des volumes.
- Dans les workflows : `permissions:` minimales, actions épinglées à une version majeure, aucun `echo` de secret, et `::add-mask::` sur toute valeur sensible relue depuis Portainer.

### 7.3 Communication avec l'humain

- Dès qu'une décision revient à l'humain ou qu'un vrai doute subsiste, **posez la question dans le chat** : le contexte en une phrase, deux à quatre options concrètes, votre recommandation en premier avec « (Recommandé) ». Puis **attendez la réponse**.
- Ne devinez pas une valeur propre au serveur (identifiant de stack, version de Portainer, nom de domaine) : demandez-la.
- À la fin de chaque sprint, faites un compte rendu court : ce qui est livré, comment le vérifier, ce que l'humain doit faire, et ce qui n'a pas pu être vérifié.
- Soyez honnête sur les vérifications : « non testé, faute d'accès au serveur » vaut mieux qu'un faux « ça marche ».

---

## 8. Backlog par sprint

Chaque élément suit la même forme : **user story**, puis **tâches**, puis **critères d'acceptation**. Les identifiants (A1, B1…) servent dans les check-lists d'Issue.

### Sprint 1 : P6, « Préparer la pile Portainer et la chaîne de vérification »

Ce sprint n'exige aucun accès au serveur.

**A1. La pile de production prête pour Portainer.**
*En tant qu'exploitant, je veux une pile que Portainer peut déployer depuis Git sans rien compiler, afin que chaque déploiement soit rapide et reproductible.*
- Dans `deploy/docker-compose.yml` :
  - retirer les sections `build:` de `api` et `web` (la compilation locale reste possible avec le profil `full` du compose racine) ;
  - ajouter `pull_policy: always` à `api` et `web` ;
  - garder `name: hublot`, les réseaux, les alias, le durcissement et le volume `hublot_prod_pgdata`.
- Mettre à jour l'en-tête du fichier (commandes Portainer à la place de `--env-file /srv/hublot/.env`).
- Critères :
  - `docker compose -f deploy/docker-compose.yml config -q` passe avec des variables factices ;
  - aucun chemin relatif n'est monté ;
  - aucun port n'est publié.

**A2. La sauvegarde intégrée à la pile.**
*En tant qu'exploitant, je veux une sauvegarde quotidienne et une sauvegarde à la demande, afin de pouvoir revenir en arrière après une migration ratée.*
- Service `db-backup` conforme à la [section 5.4](#54-la-sauvegarde-à-la-demande) :
  - image `postgres:17-alpine` ;
  - réseau `database` ;
  - montage `/srv/hublot/backups:/backups` ;
  - variables `PGPASSWORD`, `BACKUP_RETENTION_DAYS` ;
  - journalisation limitée ;
  - un `healthcheck` simple.
- Le script `/tmp/hublot-backup.sh` est écrit au démarrage par la commande du conteneur. Il fait un `pg_dump`, compresse avec `gzip`, écrit le fichier, applique la rétention et affiche le chemin sur sa dernière ligne.
- Documenter les droits du dossier hôte : il doit être accessible en écriture par l'utilisateur du conteneur (`postgres`, uid 70 dans l'image alpine).
- Critères :
  - en local, `docker compose -f deploy/docker-compose.yml up` avec des variables factices produit une sauvegarde au démarrage ;
  - `docker exec hublot-db-backup-1 sh /tmp/hublot-backup.sh` sort avec 0 et affiche un chemin ;
  - la restauration du fichier dans une base vide fonctionne, et la procédure est écrite dans le runbook.

**A3. La version déployée visible.**
*En tant que pipeline, je veux lire la version servie, afin de vérifier que le déploiement a bien eu lieu.*
- Dans `frontend/Dockerfile` :
  - ajouter `ARG GIT_SHA=dev` et `ARG IMAGE_TAG=dev` à l'étape **build** ;
  - y générer `dist/version.json` (`{"version":"<IMAGE_TAG>","commit":"<GIT_SHA>"}`). L'étape d'exécution tourne sans droits root et ne peut pas écrire dans le dossier HTML.
- Dans `frontend/nginx/default.conf` : `location = /version.json` avec `Cache-Control: no-store`. Attention, un `add_header` dans une `location` annule ceux du niveau supérieur : réinclure `security-headers.conf`.
- Critères :
  - `docker build --build-arg IMAGE_TAG=sha-test --build-arg GIT_SHA=$(git rev-parse HEAD) frontend` produit une image dont `/version.json` renvoie ces valeurs ;
  - sans arguments, la valeur est `dev` ;
  - les en-têtes de sécurité sont toujours présents.

**A4. Le guide de déploiement Portainer.**
*En tant qu'humain, je veux un pas-à-pas exact, afin d'installer la production sans deviner.*
- Réécrire `docs/DEPLOYMENT.md` :
  - garder les étapes 1 à 3 (serveur, réseau, tunnel) ;
  - remplacer l'écriture de `/srv/hublot/.env` et l'étape 5 (runner) par :
    - la publication de Portainer par le tunnel et Cloudflare Access ;
    - le registre GHCR ;
    - la création de la stack Git (valeurs de la [section 5.1](#51-la-stack-portainer)) ;
    - la saisie des variables ;
    - le premier déploiement manuel (« Pull and redeploy ») ;
    - la lecture de `PORTAINER_STACK_ID` et de `PORTAINER_ENDPOINT_ID` ;
    - la création du jeton d'accès Portainer et du jeton de service Cloudflare ;
  - garder la check-list « Ce qu'il vous reste à faire » en tête ;
  - mettre à jour le tableau de dépannage (erreurs Portainer comprises).
- Critère : une personne qui suit le guide sans autre aide obtient une stack `hublot` « healthy ». La PR liste les points que l'agent n'a pas pu vérifier.

**A5. Le runbook d'exploitation.**
*En tant qu'exploitant d'astreinte, je veux savoir quoi faire en cas d'incident, afin de rétablir le service vite (Time to Restore).*
- Créer `docs/RUNBOOK.md` avec :
  - les contrôles quotidiens ;
  - où lire les journaux (Portainer, `docker logs`) ;
  - le retour arrière ;
  - la restauration ;
  - la rotation des secrets (jeton Portainer, jeton Cloudflare, `POSTGRES_PASSWORD`) ;
  - le scénario « vendredi 16 h, écriture en base bloquée » ;
  - un **modèle de post-mortem** sans recherche de coupable : chronologie, impact, cause racine, actions.
- Critère : chaque procédure tient en commandes copiables, avec le résultat attendu.

**B1. Le cadre Agile dans GitHub.**
*En tant que Product Owner, je veux voir l'avancement sur un tableau, afin de prioriser.*
- Écrire :
  - `.github/ISSUE_TEMPLATE/user-story.yml` (rôle, besoin, bénéfice, critères d'acceptation, dépendances) ;
  - `incident.yml` (symptôme, début, impact, actions) ;
  - `.github/pull_request_template.md` (résumé, Definition of Done à cocher, preuves, retour arrière, rétrospective).
- Préparer :
  - les commandes `gh` des labels (`ops`, `ci`, `incident`, `sprint`) ;
  - les jalons « Sprint P6 » à « Sprint P9 ».

  L'humain les exécute si l'agent n'a pas les droits ; c'est aussi le cas du tableau Projects, qui exige la portée `project`.
- Critère : une nouvelle Issue propose les modèles, et une nouvelle PR est pré-remplie.

**B2. Des vérifications exigibles.**
*En tant que Product Owner, je veux que `main` n'accepte qu'une PR verte, afin qu'aucune régression n'y entre.*
- Dans `backend.yml`, `frontend.yml`, `integration.yml` et `docker.yml` :
  - remplacer les filtres `paths` des déclencheurs `pull_request` par un job `changes` (par exemple `dorny/paths-filter`) ;
  - conditionner les jobs à ce résultat : un job sauté par une condition `if` compte comme réussi pour une vérification exigée ;
  - garder les noms de jobs de la [section 5.7](#57-les-vérifications-à-exiger-sur-main).
- Critères :
  - une PR qui ne touche que la documentation montre toutes les vérifications, vertes ou sautées ;
  - une PR qui touche `backend/` lance bien les tests backend.

**B3. Les contrôles d'infrastructure.**
*En tant qu'équipe, je veux que les erreurs de configuration soient détectées avant la production.*
- Nouveau workflow `infra.yml`, avec un job nommé exactement `Infra lint` :
  - `docker compose config -q` sur `docker-compose.yml`, `deploy/docker-compose.yml` et `deploy/cloudflared/docker-compose.yml`, avec des variables factices ;
  - `hadolint` sur les deux Dockerfiles ;
  - `shellcheck` sur `.github/scripts/*.sh` ;
  - `actionlint` sur les workflows.
- Critère : une erreur volontaire (variable manquante, faute dans un workflow) fait échouer le job. Montrez-le dans la PR, puis retirez l'erreur.

**B4. Les images portent leur version.**
- Dans `docker.yml`, passer `GIT_SHA=${{ github.sha }}` et `IMAGE_TAG=sha-<7 premiers caractères>` en `build-args` (le même format que le tag produit par `docker/metadata-action`).
- Critère : sur `main`, l'image `hublot-web:sha-xxxxxxx` sert `/version.json` avec cette valeur, une fois A3 fusionné.

**B5. README à jour.**
- Tableau des PR : P5 passe à « #29, fusionnée » ; ajouter les lignes P6 à P9 au fil de l'eau.
- Section « Organisation GitHub » : décrire la méthode Agile et les deux agents de la phase DevOps.
- Critère : aucun lien ni statut faux, vérifiés avec `gh pr list --state all` et `gh issue list --state all`.

### Sprint 2 : P7, « Déploiement continu par Portainer »

Prérequis : les tâches humaines 1 à 3 sont faites, et les PR du sprint 1 de A et de B sont fusionnées.

**A6. Le premier déploiement accompagné.**
*En tant qu'humain, je veux être guidé pas à pas pendant la première mise en production.*
- A prépare dans l'Issue une check-list d'exécution reprenant le guide A4, avec pour chaque étape la valeur attendue. L'humain l'exécute et colle les résultats.
- Les points à vérifier :
  - `docker ps` montre 4 conteneurs, dont trois « healthy » ;
  - `https://hublot.rdubois.eu/api/health` répond `{"status":"ok","database":"ok"}` ;
  - `/version.json` répond ;
  - une sauvegarde est présente dans `/srv/hublot/backups`.
- **Test de persistance** (objectif 2 de l'étude de cas) : créer un compte et une candidature, arrêter puis relancer la stack dans Portainer, et constater que les données sont toujours là.
- A corrige le guide pour chaque écart constaté.

**A7. La restauration testée.**
- Restaurer la dernière sauvegarde dans une base temporaire (conteneur jetable sur le réseau `database`) et compter les lignes de `users`. **Jamais sur la base de production.**
- Critère : la procédure du runbook est jouée par l'humain, et le résultat est collé dans l'Issue.

**B6. Le déploiement par l'API Portainer.**
*En tant qu'équipe, je veux que chaque fusion sur `main` arrive en production sans geste manuel, de façon traçable et réversible.*
- Réécrire `deploy.yml` :
  - mêmes déclencheurs (`workflow_run` de `docker` sur `main` réussi après un push, et `workflow_dispatch` avec une entrée `tag`) ;
  - même garde `vars.DEPLOY_ENABLED == 'true'` et même `concurrency` (sans annulation) ;
  - job `deploy` sur `ubuntu-latest`, avec `environment: production` et `permissions: contents: read` ;
  - le job appelle le script `.github/scripts/portainer-deploy.sh <tag>`.
- Le script (squelette ci-dessous) :
  1. lit la version de Portainer et l'affiche ;
  2. lance la sauvegarde par exec (si le conteneur n'existe pas encore, c'est le premier déploiement : il continue) et échoue si `ExitCode != 0` ;
  3. lit la stack, masque toutes les valeurs, **vérifie que `POSTGRES_PASSWORD` et `ENCRYPTION_KEY` sont présents et non vides** (sinon il s'arrête), remplace `HUBLOT_TAG`, puis envoie le redéploiement avec la liste `Env` complète.
- Job `verify`, après `deploy` :
  - attendre que `/version.json` renvoie le tag déployé (au plus 3 minutes) ;
  - puis `/api/health` ;
  - puis `npm run e2e:smoke` ;
  - envoyer le rapport Playwright en cas d'échec.
- Critères :
  - une fusion sur `main` crée un déploiement GitHub « production » réussi, dont le tag est visible dans `/version.json` ;
  - `workflow_dispatch` avec un ancien tag fait revenir en arrière, puis le tag `sha` suivant fait revenir à la normale ;
  - aucun secret n'apparaît dans les journaux du run.

```bash
#!/usr/bin/env bash
# .github/scripts/portainer-deploy.sh <tag> : squelette à valider contre la version installée.
set -euo pipefail
tag="${1:?usage: portainer-deploy.sh <tag>}"
: "${PORTAINER_URL:?}" "${PORTAINER_API_TOKEN:?}" "${PORTAINER_STACK_ID:?}" "${PORTAINER_ENDPOINT_ID:?}"
: "${CF_ACCESS_CLIENT_ID:?}" "${CF_ACCESS_CLIENT_SECRET:?}"
ep="$PORTAINER_ENDPOINT_ID"

api() {  # pas de --retry ici : un PUT rejoué redéploierait deux fois
  curl -sS --fail-with-body --max-time 300 \
    -H "X-API-Key: $PORTAINER_API_TOKEN" \
    -H "CF-Access-Client-Id: $CF_ACCESS_CLIENT_ID" \
    -H "CF-Access-Client-Secret: $CF_ACCESS_CLIENT_SECRET" "$@"
}

echo "Portainer $(api "$PORTAINER_URL/api/system/status" | jq -r .Version)"

# 1. Sauvegarde avant déploiement (absente au premier déploiement)
if exec_id=$(api -X POST -H 'Content-Type: application/json' \
     --data '{"Cmd":["sh","/tmp/hublot-backup.sh"],"AttachStdout":true,"AttachStderr":true}' \
     "$PORTAINER_URL/api/endpoints/$ep/docker/containers/hublot-db-backup-1/exec" | jq -r .Id); then
  api -X POST -H 'Content-Type: application/json' --data '{"Detach":false,"Tty":true}' \
    "$PORTAINER_URL/api/endpoints/$ep/docker/exec/$exec_id/start"
  code=$(api "$PORTAINER_URL/api/endpoints/$ep/docker/exec/$exec_id/json" | jq -r .ExitCode)
  [ "$code" = "0" ] || { echo "::error::Sauvegarde en échec (code $code)"; exit 1; }
else
  echo "::warning::Pas de conteneur de sauvegarde : premier déploiement ?"
fi

# 2. Variables : relire, masquer, contrôler, remplacer HUBLOT_TAG
stack=$(api "$PORTAINER_URL/api/stacks/$PORTAINER_STACK_ID")
jq -r '.Env[]?.value | select(length > 0)' <<<"$stack" | while IFS= read -r v; do echo "::add-mask::$v"; done
for name in POSTGRES_PASSWORD ENCRYPTION_KEY; do
  jq -e --arg n "$name" '.Env | any(.name == $n and (.value | length) > 0)' <<<"$stack" >/dev/null \
    || { echo "::error::$name absent de la stack : déploiement annulé"; exit 1; }
done
env=$(jq --arg tag "$tag" '[.Env[] | select(.name != "HUBLOT_TAG")] + [{"name":"HUBLOT_TAG","value":$tag}]' <<<"$stack")

# 3. Redéploiement Git (Env COMPLET, jamais [])
jq -n --argjson env "$env" '{Env:$env, Prune:true, RepullImageAndRedeploy:true, PullImage:true}' \
  | api -X PUT -H 'Content-Type: application/json' --data @- \
      "$PORTAINER_URL/api/stacks/$PORTAINER_STACK_ID/git/redeploy?endpointId=$ep" >/dev/null
echo "Stack redéployée avec HUBLOT_TAG=$tag"
```

**B7. Le test de version dans la suite de vérification.**
- Dans `frontend/tests/smoke/` : un test qui lit `/version.json` et, si la variable `EXPECTED_VERSION` est définie, vérifie qu'elle correspond.
- Critère : `SMOKE_URL=http://localhost:8081 EXPECTED_VERSION=dev npm run e2e:smoke` passe contre le profil `full`.

**B8. La documentation du pipeline.**
- Créer `docs/CI_CD.md` : chaque workflow, ses déclencheurs, ses jobs, les vérifications exigées, le schéma du flux, et la marche à suivre quand un job est rouge.
- Mettre à jour la section « Mise en production » du README (schéma Portainer, lien vers `docs/DEPLOYMENT.md` et `docs/CI_CD.md`).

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
- `gitleaks` sur chaque PR.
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
- Vérifier la rotation des journaux, et mettre `restart: unless-stopped` partout.
- Documenter la copie des sauvegardes **hors du serveur** (par exemple `rsync` planifié par l'humain vers une autre machine), avec `ENCRYPTION_KEY` et le volume `portainer_data`.
- *Facultatif* : une pile de supervision (Uptime Kuma) en stack Portainer séparée, publiée par le tunnel derrière Cloudflare Access.

**A9. L'exercice de panne.**
*En tant qu'équipe, je veux avoir déjà répété un retour arrière, afin de ne pas le découvrir pendant un vrai incident.*
- Scénario joué par l'humain, guidé par le runbook :
  1. déployer volontairement un tag qui casse la vérification (par exemple une image ancienne) ;
  2. constater l'alerte ;
  3. revenir en arrière avec `workflow_dispatch` ;
  4. mesurer le temps de rétablissement.
- Critère : `docs/RUNBOOK.md` contient le post-mortem de l'exercice.

### Sprint 4 : P9, « Clôture et soutenance »

- **A10** : `docs/OPS_EXPLAINED.md` explique chaque fichier de `deploy/`, chaque Dockerfile et la configuration nginx, puis se termine par « Pièges rencontrés et corrections ».
- **B12** : `docs/CI_EXPLAINED.md` en fait autant pour chaque workflow et script. Le README est finalisé :
  - tableau des PR P0 à P9 ;
  - méthode Agile et DevOps ;
  - retour d'expérience sur les agents Gemini (deux prompts utiles, au moins une erreur corrigée), signalé « À relire et personnaliser par le binôme » ;
  - indicateurs DORA mesurés.
- **Humain** :
  - personnaliser le README ;
  - décider de la visibilité du dépôt ;
  - répéter la démonstration : CRUD, persistance après redémarrage, un déploiement en direct, un retour arrière.

---

## 9. Actions humaines (check-list)

Les agents n'ont aucun accès au serveur, à Portainer, à Cloudflare ni aux réglages GitHub : tout ce qui suit revient à l'humain.

### Avant le sprint 2

- [ ] **Serveur** : suivre les étapes 1 et 2 de `docs/DEPLOYMENT.md` (Docker Engine, plugin Compose, réseau `cloudflare-net`). Ajouter `sudo mkdir -p /srv/hublot/backups`, avec les droits que précisera A2.
- [ ] **Tunnel** : suivre l'étape 3 (cloudflared et la route `hublot.rdubois.eu` vers `http://hublot-web:8080`).
- [ ] **Portainer CE** : installation de référence, à adapter (vérifiez le tag recommandé par la documentation de Portainer au moment de l'installation) :

  ```bash
  docker volume create portainer_data
  docker run -d --name portainer --restart=always \
    --network cloudflare-net \
    -v /var/run/docker.sock:/var/run/docker.sock \
    -v portainer_data:/data \
    portainer/portainer-ce:lts
  ```

  - Pas de `-p` : Portainer n'est joignable que par le tunnel.
  - Créez le compte administrateur **dans les 5 minutes** qui suivent le démarrage. Passé ce délai, Portainer se verrouille : redémarrez le conteneur.
  - Pendant l'installation, vous pouvez y accéder par SSH avec `ssh -L 9443:<IP du conteneur>:9443 serveur`.
- [ ] **Publier Portainer** : dans le tunnel, ajoutez la route `portainer.rdubois.eu` vers le service `HTTPS` `portainer:9443`, avec **No TLS Verify** activé (le certificat de Portainer est autosigné).
- [ ] **Cloudflare Access** : sous Zero Trust > Access > Applications, créez une application *Self-hosted* sur `portainer.rdubois.eu`, avec :
  - une politique **Allow** pour les e-mails du binôme (code à usage unique) ;
  - une politique **Service Auth** pour un jeton de service `github-actions-hublot`. Notez son *Client ID* et son *Client Secret*.
- [ ] **Informations à donner aux agents** (ce ne sont pas des secrets) : la version de Portainer, ainsi que la mémoire et les CPU du serveur.

### Pendant le sprint 2

Ces étapes suivent le guide écrit par A.

- [ ] **Jetons GitHub** :
  - un jeton *fine-grained* en lecture seule sur `Contents`, limité au dépôt, pour la stack Git ;
  - un jeton *classic* `read:packages` pour le registre GHCR.
- [ ] **Portainer** :
  - ajouter le registre `ghcr.io` ;
  - créer la stack Git `hublot` (valeurs de la [section 5.1](#51-la-stack-portainer)) et ses variables (section 5.2) ;
  - lancer le premier « Pull and redeploy » ;
  - noter `PORTAINER_STACK_ID` et `PORTAINER_ENDPOINT_ID` ;
  - créer un jeton d'accès (My account > Access tokens).
- [ ] **GitHub** :
  - créer l'environnement `production`, limité à `main`, avec ou sans relecteurs exigés ;
  - y ajouter les variables et secrets de la [section 5.5](#55-le-côté-github) ;
  - puis créer la variable de dépôt `DEPLOY_ENABLED=true`.
- [ ] **Si une ancienne pile `hublot` tourne hors de Portainer** : l'arrêter **sans** `-v` (`docker compose -p hublot -f deploy/docker-compose.yml down`) avant de créer la stack. Le volume `hublot_prod_pgdata` est conservé.

### À la fin du sprint 1, puis du sprint 3

- [ ] **Protéger `main`** (Settings > Rules ou Branches) :
  - PR obligatoire ;
  - les vérifications de la [section 5.7](#57-les-vérifications-à-exiger-sur-main) ;
  - force push et suppression bloqués ;
  - une approbation de l'autre membre du binôme, si vous le souhaitez.
- [ ] **Cloudflare** : Rocket Loader désactivé (la CSP le refuse), et une exception au Bot Fight Mode pour `/api/health` et `/version.json` si la vérification de la CI est bloquée.
- [ ] **Sauvegardes hors du serveur** : `/srv/hublot/backups`, le volume `portainer_data` et une copie de `ENCRYPTION_KEY`.

---

## 10. Matrice des vérifications

| Moment | Vérification | Où | Bloquant |
|---|---|---|---|
| Chaque PR | lint, format, types, tests unitaires et de composants, e2e avec l'API simulée | `Frontend` | oui |
| Chaque PR | `cargo fmt`, `clippy`, tests backend | `backend` | oui |
| Chaque PR | e2e contre la vraie API (21 scénarios) | `integration` | oui |
| Chaque PR | construction des deux images | `docker` | oui |
| Chaque PR | `docker compose config`, hadolint, shellcheck, actionlint | `Infra lint` (B3) | oui |
| Chaque PR | recherche de secrets | gitleaks (B10) | oui |
| Chaque PR | relecture humaine, Definition of Done cochée | GitHub | oui |
| Fusion sur `main` | publication sur GHCR (`latest`, `sha-<7>`) et scan Trivy | `docker` | oui |
| Déploiement | sauvegarde réussie (`ExitCode` 0) | `deploy` | oui |
| Déploiement | secrets présents dans la stack, redéploiement HTTP 200 | `deploy` | oui |
| Après déploiement | `/version.json` correspond au tag, `/api/health` est OK, `e2e:smoke` (API, format des erreurs, en-têtes de sécurité et CSP, routage, console sans erreur) | `verify` | oui (sinon retour arrière) |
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

- **Déploiement courant** : fusionner une PR sur `main`. Le pipeline `docker` puis `deploy` fait tout, et le déploiement apparaît dans GitHub > Environments > production.
- **Déploiement manuel** : Actions > deploy > Run workflow, avec le tag `sha-xxxxxxx` ou `latest`. En dernier recours, dans Portainer : modifier `HUBLOT_TAG` dans la stack, puis « Pull and redeploy ».
- **Retour arrière** : Run workflow avec le dernier tag `sha` qui fonctionnait. Les tags figurent dans les journaux de `docker` et sur la page des paquets GHCR.
  - Les migrations ne se défont pas : si la version abandonnée en avait appliqué une, il faut aussi **restaurer** la sauvegarde prise juste avant son déploiement.
  - Au déploiement suivant, la CI remet un tag `sha` récent : rien ne reste figé.
- **Restauration** :
  1. arrêter `hublot-api-1` ;
  2. recréer la base ;
  3. réinjecter le fichier `.sql.gz` ;
  4. relancer l'API.

  Procédure destructive, signalée comme telle, et précédée d'une sauvegarde.
- **Incident** :
  1. lire l'alerte et les journaux (Portainer > conteneur > Logs) ;
  2. isoler le commit fautif (`git log`, tag déployé dans `/version.json`) ;
  3. revenir en arrière ;
  4. corriger dans une PR ;
  5. écrire le post-mortem, sans recherche de coupable.

---

## 12. Pièges connus

| Piège | Conséquence | Parade |
|---|---|---|
| Envoyer `"Env": []` (ou une liste partielle) à `git/redeploy` | **tous les secrets de la stack sont effacés**, l'API ne démarre plus | toujours relire, modifier puis renvoyer la liste complète, et refuser d'envoyer si `POSTGRES_PASSWORD` ou `ENCRYPTION_KEY` manque (B6) |
| Laisser `build:` dans le compose de production | si le téléchargement échoue, le serveur tente de compiler (lent, ou échec) | retirer `build:` (A1) |
| Monter un fichier relatif du dépôt dans une stack Git | non pris en charge par Portainer CE (fonction de la version Business) | script écrit au démarrage dans `/tmp` (A2) |
| Mises à jour GitOps activées **et** déploiement par la CI | deux déploiements concurrents, tags incohérents | GitOps désactivé, seule la CI déploie |
| Images GHCR privées sans registre dans Portainer | `pull access denied` | registre `ghcr.io` avec `read:packages`, ou paquets publics |
| Vérifications exigées avec filtres `paths` | une PR de documentation reste bloquée « Expected — Waiting » | job `changes` et conditions `if` (B2) |
| Un `add_header` nginx dans une `location` | les en-têtes de sécurité disparaissent sur cette route | réinclure `security-headers.conf` (A3) |
| Cloudflare Rocket Loader | scripts réécrits, CSP violée, page blanche | le désactiver |
| Bot Fight Mode | la vérification de la CI reçoit un défi Cloudflare | règle d'exception sur `/api/health` et `/version.json` |
| Cloudflare Access sans jeton de service | l'API Portainer renvoie la page de connexion Access (HTML), et `jq` échoue | en-têtes `CF-Access-Client-Id` et `CF-Access-Client-Secret` |
| Création du compte admin Portainer après 5 minutes | Portainer verrouillé | redémarrer le conteneur Portainer |
| Perte de `ENCRYPTION_KEY` | clés Gemini des utilisateurs illisibles | copie hors du serveur |
| `docker compose down -v`, ou suppression de la stack avec ses volumes | **perte de toutes les données** | interdit en production ; le volume a un nom fixe |
| Suite `e2e:integration` lancée contre la production | création de comptes de test en production | jamais : seul `e2e:smoke`, en lecture seule, vise la production |
| `--retry` de curl sur un `PUT` de redéploiement | double déploiement | pas de nouvelle tentative sur les écritures |
| Workflows planifiés d'un dépôt public sans activité pendant 60 jours | GitHub les désactive | relancer `monitor` à la main si nécessaire |
| `cloudflared` géré comme stack Portainer, puis cassé | plus d'accès à Portainer à distance | garder un accès SSH ; laisser cloudflared hors de Portainer, ou le réparer par SSH |

---

## 13. Prompts prêts à coller

Chaque prompt est dans son propre fichier, à coller dans une **session séparée**, ouverte dans **la copie du dépôt propre à l'agent**. Les prompts renvoient à ce document plutôt que de le recopier.

| Agent | Compte | Branche | Prompt |
|---|---|---|---|
| A : Ops / Infra | `Sushi38` | `ops` | [`PROMPT_AGENT_A_OPS.md`](PROMPT_AGENT_A_OPS.md) |
| B : CI / Qualité / Doc | `raphael-dubois` | `ci` | [`PROMPT_AGENT_B_CI.md`](PROMPT_AGENT_B_CI.md) |
