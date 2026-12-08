# Mise en production de Hublot

Ce guide décrit la production sur un serveur Debian, publiée sur **https://hublot.rdubois.eu** par un tunnel Cloudflare, puis les tests et le déploiement automatiques. Tout est prêt dans le dépôt ; il reste les réglages qui ne peuvent se faire que sur le serveur, chez Cloudflare et dans GitHub. Ils sont listés juste en dessous.

## Ce qu'il vous reste à faire

- [ ] **Serveur** : installer Docker Engine et le plugin Compose sur le Debian ([étape 1](#1-préparer-le-serveur-debian)).
- [ ] **Réseau** : créer le réseau Docker `cloudflare-net` ([étape 2](#2-créer-le-réseau-cloudflare-net)).
- [ ] **Cloudflare** : créer le tunnel, lancer le conteneur cloudflared, router `hublot.rdubois.eu` vers `http://hublot-web:8080` ([étape 3](#3-créer-le-tunnel-cloudflare-et-lancer-cloudflared)).
- [ ] **Secrets** : écrire `/srv/hublot/.env` à partir de `deploy/.env.example` ([étape 4](#4-écrire-la-configuration-de-hublot)).
- [ ] **GitHub** : installer le runner auto-hébergé `hublot-prod`, créer l'environnement `production`, puis la variable `DEPLOY_ENABLED=true` ([étape 5](#5-brancher-github-sur-le-serveur)).
- [ ] **Premier déploiement** : fusionner la PR sur `main`, ou lancer le workflow `deploy` à la main ([étape 6](#6-premier-déploiement)).
- [ ] **Facultatif** : LinkedIn en production, clé Gemini, règles de protection de `main`, réglages Cloudflare ([étape 7](#7-réglages-conseillés)).

## Vue d'ensemble

```
navigateur ─HTTPS─> Cloudflare ─tunnel sortant─> cloudflared ─┐
                                                              │ réseau Docker cloudflare-net (partagé)
                                      hublot-web:8080 (nginx) <┘
                                        │  SPA + relais /api        réseau app
                                        └──────────────> hublot-api:8080 (Rust)
                                                              │      réseau database (sans Internet)
                                                              └────> db (PostgreSQL 17, volume hublot_prod_pgdata)
```

| Élément | Où | Rôle |
|---|---|---|
| `deploy/cloudflared/docker-compose.yml` | pile `cloudflared` | le tunnel, partagé par toutes les applications du serveur |
| `deploy/docker-compose.yml` | pile `hublot` | `db`, `api` et `web` ; seul `web` est sur `cloudflare-net` |
| `frontend/Dockerfile`, `frontend/nginx/` | image `hublot-web` | SPA et relais `/api` : une seule origine, comme le proxy Vite en développement |
| `backend/Dockerfile` | image `hublot-api` | l'API ; les migrations s'appliquent au démarrage |
| `.github/workflows/docker.yml` | GitHub | construit les images à chaque PR, les publie sur GHCR à chaque push sur `main` |
| `.github/workflows/deploy.yml` | runner sur le serveur | sauvegarde la base, déploie la nouvelle version, puis vérifie le site public |

Aucun port n'est ouvert sur le serveur : cloudflared et le runner GitHub ouvrent eux-mêmes leurs connexions sortantes. Le HTTPS est assuré par Cloudflare ; à l'intérieur du serveur, tout circule en HTTP sur les réseaux Docker. L'API passe en `APP_ENV=production` : cookies `Secure`, clé de chiffrement obligatoire.

---

## 1. Préparer le serveur Debian

Installez Docker Engine et le plugin Compose depuis le dépôt officiel de Docker ([documentation](https://docs.docker.com/engine/install/debian/)) :

```bash
sudo apt-get update && sudo apt-get install -y ca-certificates curl
sudo install -m 0755 -d /etc/apt/keyrings
sudo curl -fsSL https://download.docker.com/linux/debian/gpg -o /etc/apt/keyrings/docker.asc
sudo chmod a+r /etc/apt/keyrings/docker.asc
echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/debian $(. /etc/os-release && echo "$VERSION_CODENAME") stable" | sudo tee /etc/apt/sources.list.d/docker.list > /dev/null
sudo apt-get update && sudo apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
docker compose version
```

Créez un utilisateur dédié au déploiement, qui fera tourner le runner GitHub :

```bash
sudo adduser --disabled-password --gecos "" hublot-deploy
sudo usermod -aG docker hublot-deploy
sudo mkdir -p /srv/hublot/backups /srv/cloudflared
sudo chown -R hublot-deploy: /srv/hublot
```

> Appartenir au groupe `docker` revient à être administrateur de la machine. Réservez cet utilisateur au déploiement, sans mot de passe ni accès SSH.

Le pare-feu peut tout refuser en entrée, sauf SSH : Hublot n'a besoin d'aucun port entrant.

## 2. Créer le réseau `cloudflare-net`

Ce réseau est créé à la main, une seule fois, pour qu'aucune pile ne le possède. cloudflared et chaque application s'y branchent comme réseau externe.

```bash
docker network create cloudflare-net
```

## 3. Créer le tunnel Cloudflare et lancer cloudflared

1. Dans le tableau de bord Cloudflare : **Zero Trust > Networks > Tunnels > Create a tunnel**, type **Cloudflared**, nom `debian` (par exemple).
2. Cloudflare affiche une commande d'installation contenant `--token eyJ…`. Copiez ce **jeton** et ignorez le reste de la commande : le conteneur de ce dépôt s'en charge.
3. Sur le serveur, depuis une copie du dépôt (ou les deux fichiers de `deploy/cloudflared/`) :

   ```bash
   sudo cp deploy/cloudflared/.env.example /srv/cloudflared/.env
   sudo chmod 600 /srv/cloudflared/.env
   sudo nano /srv/cloudflared/.env          # TUNNEL_TOKEN=eyJ…
   sudo docker compose -p cloudflared --env-file /srv/cloudflared/.env \
     -f deploy/cloudflared/docker-compose.yml up -d
   sudo docker logs cloudflared-cloudflared-1 | grep -i "registered tunnel connection"
   ```

4. Dans le tunnel, onglet **Published application routes** (anciennement **Public hostnames**), ajoutez :

   | Champ | Valeur |
   |---|---|
   | Subdomain | `hublot` |
   | Domain | `rdubois.eu` |
   | Service | `HTTP` |
   | URL | `hublot-web:8080` |

   Cloudflare crée lui-même l'enregistrement DNS `hublot.rdubois.eu`. Le nom `hublot-web` est l'alias du conteneur nginx sur `cloudflare-net` : il ne sera joignable qu'après le premier déploiement (étape 6). D'ici là, le site répond par une erreur Cloudflare 502.

## 4. Écrire la configuration de Hublot

```bash
sudo -u hublot-deploy cp deploy/.env.example /srv/hublot/.env
sudo chmod 600 /srv/hublot/.env
openssl rand -hex 24        # -> POSTGRES_PASSWORD
openssl rand -base64 32     # -> ENCRYPTION_KEY
sudo -u hublot-deploy nano /srv/hublot/.env
```

| Variable | Valeur |
|---|---|
| `PUBLIC_URL` | `https://hublot.rdubois.eu` (déjà rempli) |
| `POSTGRES_PASSWORD` | sortie de `openssl rand -hex 24` (lettres et chiffres seulement : il entre dans une URL) |
| `ENCRYPTION_KEY` | sortie de `openssl rand -base64 32`. **Gardez-en une copie hors du serveur** : la perdre rend illisibles les clés Gemini enregistrées par les utilisateurs |
| `GEMINI_API_KEY` | facultatif : vide = mode démo IA |
| `LINKEDIN_CLIENT_ID`, `LINKEDIN_CLIENT_SECRET` | facultatif (voir l'étape 7) |
| `HUBLOT_TAG` | laisser `latest` : le déploiement automatique fixe lui-même la version |

Ce fichier ne quitte jamais le serveur : GitHub ne voit aucun de ces secrets.

## 5. Brancher GitHub sur le serveur

### 5.1 Le runner auto-hébergé

Le serveur étant sans port entrant, GitHub ne peut pas s'y connecter. C'est un **runner GitHub Actions installé sur le serveur** qui va chercher ses tâches chez GitHub, en sortie.

1. Dans le dépôt : **Settings > Actions > Runners > New self-hosted runner**, choisissez **Linux** et **x64** (ou ARM64 selon le serveur).
2. Sur le serveur, en tant que `hublot-deploy`, exécutez les commandes affichées (téléchargement puis `config.sh`), en ajoutant le label `hublot-prod` :

   ```bash
   sudo -iu hublot-deploy
   mkdir actions-runner && cd actions-runner
   # … commandes « Download » copiées depuis GitHub (curl + tar) …
   ./config.sh --url https://github.com/raphael-dubois/hublot --token <JETON_AFFICHÉ> \
     --name debian-hublot --labels hublot-prod --unattended
   exit
   cd /home/hublot-deploy/actions-runner
   sudo ./svc.sh install hublot-deploy && sudo ./svc.sh start
   ```

3. Le runner apparaît **Idle** dans **Settings > Actions > Runners**, avec les labels `self-hosted`, `Linux` et `hublot-prod`.

> Seul `deploy.yml` utilise ce runner, et uniquement pour `main`. Le dépôt est privé : aucun code extérieur (fork, PR d'inconnu) ne peut s'y exécuter. Ne rendez pas le dépôt public sans retirer ce runner.

### 5.2 L'environnement et la variable

1. **Settings > Environments > New environment** : `production`. Facultatif mais conseillé : **Deployment branches** limité à `main`, et **Required reviewers** pour valider chaque mise en production d'un clic.
2. **Settings > Secrets and variables > Actions > Variables > New repository variable** :

   | Variable | Valeur | Obligatoire |
   |---|---|---|
   | `DEPLOY_ENABLED` | `true` | oui : tant qu'elle manque, le workflow `deploy` ne fait rien |
   | `PUBLIC_URL` | `https://hublot.rdubois.eu` | non (valeur par défaut) |
   | `HUBLOT_ENV_FILE` | `/srv/hublot/.env` | non (valeur par défaut) |
   | `HUBLOT_BACKUP_DIR` | `/srv/hublot/backups` | non (valeur par défaut) |

Aucun secret GitHub n'est nécessaire : le job se connecte à GHCR avec le jeton temporaire de GitHub Actions.

## 6. Premier déploiement

Fusionnez la PR sur `main`. Ensuite, tout s'enchaîne :

1. **docker** construit `hublot-api` et `hublot-web`, puis les publie sur GHCR (`latest` et `sha-<commit>`).
2. **deploy / Deploy on the Debian server**, sur le runner, s'exécute en quatre temps :
   - il sauvegarde la base, s'il y en a déjà une ;
   - il télécharge les images ;
   - il lance `docker compose up --wait`, qui attend que les trois conteneurs soient en bonne santé ;
   - il supprime les anciennes images.
3. **deploy / Check the public site** attend que `https://hublot.rdubois.eu/api/health` réponde, puis lance `npm run e2e:smoke`. Ces tests sont en lecture seule et ne créent aucun compte. Ils vérifient :
   - l'API et sa base, à travers Cloudflare ;
   - les erreurs au format du contrat ;
   - les en-têtes de sécurité, dont la CSP ;
   - le routage côté client ;
   - l'absence de toute erreur dans la console du navigateur.

Pour déployer sans attendre une fusion : **Actions > deploy > Run workflow**, tag `latest`.

Vérifications sur le serveur :

```bash
sudo docker ps --filter name=hublot          # trois conteneurs « healthy »
sudo docker run --rm --network cloudflare-net alpine wget -qO- http://hublot-web:8080/api/health
```

La dernière commande imite cloudflared. Elle doit afficher `{"status":"ok","database":"ok"}`.

### Sans runner (déploiement à la main)

Les images sont privées sur GHCR. Connectez-vous avec un jeton GitHub classique portant la seule permission `read:packages`, puis lancez la pile depuis une copie du dépôt :

```bash
echo <JETON> | docker login ghcr.io -u <utilisateur> --password-stdin
docker compose -p hublot --env-file /srv/hublot/.env -f deploy/docker-compose.yml pull
docker compose -p hublot --env-file /srv/hublot/.env -f deploy/docker-compose.yml up -d --wait
```

Sans GHCR, remplacez `pull` par `build` : les images sont alors compilées sur le serveur (quelques minutes, au moins 2 Go de mémoire).

## 7. Réglages conseillés

- **LinkedIn** : dans l'application LinkedIn ([guide](LINKEDIN_SETUP.md)), ajoutez l'URL de redirection `https://hublot.rdubois.eu/api/auth/linkedin/callback`. Ensuite, remplissez `LINKEDIN_CLIENT_ID` et `LINKEDIN_CLIENT_SECRET` dans `/srv/hublot/.env`, puis relancez le workflow `deploy`.
- **Gemini** : `GEMINI_API_KEY` dans `/srv/hublot/.env` désactive le mode démo.
- **Protéger `main`** : dans **Settings > Branches**, exigez les vérifications `fmt, clippy, tests` (backend), `Lint, types, tests, build, e2e` (frontend), `Frontend + API (Playwright)` (intégration), `hublot-api` et `hublot-web` (docker). Ces workflows ne se lancent que si leurs dossiers changent : une vérification exigée qui ne se lance pas bloque la PR. N'exigez donc que celles qui tournent à chaque fois, ou retirez leurs filtres `paths`.
- **Cloudflare** :
  - **SSL/TLS** : *Always Use HTTPS* activé. Le chiffrement vers le serveur est assuré par le tunnel lui-même.
  - **Cache** : par défaut, Cloudflare ne met pas `/api` en cache, faute d'extension de fichier. N'activez pas de règle « Cache Everything » qui couvrirait `/api/*`.
  - **Rocket Loader** : désactivé. Il réécrit les scripts, ce que la CSP refuse.
  - **Bot Fight Mode** : s'il est actif, il peut bloquer la vérification lancée depuis GitHub. Ajoutez une règle WAF qui l'ignore pour `/api/health`, ou désactivez-le pour ce domaine.
  - **Taille des envois** : la limite de Cloudflare (100 Mo en offre gratuite) dépasse largement celle de Hublot (12 Mio pour une réponse orale).

---

## Sauvegardes et restauration

Chaque déploiement sauvegarde d'abord la base dans `/srv/hublot/backups` (`hublot-<date>.sql.gz`). Les fichiers de plus de 14 jours sont supprimés. Copiez régulièrement ce dossier hors du serveur, avec la clé `ENCRYPTION_KEY`.

```bash
# Sauvegarde à la main
sudo docker exec hublot-db-1 pg_dump -U hublot -d hublot | gzip > hublot-$(date +%F).sql.gz

# Restauration (remplace toutes les données) : arrêter l'API, recréer la base, réinjecter, relancer
sudo docker stop hublot-api-1
sudo docker exec hublot-db-1 psql -U hublot -d postgres -c "DROP DATABASE hublot WITH (FORCE)" -c "CREATE DATABASE hublot OWNER hublot"
gunzip -c hublot-2026-12-08.sql.gz | sudo docker exec -i hublot-db-1 psql -U hublot -d hublot
sudo docker start hublot-api-1
```

Les données vivent dans le volume `hublot_prod_pgdata`, distinct du volume de développement. `docker compose down` le conserve. Seul `docker compose down -v` l'efface : ne l'utilisez jamais en production.

## Revenir à une version précédente

**Actions > deploy > Run workflow**, en saisissant un tag `sha-xxxxxxx` précédent. Les tags figurent dans **Packages > hublot-api**, ou dans les journaux du workflow `docker`.

Les migrations de la base ne se défont pas. Si la version abandonnée en avait appliqué une, restaurez aussi la sauvegarde prise juste avant son déploiement.

## Dépannage

| Symptôme | Piste |
|---|---|
| Erreur Cloudflare 502 ou 1033 | Le tunnel ne joint pas `hublot-web:8080`. Vérifiez `docker logs cloudflared-cloudflared-1`, puis `docker network inspect cloudflare-net` : `cloudflared-1` et `hublot-web-1` doivent y figurer. Vérifiez aussi l'URL de la route (`hublot-web:8080`, service HTTP) |
| JSON « Hublot est momentanément indisponible » (503) | nginx ne joint pas l'API. Lancez `docker ps --filter name=hublot`, puis `docker logs hublot-api-1` |
| L'API redémarre en boucle | Lisez `docker logs hublot-api-1`. Les causes habituelles : `ENCRYPTION_KEY` absente ou invalide, ou mot de passe PostgreSQL différent de celui du volume existant |
| `deploy` reste « Queued » | Le runner est hors ligne. Lancez `sudo /home/hublot-deploy/actions-runner/svc.sh status` |
| `deploy` est « Skipped » | La variable `DEPLOY_ENABLED` ne vaut pas `true`, ou les images n'ont pas été publiées (workflow `docker` en échec) |
| Échec de `docker login ghcr.io` dans le job | Dans **Packages > hublot-api** (et `hublot-web`) **> Package settings > Manage Actions access**, ce dépôt doit avoir l'accès en lecture |
| LinkedIn : « redirect_uri does not match » | L'URL déclarée chez LinkedIn doit être exactement `https://hublot.rdubois.eu/api/auth/linkedin/callback` |
| « Check the public site » échoue | Lisez le rapport Playwright, joint au workflow. Vérifiez aussi le Bot Fight Mode de Cloudflare (étape 7) |

## Essayer la production sur sa machine

```bash
docker compose --profile full up --build          # db + api + web (nginx), http://localhost:8081
SMOKE_URL=http://localhost:8081 npm --prefix frontend run e2e:smoke
E2E_BASE_URL=http://localhost:8081 npm --prefix frontend run e2e:integration
```

Ce sont les mêmes images que sur le serveur, sans cloudflared. La suite d'intégration crée des comptes : ne la lancez jamais contre la production.
