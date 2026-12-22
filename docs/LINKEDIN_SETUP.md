# Activer la connexion LinkedIn dans Hublot

Ce guide explique, pas à pas, comment créer l'application LinkedIn qui permet de se connecter à Hublot avec son
compte LinkedIn (« Sign In with LinkedIn using OpenID Connect »). **Sans cette configuration, Hublot fonctionne
normalement** : `GET /api/config` renvoie `"linkedin_enabled": false` et le bouton LinkedIn est masqué.

Hublot ne demande que trois autorisations : `openid`, `profile` et `email` (nom, photo et adresse e-mail).
Aucune publication, aucun accès au réseau ni aux messages.

> Étapes vérifiées le 30/11/2026 dans la documentation officielle de Microsoft/LinkedIn (liens en fin de page).
> L'interface du portail développeur change régulièrement : les libellés peuvent légèrement différer.

---

## 1. Prérequis : une Page LinkedIn

Toute application LinkedIn est **rattachée à une Page LinkedIn** (page d'entreprise) : le portail impose d'en
choisir une à la création, et ce rattachement est **définitif**.

- Si vous administrez déjà une Page (association, projet étudiant…), vous pouvez l'utiliser.
- Sinon, créez-en une depuis LinkedIn : menu **Pour les entreprises** → **Créer une Page LinkedIn**
  (par exemple « Hublot – projet étudiant »).
- Si vous n'êtes pas super administrateur de la Page, son administrateur reçoit une demande d'association à
  approuver (il dispose de 30 jours). Si vous êtes super administrateur, c'est immédiat.

## 2. Créer l'application

1. Ouvrez le portail développeur : <https://www.linkedin.com/developers/apps> puis **Create app**.
2. Renseignez :
   - **App name** : `Hublot (dev)` par exemple ;
   - **LinkedIn Page** : la Page de l'étape 1 ;
   - **App logo** : obligatoire (n'importe quelle image carrée, par exemple le logo de Hublot) ;
   - **Privacy policy URL** : facultatif en développement.
3. Acceptez les conditions et validez avec **Create app**.

## 3. Ajouter le produit OpenID Connect

1. Dans votre application, ouvrez l'onglet **Products**.
2. Sur la ligne **Sign In with LinkedIn using OpenID Connect**, cliquez sur **Request access** et acceptez les
   conditions.
3. Ce produit utilise des permissions « ouvertes » (`openid`, `profile`, `email`) : il est accordé en libre-service,
   sans validation manuelle de LinkedIn.

## 4. Déclarer l'URL de redirection

1. Ouvrez l'onglet **Auth**.
2. Dans la section **OAuth 2.0 settings**, ajoutez à la liste des URL de redirection autorisées
   (**Authorized redirect URLs for your app**) l'adresse exacte utilisée en développement :

   ```
   http://localhost:5173/api/auth/linkedin/callback
   ```

   C'est l'adresse **du frontend** (port 5173) : le proxy Vite transmet `/api/*` au backend. Ainsi, le navigateur
   ne voit qu'une seule origine et les cookies fonctionnent sans configuration supplémentaire.
3. Vérifiez dans la même page que les scopes `openid`, `profile` et `email` apparaissent sous **OAuth 2.0 scopes**.

> **HTTPS** : la documentation LinkedIn demande des URL de redirection en HTTPS. Pour `localhost`, le portail les
> accepte en pratique en HTTP. S'il refuse votre adresse, exposez le frontend en HTTPS (tunnel de type
> `cloudflared` ou `ngrok`) et utilisez cette adresse HTTPS à la fois dans le portail, dans
> `LINKEDIN_REDIRECT_URI` et dans `FRONTEND_URL`.

## 5. Copier les identifiants dans `backend/.env`

Toujours dans l'onglet **Auth**, section **Application credentials** :

- **Client ID** → `LINKEDIN_CLIENT_ID`
- **Primary Client Secret** (cliquez sur l'œil pour l'afficher) → `LINKEDIN_CLIENT_SECRET`

```dotenv
# backend/.env (ce fichier n'est jamais commité)
LINKEDIN_CLIENT_ID=78abcdefghijkl
LINKEDIN_CLIENT_SECRET=WPL_AP1.xxxxxxxxxxxxxxxx.yyyyyyyy==
LINKEDIN_REDIRECT_URI=http://localhost:5173/api/auth/linkedin/callback
```

> Le secret ne doit **jamais** apparaître dans le code, dans un commit ou dans une capture d'écran. S'il a fuité,
> régénérez-le dans l'onglet **Auth** puis mettez à jour `backend/.env`.

## 6. Vérifier

1. Redémarrez l'API : `cd backend && cargo run -p hublot-api`.
2. `curl http://localhost:8080/api/config` doit afficher `"linkedin_enabled": true`.
3. Dans le frontend (`http://localhost:5173`), cliquez sur **Se connecter avec LinkedIn** : LinkedIn demande
   votre accord, puis vous revenez sur `/auth/linkedin/done?status=success&new_user=…&mode=login`.

---

## Comment Hublot utilise LinkedIn

```
Navigateur                  Hublot (API)                              LinkedIn
    │ GET /api/auth/linkedin/start  │                                        │
    │──────────────────────────────▶│ crée state + nonce, cookie signé (10 min)
    │◀────── 302 vers LinkedIn ─────│                                        │
    │───────────────── page d'autorisation (openid profile email) ─────────▶│
    │◀──────────── 302 vers …/callback?code=…&state=… ──────────────────────│
    │ GET /api/auth/linkedin/callback│                                        │
    │──────────────────────────────▶│ vérifie state (anti-CSRF)              │
    │                               │── POST accessToken (code + secret) ───▶│
    │                               │◀─ access_token (+ id_token) ───────────│
    │                               │   vérifie l'id_token : émetteur, audience, expiration, nonce
    │                               │── GET userinfo ───────────────────────▶│
    │                               │◀─ sub, name, picture, email ───────────│
    │◀── 302 vers le frontend + cookie de session ─│                         │
```

- **Connexion** (`mode=login`) : compte déjà lié (même `sub`) → connexion ; sinon un compte sans mot de passe est
  créé (nom et photo repris de LinkedIn). Si un compte Hublot utilise déjà cette adresse, rien n'est lié ni créé
  (`code=CONFLICT`) : Hublot ne vérifie pas les adresses à l'inscription, seule une personne connectée à ce compte
  peut donc y rattacher LinkedIn.
- **Liaison** (`mode=link`, depuis les paramètres, connecté) : le compte LinkedIn est rattaché au compte Hublot.
- **Déliaison** (`DELETE /api/auth/linkedin`) : refusée (`409 CANNOT_UNLINK_ONLY_LOGIN`) tant que le compte n'a pas
  de mot de passe ; il faut d'abord en définir un (`POST /api/auth/password` avec `current_password: null`).
- Le secret et le code ne passent **jamais** par le navigateur côté échange de jeton, et les logs de l'API
  n'enregistrent que le chemin des requêtes (jamais la query string qui contient le `code`).

## Erreurs fréquentes

| Symptôme | Cause probable | Solution |
|---|---|---|
| Page LinkedIn « Redirect_uri doesn't match » ou erreur `invalid_redirect_uri` | L'URL déclarée dans **Auth** diffère de `LINKEDIN_REDIRECT_URI` (port, `http`/`https`, `/` final) | Copier exactement la même URL des deux côtés |
| « Invalid scope » / permissions refusées | Le produit **Sign In with LinkedIn using OpenID Connect** n'est pas ajouté | Onglet **Products** → **Request access** |
| « Client_id doesn't match » | `LINKEDIN_CLIENT_ID` erroné | Recopier le Client ID de l'onglet **Auth** |
| Retour avec `code=LINKEDIN_STATE_INVALID` | Tentative de plus de 10 minutes, retour dans un autre navigateur, ou retour sur `localhost:8080` au lieu de `localhost:5173` (le cookie de tentative n'est pas envoyé) | Recommencer depuis le bouton LinkedIn, en passant par le port 5173 |
| Retour avec `code=LINKEDIN_ERROR` | Code expiré (30 minutes) ou déjà utilisé, secret erroné ou régénéré | Vérifier `LINKEDIN_CLIENT_SECRET`, recommencer ; voir les logs de l'API |
| Retour avec `code=LINKEDIN_CANCELLED` | L'utilisateur a refusé sur LinkedIn | Rien à corriger |
| Retour avec `code=CONFLICT` | Un compte Hublot utilise déjà cette adresse e-mail | Se connecter avec son mot de passe, puis lier LinkedIn depuis les paramètres |
| Retour avec `code=LINKEDIN_ALREADY_LINKED` | Ce compte LinkedIn est déjà lié à un autre utilisateur Hublot | Le délier depuis l'autre compte |
| Retour avec `code=LINKEDIN_EMAIL_MISSING` | LinkedIn n'a pas fourni d'e-mail | Ajouter et confirmer un e-mail sur LinkedIn |
| `404 LINKEDIN_DISABLED` | `LINKEDIN_CLIENT_ID` vide | Compléter `backend/.env` puis redémarrer l'API |

Codes renvoyés au frontend sur `/auth/linkedin/done?status=error&code=…` : `LINKEDIN_STATE_INVALID`,
`LINKEDIN_CANCELLED`, `LINKEDIN_ERROR`, `LINKEDIN_EMAIL_MISSING`, `LINKEDIN_ALREADY_LINKED`, `CONFLICT`,
`UNAUTHENTICATED` (liaison sans session) et `INTERNAL`.

## Sources officielles

- Sign In with LinkedIn using OpenID Connect :
  <https://learn.microsoft.com/en-us/linkedin/consumer/integrations/self-serve/sign-in-with-linkedin-v2>
- Flux « authorization code » (endpoints, paramètres, erreurs) :
  <https://learn.microsoft.com/en-us/linkedin/shared/authentication/authorization-code-flow>
- Obtenir l'accès aux produits (permissions ouvertes) :
  <https://learn.microsoft.com/en-us/linkedin/shared/authentication/getting-access>
- Associer une application à une Page LinkedIn : <https://www.linkedin.com/help/linkedin/answer/a548360>
