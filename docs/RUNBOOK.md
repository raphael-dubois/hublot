# Runbook d'exploitation de Hublot

Ce document rassemble les procédures opérationnelles de la production de Hublot (Raspberry Pi Debian ARM64, Portainer CE local, conteneur dédié `cloudflared`, sauvegardes dans `/var/backups/hublot`). En cas d'incident, l'objectif prioritaire est de **minimiser le temps de rétablissement (Time to Restore)**, puis d'en tirer un apprentissage collectif sans recherche de coupable.

Pour l'installation initiale, voir [`docs/DEPLOYMENT.md`](DEPLOYMENT.md).

---

## 1. Contrôles de santé rapides

### Depuis l'extérieur (sans SSH)

```bash
curl -fsS https://hublot.rdubois.eu/api/health     # attendu : {"status":"ok","database":"ok"}
curl -fsS https://hublot.rdubois.eu/version.json   # attendu : {"version":"sha-xxxxxxx","commit":"..."}
```

### Sur le Raspberry Pi (en SSH)

```bash
# État des 4 conteneurs de la stack + cloudflared + portainer
sudo docker ps --format 'table {{.Names}}\t{{.Status}}\t{{.Image}}'

# Dernières sauvegardes PostgreSQL (une par déploiement + une toutes les 24 h)
ls -lht /var/backups/hublot | head -n 10

# Déclencher une sauvegarde immédiate à la demande
sudo docker exec hublot-db-backup-1 /bin/bash /tmp/hublot-backup.sh
```

---

## 2. Accéder à Portainer et consulter les journaux

Portainer n'étant jamais exposé sur Internet, ouvrez un tunnel SSH depuis votre poste :

```bash
ssh -L 9443:127.0.0.1:9443 <utilisateur>@<ip-raspberry>
# Ouvrir ensuite https://localhost:9443 dans votre navigateur
```

Pour lire les journaux directement en SSH (chaque conteneur est plafonné à 3 × 1 Mo) :

```bash
sudo docker logs --tail 100 hublot-api-1
sudo docker logs --tail 100 hublot-web-1
sudo docker logs --tail 100 hublot-db-1
sudo docker logs --tail 100 hublot-db-backup-1
sudo docker logs --tail 100 cloudflared
```

> Les journaux de `nginx` et de `hublot-api` n'enregistrent jamais les query strings (protection des codes OAuth LinkedIn) ni les secrets.

Une ligne `certification registry not updated` dans `hublot-api` n'appelle aucune action : le registre des certifications (data.gouv.fr) n'a pas répondu comme prévu, Hublot garde le sien et réessaie le lendemain. Si elle revient pendant des semaines, le format du registre a sans doute changé : voir [`ADVICE_EXPLAINED.md`](ADVICE_EXPLAINED.md), section 12.

Une ligne `job search failed` non plus : le service d'offres d'emploi n'a pas répondu, et les dernières offres trouvées restent affichées. Si elle revient pendant des jours, voir [`JOB_SEARCH_EXPLAINED.md`](JOB_SEARCH_EXPLAINED.md), section 8.

### Les alertes sur les offres

Le serveur relance deux fois par jour les recherches enregistrées, entre 7 h et 21 h. Chaque passage qui a cherché laisse une ligne `job alerts done`, avec le nombre de recherches et de notifications, jamais ce qui est cherché. Rien dans la journée ? Regardez quand les recherches ont tourné :

```bash
sudo docker logs --since 24h hublot-api-1 2>&1 | grep -E "job alerts|job search failed"
sudo docker exec hublot-db-1 psql -U hublot -d hublot -c \
  "SELECT count(*) AS alertes, min(searched_at) AS plus_ancienne, max(searched_at) AS plus_recente FROM job_searches WHERE alerts;"
```

Une alerte attend normalement la nuit, une recherche faite il y a moins de douze heures, ou le retour d'une personne absente depuis plus de trente jours.

