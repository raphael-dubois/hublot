# Mise en production de Hublot (Raspberry Pi ARM64 · Portainer · Cloudflare Tunnel)

Ce guide décrit la mise en production de Hublot sur un **Raspberry Pi sous Debian 64 bits (`linux/arm64`)**, pilotée en local par **Portainer CE** en mode **GitOps Polling**, et publiée sur **https://hublot.rdubois.eu** par un conteneur dédié **Cloudflare Tunnel** sans aucun port ouvert sur Internet.

Pour les opérations courantes, les sauvegardes, les retours arrière et la gestion d'incident, consultez [`docs/RUNBOOK.md`](RUNBOOK.md).

## Ce qu'il vous reste à faire

- [ ] **GitHub & GHCR publics** : vérifier que le dépôt `raphael-dubois/hublot` **et** les deux paquets GHCR (`hublot-api`, `hublot-web`) sont bien en visibilité **Public** ([étape 1](#1-rendre-publics-le-dépôt-et-les-paquets-ghcr)).
- [ ] **Serveur Raspberry Pi** : Docker Engine, rotation globale des journaux à `1m` (`/etc/docker/daemon.json`), réseau `cloudflare-net` et dossier `/var/backups/hublot` ([étape 2](#2-préparer-le-raspberry-pi-debian-arm64)).
- [ ] **Tunnel Cloudflare** : lancer le conteneur dédié `cloudflared` et router uniquement `hublot.rdubois.eu` vers `http://hublot-web:8080` ([étape 3](#3-lancer-le-conteneur-dédié-cloudflared)).
- [ ] **Portainer CE (local / SSH)** : installer Portainer hors de Cloudflare et créer le compte administrateur dans les 5 minutes ([étape 4](#4-installer-portainer-ce-en-local--tunnel-ssh)).
- [ ] **Branche `production` et Stack GitOps** : initialiser `refs/heads/production` après la publication des images `arm64`, puis créer la stack Git `hublot` dans Portainer ([étape 5](#5-créer-la-stack-gitops-hublot-dans-portainer)).
- [ ] **Vérification et persistance** : tester `/api/health`, `/version.json`, puis vérifier la persistance après redémarrage de la stack ([étape 6](#6-vérifier-le-déploiement-et-la-persistance)).
- [ ] **Déploiement continu** : activer `DEPLOY_ENABLED=true` pour que chaque fusion sur `main` arrive en production, puis lancer une première publication ([étape 7](#7-activer-le-déploiement-continu)).
- [ ] **Réglages conseillés** : protection des branches `main` et `production`, Cloudflare, LinkedIn et Gemini ([étape 8](#8-réglages-conseillés)).

---

## Vue d'ensemble

```
navigateur ─HTTPS─> Cloudflare ─tunnel sortant─> cloudflared (conteneur dédié)
                                                      │ réseau Docker cloudflare-net
                                      hublot-web:8080 (nginx : SPA + /version.json + /api)
                                        │ réseau app
                                        └──────────────> hublot-api:8080 (Rust, arm64)
                                                              │ réseau database (interne, sans Internet)
                                                              ├────> db (PostgreSQL 17, volume hublot_prod_pgdata)
                                                              └────> db-backup (/var/backups/hublot)

portainer (127.0.0.1:9443 via tunnel SSH ou LAN, jamais exposé sur Cloudflare ni Internet)
  └─ GitOps Polling (1 min) sortant vers https://github.com/raphael-dubois/hublot (refs/heads/production)
  └─ docker pull sortant vers ghcr.io/raphael-dubois/hublot-{api,web} (manifestes multi-arch amd64 + arm64 publics)
```

| Élément | Rôle |
|---|---|
| `deploy/docker-compose.yml` | pile Portainer `hublot` (`db`, `db-backup`, `api`, `web`) ; aucun `build:` local, logs limités à `1m` |
| Conteneur `cloudflared` | tunnel sortant indépendant de la stack `hublot` ; publie uniquement `hublot.rdubois.eu` |
| Conteneur `portainer` | interface d'administration locale (tunnel SSH ou LAN), jamais exposée publiquement |
| `.github/workflows/docker.yml` | compile nativement `linux/amd64` et `linux/arm64` et publie `:latest` et `:sha-<7>` sur GHCR |
| `.github/workflows/deploy.yml` | après chaque build réussi sur `main`, fige le tag `sha-<7>` sur `production` (via `.github/scripts/gitops-release.sh`), puis vérifie le site public |
| Branche `refs/heads/production` | branche suivie par le GitOps Polling de Portainer (avancée en fast-forward une fois les images prêtes, jamais en `--force`) |

Aucun port entrant public n'est ouvert sur le Raspberry Pi, et aucun jeton GitHub n'est stocké sur le serveur puisque le dépôt et les images GHCR sont publics.

---

## 1. Rendre publics le dépôt et les paquets GHCR

Passer un dépôt GitHub en public **ne rend pas automatiquement publics** les paquets conteneurs déjà créés sur GHCR. Vérifiez les deux :

1. **Dépôt** (déjà public) :
   ```bash
   gh repo view raphael-dubois/hublot --json visibility
   ```
2. **Paquets GHCR (`hublot-api` et `hublot-web`)** :
   - Sur GitHub, ouvrez l'onglet **Packages** du dépôt (ou de votre profil `raphael-dubois`).
   - Cliquez sur **`hublot-api` → Package settings → Danger Zone → Change visibility → Public**.
   - Répétez l'opération pour **`hublot-web`**.

> Tant qu'un paquet reste privé, Portainer échoue au téléchargement avec `pull access denied` ou `unauthorized`. Pour vérifier depuis n'importe quelle machine non connectée à `ghcr.io` :
> `docker manifest inspect ghcr.io/raphael-dubois/hublot-api:latest` doit afficher les deux entrées `amd64` et `arm64`.

---

## 2. Préparer le Raspberry Pi (Debian ARM64)

1. Vérifiez que le système tourne bien en 64 bits (`aarch64`) avec Docker Engine et le plugin Compose :
   ```bash
   uname -m                  # doit afficher : aarch64
   docker compose version
   ```
2. Plafonnez par défaut les journaux de **tous** les conteneurs du serveur à **1 Mo** (3 fichiers maximum) dans `/etc/docker/daemon.json` :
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
3. Créez le réseau externe du tunnel et le dossier des sauvegardes PostgreSQL sous `/var/backups/hublot` (`uid 70` correspond à l'utilisateur `postgres` de l'image `postgres:17-alpine`) :
   ```bash
   sudo docker network create cloudflare-net
   sudo mkdir -p /var/backups/hublot
   sudo chown 70:70 /var/backups/hublot
   sudo chmod 750 /var/backups/hublot
   ```

---

## 3. Lancer le conteneur dédié `cloudflared`

`cloudflared` tourne hors des stacks Portainer pour qu'une manipulation sur une stack applicative ne coupe jamais le tunnel.

1. Dans **Cloudflare Zero Trust → Networks → Tunnels**, créez votre tunnel et copiez son jeton.
2. Sur le Raspberry Pi, enregistrez le jeton dans `/etc/cloudflared/cloudflared.env` en `chmod 600` (évite d'exposer le jeton dans `ps aux` et dans l'historique shell) puis démarrez le conteneur :
   ```bash
   sudo mkdir -p /etc/cloudflared
   sudo sh -c 'umask 077 && echo "TUNNEL_TOKEN=COLLEZ_VOTRE_TOKEN_ICI" > /etc/cloudflared/cloudflared.env'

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
3. Dans le tunnel Cloudflare, onglet **Published application routes**, déclarez **uniquement** Hublot :

   | Champ | Valeur |
   |---|---|
   | Subdomain | `hublot` |
   | Domain | `rdubois.eu` |
   | Service | `HTTP` |
   | URL | `hublot-web:8080` |

---

## 4. Installer Portainer CE en local / tunnel SSH

Portainer n'est branché ni sur `cloudflare-net` ni sur Cloudflare Access.

```bash
sudo docker volume create portainer_data

# 127.0.0.1:9443:9443 : accessible uniquement par tunnel SSH (remplacez par 9443:9443 pour un accès LAN local)
sudo docker run -d \
  --name portainer \
  --restart=always \
  -p 127.0.0.1:9443:9443 \
  -v /var/run/docker.sock:/var/run/docker.sock \
  -v portainer_data:/data \
  portainer/portainer-ce:lts
```

- Depuis votre poste : `ssh -L 9443:127.0.0.1:9443 <utilisateur>@<ip-raspberry>`, puis ouvrez `https://localhost:9443`.
- Créez le compte administrateur **dans les 5 minutes** suivant le premier lancement (si Portainer s'est verrouillé entre-temps : `sudo docker restart portainer`).

---

## 5. Créer la stack GitOps `hublot` dans Portainer

1. **Attendez que le workflow `docker` sur `main` ait terminé** de publier les images multi-architecture (`linux/amd64` et `linux/arm64`), puis initialisez la branche `production` depuis votre poste :
   ```bash
   git fetch origin
   git push origin origin/main:refs/heads/production
   ```
2. Générez vos deux secrets de production (sur votre poste ou sur le Raspberry Pi) :
   ```bash
   openssl rand -hex 24        # -> POSTGRES_PASSWORD (lettres et chiffres uniquement)
   openssl rand -base64 32     # -> ENCRYPTION_KEY (à conserver aussi hors du serveur !)
   ```
3. Dans Portainer, ouvrez l'environnement Docker **local**, puis **Stacks → Add stack → Repository** :

   | Réglage | Valeur |
   |---|---|
   | **Name** | `hublot` |
   | **Repository URL** | `https://github.com/raphael-dubois/hublot` |
   | **Authentication** | **Désactivé** (dépôt public) |
   | **Repository reference** | `refs/heads/production` |
   | **Compose path** | `deploy/docker-compose.yml` |
   | **GitOps updates** | **Activé** |
   | **Mechanism** | **Polling** |
   | **Fetch interval** | **`1m`** |
   | **Re-pull image** | **Activé** |
   | **Force redeployment** | **Désactivé** |

4. Dans **Environment variables**, ajoutez (modèle complet dans [`deploy/.env.example`](../deploy/.env.example)) :

   | Variable | Valeur |
   |---|---|
   | `PUBLIC_URL` | `https://hublot.rdubois.eu` |
   | `POSTGRES_PASSWORD` | valeur générée par `openssl rand -hex 24` |
   | `ENCRYPTION_KEY` | valeur générée par `openssl rand -base64 32` (**gardez-en une copie hors du Raspberry Pi**) |
   | `SESSION_TTL_DAYS` | `30` |
   | `BACKUP_RETENTION_DAYS` | `14` |
   | `JOB_SEARCH_ACCESS` | facultatif : qui peut chercher des offres d'emploi, alertes comprises. `owner` par défaut, le premier compte créé ([explications](JOB_SEARCH_EXPLAINED.md)) |
   | `LA_BONNE_ALTERNANCE_KEY` | facultatif : plus d'offres en alternance ([pas à pas](#la-bonne-alternance)) |
   | `SMTP_HOST`, `SMTP_PORT`, `SMTP_USERNAME`, `SMTP_PASSWORD`, `MAIL_FROM` | facultatif : les alertes par e-mail (étape 8). Sans `SMTP_HOST`, elles ne sont pas proposées |
   | `LINKEDIN_CLIENT_ID`, `LINKEDIN_CLIENT_SECRET` | facultatif (vide = bouton LinkedIn masqué) |

   > **Important :** ne définissez **pas** `HUBLOT_TAG` dans les variables Portainer. En la laissant absente, Portainer utilise automatiquement le tag immuable `${HUBLOT_TAG:-sha-xxxxxxx}` inscrit par le pipeline GitOps sur la branche `refs/heads/production`.

5. Cliquez sur **Deploy the stack**.

---

## 6. Vérifier le déploiement et la persistance

### 6.1 Contrôles techniques

Sur le Raspberry Pi :

```bash
sudo docker ps --filter name=hublot
ls -lh /var/backups/hublot
```

- Les 4 conteneurs (`hublot-db-1`, `hublot-db-backup-1`, `hublot-api-1`, `hublot-web-1`) doivent apparaître `Up (... healthy)`.
- Une première archive `hublot-AAAAMMJJTHHMMSSZ.sql.gz` doit être présente dans `/var/backups/hublot`.

Depuis votre poste :

```bash
curl -fsS https://hublot.rdubois.eu/api/health     # {"status":"ok","database":"ok"}
curl -fsS https://hublot.rdubois.eu/version.json   # {"version":"sha-...","commit":"..."}
SMOKE_URL=https://hublot.rdubois.eu npm --prefix frontend run e2e:smoke
```

### 6.2 Test de persistance (objectif 2 de l'étude de cas)

1. Ouvrez https://hublot.rdubois.eu, créez un compte et ajoutez une candidature.
2. Dans Portainer (**Stacks → hublot**), cliquez sur **Stop this stack**, puis sur **Start this stack**.
3. Rechargez https://hublot.rdubois.eu : votre session, votre compte et votre candidature sont toujours présents dans le volume `hublot_prod_pgdata`.

---

## 7. Activer le déploiement continu

Une fois la stack créée et vérifiée, c'est le workflow `deploy` qui fait avancer `production`. Il ne fait rien tant que la variable `DEPLOY_ENABLED` n'existe pas.

1. Sur GitHub, **Settings → Secrets and variables → Actions → Variables**, créez `DEPLOY_ENABLED` avec la valeur `true` (et, si l'adresse change un jour, `PUBLIC_URL`). Aucun secret n'est nécessaire : le workflow n'utilise que le jeton temporaire `GITHUB_TOKEN`.
2. Lancez une première publication : **Actions → deploy → Run workflow**, branche `main`, champ *tag* laissé vide (le tag `sha-<7>` du dernier commit de `main` est alors utilisé).
3. Le job `Publish on the production branch` vérifie que les images `hublot-api` et `hublot-web` de ce tag existent en `linux/arm64`, puis ajoute sur `production` un commit `chore(deploy): release sha-xxxxxxx` qui remplace `${HUBLOT_TAG:-latest}` par `${HUBLOT_TAG:-sha-xxxxxxx}` dans `deploy/docker-compose.yml`.
4. Dans la minute, Portainer voit ce commit : `db-backup` sauvegarde la base (son `DEPLOYED_TAG` change), puis `api` et `web` passent sur le nouveau tag. Le job `Check the public site` attend jusqu'à 10 minutes que `/version.json` affiche ce tag, puis lance `e2e:smoke`.

Ensuite, chaque fusion sur `main` qui reconstruit les images (workflow `docker`) est publiée de la même façon. Un commit qui ne touche que la documentation ne reconstruit pas d'image et ne déclenche donc aucune publication.

```bash
git fetch origin production
git log --oneline -5 origin/production     # les dernières versions publiées
git show origin/production:deploy/docker-compose.yml | grep 'HUBLOT_TAG:-'
```

---

## 8. Réglages conseillés

- **Protéger `main`** (**Settings → Branches** ou **Rules**) : exigez une Pull Request et les 7 vérifications CI (`fmt, clippy, tests`, `Lint, types, tests, build, e2e`, `Frontend + API (Playwright)`, `hublot-api`, `hublot-web`, `Infra lint`, `db-backup smoke test`), et bloquez le force-push.
- **Protéger `production`** : interdisez le force-push et la suppression sur `refs/heads/production` (le polling Git de Portainer attend uniquement des commits fast-forward). N'y exigez **pas** de Pull Request ni de vérifications : le workflow `deploy` y pousse directement avec `GITHUB_TOKEN`.
- **Cloudflare** :
  - *SSL/TLS → Always Use HTTPS* activé ;
  - *Speed → Rocket Loader* **désactivé** (réécrit les balises `<script>`, refusé par la CSP) ;
  - *Web Analytics* (injection automatique) et *Bot Fight Mode* peuvent rester actifs : la CSP de nginx autorise `https://static.cloudflareinsights.com` et un `nonce` par requête, que Cloudflare recopie sur le script en ligne de ses JavaScript Detections (#47) ;
  - *Security → Security rules → Create rule → Rate limiting rules* : ajoutez une règle qui bloque pendant 10 secondes une adresse IP au-delà de 20 requêtes en 10 secondes (assez pour une classe qui se connecte depuis la même adresse), avec l'expression `http.request.uri.path in {"/api/auth/login" "/api/auth/register"}`. L'offre gratuite permet une règle. Elle arrête un afflux avant le Raspberry Pi ; nginx et l'API gardent leurs propres limites ;
  - *Security → Bot Fight Mode* : ajoutez une exception pour `/api/health` et `/version.json` si les vérifications automatiques depuis GitHub Actions reçoivent un défi Cloudflare.
- **Agents** ([guide](AGENTS_EXPLAINED.md)) : ChatGPT, Claude et les autres viennent de centres de données, comme les robots que Cloudflare arrête. Si l'un d'eux n'arrive pas à se relier alors que le site marche, regardez *Security → Events* : un défi ou un blocage sur `/mcp`, `/oauth/` ou `/.well-known/oauth-` vient de Cloudflare, pas de Hublot. Coupez alors *Bot Fight Mode* : les règles *Skip* [ne s'y appliquent pas](https://developers.cloudflare.com/bots/get-started/bot-fight-mode/).
- **Alertes par e-mail** :
  1. Chez votre hébergeur de courrier, créez une boîte qui ne sert qu'à Hublot, par exemple `alertes@example.com`, avec un long mot de passe.
  2. Relevez son serveur d'envoi (SMTP) et son port : 465 de préférence, sinon 587. La réception (IMAP) ne sert à rien ici.
  3. Dans Portainer, remplissez `SMTP_HOST`, `SMTP_PORT`, `SMTP_USERNAME` et `SMTP_PASSWORD`, puis **Update the stack**. `MAIL_FROM` ne sert que si l'identifiant n'est pas l'adresse d'envoi.
  4. Vérifiez que le domaine a les enregistrements **SPF** et **DKIM** donnés par l'hébergeur : sans eux, les messages finissent dans les indésirables.
  5. Dans Hublot, *Paramètres → Alertes* : activez l'e-mail. Le code doit arriver dans la minute ; sinon, voir le [guide d'exploitation](RUNBOOK.md), section 2.
- **LinkedIn** : déclarez `https://hublot.rdubois.eu/api/auth/linkedin/callback` dans le portail développeur LinkedIn ([guide](LINKEDIN_SETUP.md)), puis ajoutez `LINKEDIN_CLIENT_ID` et `LINKEDIN_CLIENT_SECRET` dans les variables de la stack Portainer.

### La bonne alternance

Le service public de l'alternance réunit les offres de France Travail, de sites partenaires, d'entreprises et de CFA. Avec sa clé, Hublot l'interroge en plus de freehire, seulement pour une recherche d'alternance. Il est gratuit, pour les services gratuits pour les candidats.

1. Ouvrez [votre compte](https://api.apprentissage.beta.gouv.fr/fr/compte/profil) sur l'espace développeurs de La bonne alternance. Une adresse e-mail suffit : un lien de connexion y arrive.
2. Créez une clé de type **Production** (une clé « bac à sable » ne donne que des offres de test), puis copiez-la.
3. Dans Portainer, **Stacks → hublot → Editor → Environment variables**, ajoutez `LA_BONNE_ALTERNANCE_KEY` avec cette clé, sans `Bearer`, puis **Update the stack**. En développement, elle va dans `backend/.env`, avec `JOB_SEARCH_DEMO=false`.
4. Vérifiez : `sudo docker logs hublot-api-1 2>&1 | grep la_bonne_alternance` affiche `la_bonne_alternance: true`. La clé elle-même n'apparaît jamais.

Une clé fausse ou expirée ne bloque rien : freehire répond seul, et les journaux disent `one of the job services failed` avec `401`. Il suffit alors d'en créer une autre.

---

## Dépannage

| Symptôme | Cause probable et résolution |
|---|---|
| `no matching manifest for linux/arm64/v8` | L'image sur GHCR date d'avant le build multi-architecture. Attendez la fin du workflow `docker` sur `main`, puis redéployez la stack dans Portainer. |
| `pull access denied` / `unauthorized` sur `ghcr.io` | Les paquets `hublot-api` ou `hublot-web` sont restés **privés** sur GHCR. Passez-les en **Public** dans *Package settings → Change visibility*. |
| `hublot-db-backup-1` est `unhealthy` et `hublot-api-1` ne démarre pas | Échec de la sauvegarde pré-migration (droits de `/var/backups/hublot` ou disque plein). Vérifiez `sudo docker logs hublot-db-backup-1` et `sudo chown 70:70 /var/backups/hublot && sudo chmod 750 /var/backups/hublot`. |
| Portainer ne prend plus les nouveaux commits de `production` | Un `git push --force` a fait diverger le cache Git interne de Portainer, ou `HUBLOT_TAG` a été fixée en dur dans Portainer. Dans la stack Portainer, désactivez *GitOps updates*, enregistrez, puis réactivez-les. |
| Le job `Publish on the production branch` échoue sur `Image introuvable sur GHCR` | Le tag demandé n'a pas été construit : le workflow `docker` a échoué sur ce commit, ou le tag saisi à la main est faux. Relevez un tag existant dans l'historique de `production` ou dans **Packages**. |
| Le job `Publish on the production branch` échoue au `git push` | Une règle de protection de `production` exige une Pull Request ou des vérifications. Gardez seulement le blocage du force-push et de la suppression (étape 8). |
| Le job `Check the public site` attend 10 minutes puis échoue | Portainer n'a pas pris le nouveau commit (voir la ligne ci-dessus sur le cache Git), l'image `arm64` est encore en téléchargement, ou Cloudflare présente un défi aux runners GitHub (exception *Bot Fight Mode*, étape 8). Vérifiez `/version.json` à la main. |
| « Trop de tentatives en peu de temps » à la connexion ou à l'inscription | Limite par visiteur de nginx (`frontend/nginx/default.conf`) ou règle Cloudflare de l'étape 8. nginx accepte 40 demandes d'un coup depuis une même adresse (une classe derrière la box de l'école), puis 30 connexions et 2 inscriptions par minute. `sudo docker logs hublot-web-1 \| grep ' 429 '` montre les adresses refusées. |
| Erreur Cloudflare `502` ou `1033` | `cloudflared` ne joint pas `hublot-web:8080`. Vérifiez `sudo docker logs cloudflared` et `sudo docker network inspect cloudflare-net` (`cloudflared` et `hublot-web-1` doivent s'y trouver). |
| « Entrer dans la salle » tourne longtemps puis affiche « Le serveur a renvoyé une réponse inattendue » | Cloudflare a coupé la requête au bout de 100 s (page `524` qui n'est pas au format de l'API). Lisez `sudo docker logs hublot-api-1` : chaque ligne `ai call finished` donne l'étape (`first_question`, `next_question`, `speech`, `evaluation`) et sa durée `elapsed_ms`. Depuis #43, l'API répond avant 100 s : une question trop lente devient « Réessayer », une voix trop lente laisse place à la voix du navigateur. |
| « Le service IA ne répond pas » ou « réponse inattendue » dès le début de l'entretien | Souvent un quota gratuit Gemini épuisé. Lisez `sudo docker logs hublot-api-1` : `gemini model skipped` donne le modèle et l'erreur (`429 RESOURCE_EXHAUSTED` = quota), `gemini model answered` celui qui a répondu. Depuis #45, Hublot essaie plusieurs modèles (Flash-Lite d'abord) ; si tous sont saturés, attendez une minute (quota par minute) ou le lendemain (quota par jour), ou changez l'ordre dans `GEMINI_TEXT_MODEL`. |
| Bandeau « Mode démo IA » alors qu'une clé Gemini personnelle est enregistrée | Version d'avant #43 : le bandeau suivait l'absence de `GEMINI_API_KEY` sur le serveur, pas les réglages de l'utilisateur. Les appels utilisaient pourtant bien sa clé. Mettez à jour la stack. |
| Une analyse ou un entretien répond « Ajoutez votre clé Gemini… » | Normal depuis #49 : Hublot n'a plus de clé à lui. La personne crée sa clé gratuite dans Google AI Studio et l'ajoute dans *Paramètres → Hublot AI*. `GEMINI_API_KEY` et `AI_DAILY_QUOTA` peuvent être retirées de Portainer. |
| « Check the public site » échoue sur `violates the following Content Security Policy directive` | Un réglage Cloudflare ajoute un script que la CSP ne connaît pas. Depuis #47, Web Analytics et les JavaScript Detections (Bot Fight Mode) sont autorisés. Pour un autre script (Rocket Loader, Zaraz…), coupez la fonction dans Cloudflare ou ajoutez sa source dans `frontend/nginx/security-headers.conf`, jamais `'unsafe-inline'`. |
| `hublot-api-1` redémarre en boucle | Lisez `sudo docker logs hublot-api-1` : `ENCRYPTION_KEY` manquante/invalide (doit faire 32 octets décodés en base64) ou `POSTGRES_PASSWORD` différent de celui enregistré à l'initialisation du volume `hublot_prod_pgdata`, ou `AI_DEMO_MODE=true` définie dans Portainer (refusé en production depuis #49 : supprimez la variable), ou `JOB_SEARCH_ACCESS` mal écrite, ou `SMTP_HOST` sans `SMTP_USERNAME` ou `SMTP_PASSWORD`. |
| Un agent (ChatGPT, Claude…) n'arrive pas à se relier | Ouvrez `https://<votre site>/.well-known/oauth-protected-resource/mcp` : une page JSON doit s'afficher, avec la bonne adresse (`FRONTEND_URL`). Si c'est l'application qui s'ouvre, l'image `web` est ancienne. Sinon, cherchez un blocage de Cloudflare (étape 8), puis `agent identity not readable` dans `sudo docker logs hublot-api-1`. |
| « La recherche d'offres n'est pas ouverte à votre compte » alors que Hublot est à vous | Le premier compte créé sur le serveur n'est pas le vôtre. Dans les variables de la stack, mettez votre adresse e-mail dans `JOB_SEARCH_ACCESS` et redéployez ([explications](JOB_SEARCH_EXPLAINED.md)). |

## Reproduire la pile de production en local

```bash
docker compose --profile full up --build          # db + api + web (nginx) sur http://localhost:8081
SMOKE_URL=http://localhost:8081 npm --prefix frontend run e2e:smoke
E2E_BASE_URL=http://localhost:8081 npm --prefix frontend run e2e:integration
```

> Ne lancez **jamais** `e2e:integration` contre https://hublot.rdubois.eu : cette suite crée des comptes de test. Seule `e2e:smoke` (100 % lecture seule) vise la production.