**Les arrêter pour tout le serveur** : dans Portainer, mettez `JOB_SEARCH_ACCESS` à `off` ([changer une variable](DEPLOYMENT.md#changer-une-variable-plus-tard)). La page Offres se ferme aussi ; les recherches et leurs offres restent en base, et reviennent avec l'ancienne valeur. Pour une seule recherche, l'interrupteur de la page Offres suffit.

### Les e-mails et les notifications du téléphone

Chaque minute, le serveur porte les alertes à qui l'a demandé. Un passage qui a envoyé quelque chose laisse une ligne `alerts delivered`, avec leur nombre ; un échec laisse sa raison, jamais une adresse. L'e-mail ne part qu'entre 8 h et midi, une fois par jour, et seulement s'il y a du nouveau.

```bash
sudo docker logs --since 24h hublot-api-1 2>&1 | grep -E "alerts delivered|mail not sent|notification not sent|device cannot be reached"
sudo docker exec hublot-db-1 psql -U hublot -d hublot -c \
  "SELECT count(*) FILTER (WHERE enabled_at IS NOT NULL) AS actifs, count(*) FILTER (WHERE failures > 0) AS en_echec, max(sent_on) AS dernier_message FROM email_alerts;"
```

| Raison dans le journal | Que faire |
|---|---|
| `the mail server answered 535` | Identifiants refusés : vérifiez `SMTP_USERNAME` et `SMTP_PASSWORD` dans Portainer. |
| `the mail server answered 550`, ou un autre code en 5 | Expéditeur ou destinataire refusé : `MAIL_FROM` doit être une adresse de cette boîte. |
| `certificate or encryption was refused` | Le nom de `SMTP_HOST` n'est pas celui du certificat : prenez celui que donne l'hébergeur, pas un alias. |
| `offers no encryption or no known login` | Ce port ne chiffre pas : essayez 465, sinon 587. |
| `unreachable` ou `does not answer` | Nom ou port faux, ou panne chez l'hébergeur : Hublot réessaie tout seul jusqu'à midi. |
| `the service answered` et un nombre | Le service de notifications du téléphone est en panne : Hublot réessaie, au plus toutes les heures. |

**Les e-mails partent mais n'arrivent pas** : regardez les indésirables, puis les enregistrements SPF et DKIM du domaine ([guide de déploiement](DEPLOYMENT.md), étape 8).

**Couper les e-mails pour tout le serveur** : videz `SMTP_HOST` dans Portainer ([changer une variable](DEPLOYMENT.md#changer-une-variable-plus-tard)). Les choix des personnes restent, et reprennent avec lui.

---

## 3. Revenir à une version précédente (Rollback)

### Cas standard : via la branche GitOps `production`

1. Relevez le dernier tag sain `sha-xxxxxxx` dans l'historique de la branche `production` (`git fetch origin production && git log --oneline origin/production`, un commit `chore(deploy): release sha-...` par version publiée) ou dans l'onglet **Packages → `hublot-api`** de GitHub.
2. Lancez **Actions → deploy → Run workflow** depuis `main` avec `tag = sha-xxxxxxx`. Le workflow vérifie que les images existent en `linux/arm64`, ajoute un commit fast-forward sur `production`, puis attend que `/version.json` affiche ce tag et lance `e2e:smoke`. Dans la minute, le poller Portainer bascule sur `sha-xxxxxxx` (après une sauvegarde par `db-backup`).
3. Si GitHub Actions est indisponible mais pas GitHub, publiez le tag depuis votre poste, sans `--force` :
   ```bash
   git fetch origin
   git checkout --detach origin/main
   .github/scripts/gitops-release.sh sha-xxxxxxx HEAD
   ```

> **Attention :** la fusion suivante sur `main` qui reconstruit les images republie automatiquement le dernier tag. Corrigez donc le défaut (ou annulez-le avec `git revert`) avant de fusionner autre chose, ou retirez temporairement `DEPLOY_ENABLED` pendant l'incident.

### Cas de secours local (si GitHub est injoignable)

1. Connectez-vous à Portainer via le tunnel SSH (`https://localhost:9443`).
2. Ouvrez les réglages de **Stacks → hublot** ([changer une variable](DEPLOYMENT.md#changer-une-variable-plus-tard)).
3. Ajoutez temporairement la variable `HUBLOT_TAG=sha-xxxxxxx`, enregistrez, puis redéployez (*Re-pull image and redeploy* coché).
4. **Important :** une fois l'incident résolu et le correctif publié sur `production`, **supprimez** la variable `HUBLOT_TAG` de Portainer pour rendre le pilotage au GitOps automatique.

> **Attention aux migrations SQLx :** les migrations embarquées dans `hublot-api` ne s'annulent pas automatiquement. Si la version fautive a appliqué une nouvelle migration SQL incompatible avec le code précédent, restaurez également la sauvegarde prise par `db-backup` juste avant ce déploiement (section 4).

---

## 4. Sauvegarde hors serveur et restauration PostgreSQL

### 4.1 Copier les sauvegardes hors du Raspberry Pi

Une carte SD ou un SSD local peut tomber en panne : synchronisez régulièrement `/var/backups/hublot` vers une autre machine (et conservez une copie séparée de `ENCRYPTION_KEY`) :

```bash
rsync -avz <utilisateur>@<ip-raspberry>:/var/backups/hublot/ ~/sauvegardes-hublot/
```

### 4.2 Tester une sauvegarde sans toucher à la production (non destructif)

Pour vérifier qu'une archive `.sql.gz` est saine, restaurez-la dans un conteneur PostgreSQL éphémère :

```bash
ARCHIVE="/var/backups/hublot/$(ls -1t /var/backups/hublot | head -n 1)"
sudo docker run --rm -d --name hublot-restore-check -e POSTGRES_PASSWORD=check -e POSTGRES_USER=hublot -e POSTGRES_DB=hublot postgres:17-alpine
sleep 4
gunzip -c "$ARCHIVE" | sudo docker exec -i hublot-restore-check psql -v ON_ERROR_STOP=1 -U hublot -d hublot >/dev/null
sudo docker exec hublot-restore-check psql -U hublot -d hublot -c "SELECT count(*) AS users_count FROM users;"
sudo docker stop hublot-restore-check
```

### 4.3 Restaurer la base de production (**PROCÉDURE DESTRUCTIVE**)

> **AVERTISSEMENT — ACTION DESTRUCTIVE :** cette procédure **écrase l'intégralité des données actuelles** de la base `hublot` par le contenu de l'archive choisie. Exécutez toujours une sauvegarde de l'état courant à l'étape 1 avant de poursuivre.

```bash
# 1. Prendre une sauvegarde de sécurité de l'état actuel avant toute action
sudo docker exec hublot-db-backup-1 /bin/bash /tmp/hublot-backup.sh

# 2. Choisir l'archive à restaurer
ARCHIVE="/var/backups/hublot/hublot-AAAAMMJJTHHMMSSZ.sql.gz"
test -s "$ARCHIVE"

# 3. Arrêter l'API pour figer les connexions applicatives
sudo docker stop hublot-api-1

# 4. Recréer la base proprement puis réinjecter l'archive
sudo docker exec hublot-db-1 psql -U hublot -d postgres \
  -c "DROP DATABASE hublot WITH (FORCE);" \
  -c "CREATE DATABASE hublot OWNER hublot;"
gunzip -c "$ARCHIVE" | sudo docker exec -i hublot-db-1 psql -v ON_ERROR_STOP=1 -U hublot -d hublot

# 5. Redémarrer l'API et vérifier la santé
sudo docker start hublot-api-1
curl -fsS https://hublot.rdubois.eu/api/health
```

---

## 5. Rotation des secrets et réinitialisation du cache GitOps

- **Jeton du tunnel Cloudflare (`TUNNEL_TOKEN`)** : régénérez le jeton dans Cloudflare Zero Trust, mettez à jour `/etc/cloudflared/cloudflared.env` (`chmod 600`), puis recréez le conteneur `cloudflared` (`sudo docker rm -f cloudflared` puis relancez la commande `docker run` du guide de déploiement).
- **Secrets LinkedIn** : modifiez la variable dans Portainer ([changer une variable](DEPLOYMENT.md#changer-une-variable-plus-tard)).
- **Mot de passe de la boîte d'envoi (`SMTP_PASSWORD`)** : changez-le chez l'hébergeur de courrier, puis dans Portainer ([changer une variable](DEPLOYMENT.md#changer-une-variable-plus-tard)). Un e-mail refusé entre les deux repart tout seul.
- **Clé de chiffrement (`ENCRYPTION_KEY`)** : la changer rend illisibles les clés Gemini, que chacun devra saisir à nouveau, et oublie les téléphones, à ajouter de nouveau dans *Paramètres → Alertes*.
- **Mot de passe PostgreSQL (`POSTGRES_PASSWORD`)** : changez d'abord le mot de passe SQL dans le conteneur (`sudo docker exec hublot-db-1 psql -U hublot -d hublot -c "ALTER USER hublot WITH PASSWORD 'NOUVEAU_MDP';"`), puis mettez immédiatement à jour `POSTGRES_PASSWORD` dans Portainer et redéployez la stack.

### Portainer ne suit plus GitHub

Le workflow `deploy` échoue sur « Wait for Portainer to deploy the new version », et `/version.json` montre une ancienne version. Le site, lui, fonctionne. Dans **Stacks → hublot** :

**Le bouton *Pull and redeploy* est là** : le lien existe, il est seulement bloqué.

1. Supprimez la variable `HUBLOT_TAG` si elle existe : elle fixe la version.
2. Cliquez sur **Pull and redeploy**, cochez **Re-pull image and redeploy**, puis cliquez sur **Update**.
3. Coupez puis remettez la surveillance automatique (`Polling`, `1m`). Elle est dans **App Delivery → Sources** depuis Portainer 2.44, et avant dans **GitOps updates**, avec la stack.

**Il y a un onglet *Editor* à la place** : la stack a été détachée de Git, et ne suivra plus rien toute seule.

### Rétablir le lien avec GitHub

Portainer ne sait pas rattacher une stack détachée : il faut la recréer. La base vit dans le volume `hublot_prod_pgdata`, qui reste quand les conteneurs partent. Le site est coupé quelques minutes.

1. Copiez toutes les variables de la stack dans un endroit sûr. Sans `POSTGRES_PASSWORD`, la base ne s'ouvre plus ; sans `ENCRYPTION_KEY`, les clés Gemini enregistrées sont perdues.
2. Faites une sauvegarde, et vérifiez qu'elle n'est pas vide :
   ```bash
   sudo docker exec hublot-db-backup-1 /bin/bash /tmp/hublot-backup.sh
   ls -lh /var/backups/hublot | tail -n 3
   ```
3. Supprimez la stack `hublot`. Si Portainer propose de supprimer aussi les volumes, **refusez**.
4. Vérifiez que la base est toujours là :
   ```bash
   sudo docker volume inspect hublot_prod_pgdata --format '{{.Name}} {{.CreatedAt}}'
   ```
5. Recréez la stack avec les mêmes variables, sans `HUBLOT_TAG` ([guide de déploiement](DEPLOYMENT.md), étape 5, points 3 à 5).

---

## 6. Scénario de crise : « Vendredi 16 h 00 — écriture en base bloquée »

Symptôme : après une mise en production, la consultation fonctionne mais toute création de candidature ou de note renvoie `500 INTERNAL`.

1. **Identifier et analyser (2 min)** :
   - Relever le tag actif : `curl -fsS https://hublot.rdubois.eu/version.json` → ex. `sha-bad1234`.
   - Lire les journaux de l'API : `sudo docker logs --tail 100 hublot-api-1` (repérer l'erreur SQL ou de contrainte).
2. **Isoler le commit fautif (1 min)** :
   - `git log --oneline -n 5 bad1234` pour identifier la PR fusionnée et vérifier si `backend/migrations/` a été modifié.
3. **Rétablir le service — Rollback (2 min)** :
   - Si aucune migration irréversible n'a été jouée : redéployer le tag stable précédent `sha-prev987` (section 3).
   - Si une migration fautive a altéré le schéma : arrêter `hublot-api-1`, restaurer la sauvegarde prise automatiquement par `db-backup` juste avant `sha-bad1234` (section 4.3), puis redéployer `sha-prev987`.
   - Vérifier `curl -fsS https://hublot.rdubois.eu/api/health` et tester une écriture.
4. **Corriger et capitaliser** :
   - Ouvrir une PR sur une branche dédiée avec un test d'intégration reproduisant le bogue (`backend/crates/hublot-api/tests/`), faire relire, puis rédiger le post-mortem ci-dessous.

---

## 7. Modèle de post-mortem (sans recherche de coupable)

À copier dans l'Issue `incident` avant sa clôture :

```markdown
### Post-mortem — [Titre court de l'incident]

- **Date et durée :** AAAA-MM-JJ, de HH:MM à HH:MM UTC (Time to Restore : XX min)
- **Versions :** version fautive `sha-...` → retour arrière vers `sha-...` → correctif `sha-...`
- **Impact :** (ex. création de candidatures indisponible pendant 6 minutes ; aucune perte de données)

#### Chronologie (UTC)
- `HH:MM` — Déploiement de `sha-...` détecté par Portainer.
- `HH:MM` — Alerte / constat du symptôme sur `/api/...`.
- `HH:MM` — Analyse des logs de `hublot-api-1` et décision de rollback.
- `HH:MM` — Retour à `sha-...` confirmé sur `/version.json` et `/api/health`.

#### Cause racine
(Expliquer factuellement le mécanisme technique qui a permis au défaut de franchir la CI.)

#### Ce qui a bien fonctionné
- (ex. sauvegarde pré-déploiement `db-backup` disponible immédiatement, rollback en moins de 2 minutes.)

#### Actions préventives
- [ ] Test automatisé ajouté pour couvrir ce cas (#...)
- [ ] Garde-fou CI ou runbook mis à jour (#...)
```
