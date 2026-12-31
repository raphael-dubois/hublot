# Le frontend de Hublot, expliqué

Ce document explique le frontend en français simple, pour pouvoir présenter chaque dossier et chaque fichier important à l'oral. Il suit le trajet d'une action, du clic jusqu'à l'API, puis détaille les parties les plus techniques : l'enregistrement audio, la salle d'entretien et l'orbe animée (section 13). Il recense aussi les erreurs réellement commises pendant le développement et leur correction.

Pour la direction artistique (couleurs, polices, règles), voir [`frontend/DESIGN.md`](../frontend/DESIGN.md). Pour l'API, la seule référence est [`docs/API_CONTRACT.md`](API_CONTRACT.md).

## 1. En une phrase

Le frontend est une **application monopage** (SPA) en React, TypeScript strict et Vite. Il n'appelle que des URL relatives `/api/...` : en développement, Vite les transmet au backend Rust ; en mode simulé, MSW y répond à la place du backend.

## 2. Lancer le frontend

```bash
cd frontend
cp .env.example .env
npm install
npm run dev            # http://localhost:5173
```

Deux réglages dans `frontend/.env` :

| Variable | Rôle |
|---|---|
| `VITE_API_PROXY_TARGET` | adresse du backend vers laquelle Vite transmet `/api` (par défaut `http://localhost:8080`) |
| `VITE_USE_MOCKS` | `true` : l'API est simulée dans le navigateur par MSW, aucun backend n'est nécessaire |

En mode simulé, le compte de démonstration `alex@example.com` / `hublot-demo` contient déjà des candidatures, des notes, des réalisations et des entretiens.

Commandes de qualité, toutes exécutées par la CI :

```bash
npm run lint        # ESLint, zéro avertissement
npm run typecheck   # tsc --noEmit
npm test            # Vitest (tests unitaires et de composants)
npm run build       # build de production dans dist/
npm run e2e         # Playwright, contre l'API simulée
npm run e2e:integration   # Playwright, contre la vraie API (section 11)
npm run e2e:smoke   # vérification d'une instance en ligne, en lecture seule
```

## 3. L'arborescence

```
frontend/
├── DESIGN.md              la direction artistique « Ligne d'horizon »
├── index.html             page unique de l'application (langue fr, favicon)
├── public/                fichiers servis tels quels : logo, icônes, manifest.webmanifest (Hublot sur
│                          l'écran d'accueil), sw.js (notifications du téléphone), mockServiceWorker.js
├── scripts/build-logo.mjs export reproductible du logo (npm run build:logo, depuis assets/logo.svg)
├── src/
│   ├── main.tsx           point d'entrée : styles, MSW si VITE_USE_MOCKS=true, rendu
│   ├── App.tsx            fournisseurs (TanStack Query, toasts, routeur), session expirée
│   ├── router.tsx         table des routes, pages chargées à la demande
│   ├── platform.ts        tout ce qui dépend de la plateforme (web ou future app Tauri)
│   ├── api/               client HTTP, types du contrat, hooks par ressource
│   ├── mocks/             backend simulé (MSW) : base en mémoire, IA de démo
│   ├── design/            jetons CSS, styles globaux, polices, composants de base
│   ├── components/        composants partagés : orbe, bulle de Hublot, logo, coque, navigation, jauges
│   ├── motion/            le mouvement : fonctions pures, moteur et variantes de l'orbe
│   ├── features/          une page ou un parcours par dossier (studio/ : en développement seulement)
│   ├── lib/               utilitaires : dates, libellés, typographie, formulaires
│   └── test/              préparation des tests Vitest
├── tests/e2e/             tests Playwright contre l'API simulée (et captures du README)
├── tests/integration/     tests Playwright contre la vraie API (playwright.integration.config.ts)
├── tests/smoke/           vérification après déploiement (playwright.smoke.config.ts)
├── Dockerfile             image de production : build Vite, puis nginx
├── nginx/                 configuration nginx : SPA, relais /api (fichiers envoyés jamais gardés), en-têtes de sécurité, limites de débit
└── .env.example           variables d'environnement documentées
```

### `src/api/` : parler à l'API

| Fichier | Rôle |
|---|---|
| `types.ts` | traduction fidèle du contrat : objets, énumérations (unions de chaînes), corps de requête. Aucun champ inventé. |
| `client.ts` | `request()` et ses raccourcis `api.get/post/put/patch/delete/postForm`. Ajoute `credentials: 'include'` (cookie de session), sérialise le JSON, et transforme toute réponse non 2xx en `ApiError { status, code, message, details }`. Un 401 hors connexion appelle le gestionnaire de session expirée. `download()` sert à l'export RGPD. |
| `keys.ts` | clés de cache de TanStack Query, toutes au même endroit. |
| `queryClient.ts` | réglages du cache : nouvelle tentative seulement pour les erreurs passagères (réseau, 5xx). |
| `auth.ts`, `profile.ts`, `ai.ts`, `applications.ts`, `offerReading.ts`, `notes.ts`, `stories.ts`, `interviews.ts`, `dashboard.ts`, `skills.ts`, `certifications.ts`, `savedFilters.ts`, `comparison.ts`, `messages.ts`, `jobSearch.ts`, `towns.ts`, `notifications.ts`, `alerts.ts`, `account.ts`, `system.ts` | un fichier par ressource du contrat, avec ses hooks `useQuery` (lecture) et `useMutation` (écriture). |

### `src/mocks/` : le backend simulé

| Fichier | Rôle |
|---|---|
| `handlers.ts` | toutes les routes du contrat, avec leurs codes d'erreur, l'isolation des données (404 sur la ressource d'un autre), le cookie de session, l'IA sans clé (`409 AI_NOT_CONFIGURED` hors mode démo) et la validation des WAV. |
| `toolkit.ts` | les outils partagés : réponses au format du contrat, session, IA disponible ou non. |
| `features/*.ts` | les routes ajoutées depuis le sprint P9, un fichier par fonction. |
| `applicationFilter.ts` | filtres, tris et facettes des candidatures, avec les règles et les erreurs de l'API. |
| `db.ts` | base en mémoire, persistée dans `sessionStorage`, avec le compte de démonstration. |
| `demoAi.ts` | l'« IA de démo » : analyses d'offre, histoires STAR, questions et évaluations **déterministes**. `question_audio` vaut toujours `null`. |
| `targetedPractice.ts` | les questions et les notes des compétences visées, avec les règles du backend. |
| `validation.ts`, `time.ts` | validation des corps de requête et dates aux formats du contrat. |
| `browser.ts` / `node.ts` | démarrage de MSW dans le navigateur ou dans les tests. |

### `src/design/` et `src/components/`

- `design/tokens.css` : toutes les couleurs, tailles, espacements et durées (les « jetons »), en clair puis en sombre (`:root[data-theme='dark']`, le thème « Pleine mer »). `tokens.test.ts` mesure les contrastes des deux thèmes. `global.css` : remise à zéro, focus visible, réduction des animations.
- `design/theme.ts` : le thème clair ou sombre. La préférence (`auto`, `light` ou `dark`) est gardée dans le navigateur ; le thème résolu est posé sur `<html>` (`data-theme`) et suit le réglage de l'appareil en mode automatique. `public/theme-init.js`, chargé par `index.html`, applique la même règle avant le premier rendu, sans quoi un écran clair clignoterait avant le sombre.
- `design/components/` : boutons, champs de formulaire, interrupteur, cartes de choix, saisie de tags, panneau latéral (`<dialog>` natif), infobulle « ? » (`InfoTip`, dans la couche supérieure du navigateur), fermeture au clic ailleurs ou avec Échap (`useDismiss`), étapes numérotées (`Steps`), texte à recopier avec son bouton (`CopyText`), confirmation, toasts, états de chargement, d'erreur et vides.
- `components/LogoScene.tsx` : **la bulle, en grand**. Le dessin du logo, avec un soleil dont la hauteur (`sun`, de 0 à 1) dit où en est la personne. La géométrie vient de `logoArt.ts`, partagée avec `LogoMark` et les fichiers `assets/logo*.svg` ; le mouvement est en CSS.
- `components/Orb.tsx` : **l'orbe**, la voix des recruteurs (section 13). `components/SpeechMark.tsx` : **la bulle qui écrit**, le signe de Hublot l'assistant (section 14). `components/Logo.tsx` : le logo « La bulle », dont la géométrie (`logoArt.ts`) est partagée avec `assets/logo.svg`.
- `components/AppShell.tsx` : la coque des pages connectées. `components/Navigation.tsx` : la navigation en deux chapitres (« Votre recherche », « Votre parcours »), écrite une fois et montrée trois fois : dans le rail, dans la barre d'onglets du téléphone et dans son panneau « Plus ». `components/NavIcon.tsx` : ses pictogrammes. `components/useNavCounts.ts` : les nombres, seulement ceux qui appellent un geste.
- `components/NotificationBell.tsx` : la cloche de la coque, avec les dernières notifications. `components/useArrival.ts` : met à jour les recherches et annonce les nouvelles notifications aux lecteurs d'écran.
- `components/ScoreLevel.tsx` : une note sur 100, en petit hublot dont la mer monte avec elle (compatibilité d'une candidature, note d'une compétence).
- `components/ScoreRing.tsx`, `StatusBar.tsx`, `AiKeyStatus.tsx`, `AiErrorNotice.tsx` : jauge de score, répartition des candidatures, rappel « Hublot AI a besoin de votre clé Gemini », erreurs IA avec la bonne sortie (« Ajouter ma clé Gemini »…).
- `components/AtWork.tsx` : « Hublot AI lit cette annonce… », ce que Hublot est en train de faire, avec le trait qui s'écrit.

### `src/features/` : une page par dossier

| Dossier | Contenu |
|---|---|
| `landing/` | page d'accueil, « La ligne » : un trait continu qui dessine sept étapes au fil du défilement (`line/`, section 16) |
| `auth/` | connexion, inscription, bouton LinkedIn, page de retour LinkedIn, gardes de navigation |
| `onboarding/` | assistant en 5 étapes (`schema.ts` : schéma zod et conversion vers `PUT /api/profile`), import du CV (`CvImport.tsx`, `cvMerge.ts`), aussi utilisé par les paramètres ([guide des conseils](ADVICE_EXPLAINED.md)) |
| `dashboard/` | tableau de bord selon la situation : priorités du jour (`Priorities.tsx`, `priorityText.ts`, [guide des conseils](ADVICE_EXPLAINED.md)), phrases personnalisées (`personalization.ts`) |
| `applications/` | kanban, liste, filtres dans l'adresse (`filters.ts`, `FilterPanel.tsx`) et filtres enregistrés, formulaire en panneau latéral, annonce collée (`OfferReader`, `useAutoFill`), doublons (`SimilarApplications`), détail, analyse IA, comparaison de deux annonces (`comparison/`), bilan de la recherche (`review/`), messages à envoyer (`messages/`, [guide des conseils](ADVICE_EXPLAINED.md)) |
| `offers/` | recherches d'offres enregistrées : passer de l'une à l'autre (`SearchSwitcher`), leurs critères, avec un lieu complété pendant la frappe et sa distance (`PlaceField`, `TownInput`), leur alerte (`SearchAlert`) et leurs sites (`SiteChoices`), la réponse et sa liste (`OfferResults`), l'annonce surlignée, l'invitation des comptes sans accès ([guide des offres](JOB_SEARCH_EXPLAINED.md)) |
| `journal/` | journal de bord, éditeur, note privée, extraction STAR |
| `memory/` | mémoire de carrière (cartes STAR) |
| `skills/` | suivi des compétences, certifications et export Excel ([guide des conseils](ADVICE_EXPLAINED.md)) |
| `interviews/` | préparation, salle d'entretien (`room/`), audio (`audio/`), résultats, progression, entretiens réels, compétences à travailler (`FocusSkills`) et leur note (`SkillScores`) ([guide des conseils](ADVICE_EXPLAINED.md)) |
| `ai/` | clé Gemini (partagée par l'onboarding et les paramètres), lecture automatique des annonces et son réglage |
| `agents/` | agents que la personne laisse entrer (ChatGPT, Claude…) : la section des paramètres (`AgentsSection`), les connexions rapides (`connections.ts`), la page d'accord hors de la coque (`AcceptAgentPage`), leurs mots sur Aujourd'hui (`WhileAway`) et à côté d'une offre ou d'une candidature (`LeftWords`), les recherches qu'ils proposent (`SearchProposals`) ([guide des agents](AGENTS_EXPLAINED.md)) |
| `settings/` | paramètres : profil, IA, agents, alertes (`AlertsSection` : l'e-mail et son code, les téléphones), apparence, compte, données |
| `studio/` | le Studio (`/studio`), atelier interne présent seulement en développement : logo, orbe, variantes, et les emplacements de l'entretien, du chatbot et des micro-interactions |

## 4. Le trajet d'un clic : ajouter une candidature

1. **Le formulaire** (`features/applications/ApplicationFormDrawer.tsx`) est géré par **react-hook-form** et validé par un **schéma zod** (`applicationForm.ts`) : l'entreprise et le poste sont obligatoires. Une erreur s'affiche sous le champ, reliée par `aria-describedby`. Avec une clé Gemini, il commence par l'annonce à coller, qui remplit les champs ([guide des conseils](ADVICE_EXPLAINED.md), section 7).
2. À l'envoi, les champs vides deviennent `null` (règle du contrat), puis le hook **`useCreateApplication`** (`api/applications.ts`) lance la mutation.
3. La mutation appelle **`api.post('/applications', corps)`** (`api/client.ts`), qui fait `fetch('/api/applications')` avec le cookie de session.
4. En développement, **le proxy de Vite** (`vite.config.ts`) transmet la requête à `http://localhost:8080`. Le navigateur ne voit qu'une seule origine, `localhost:5173`, donc le cookie `hublot_session` circule sans configuration CORS. En mode simulé, c'est **MSW** qui répond.
5. **Réponse 201** : TanStack Query met la candidature en cache et **invalide** la liste et le tableau de bord, qui se rechargent seuls. Un toast confirme « Candidature ajoutée. ».
6. **Réponse 422** : `applyServerErrors()` (`lib/forms.ts`) place chaque message de `details` sous le champ concerné. Toute autre erreur affiche le `message` du backend, déjà en français.

## 5. TanStack Query, en pratique

TanStack Query garde en **cache** les données du serveur. Chaque lecture a une **clé** (par exemple `['applications', 'list', { status: 'applied' }]`).

- `useQuery` lit les données et gère seul les états de chargement et d'erreur ; deux composants qui demandent la même clé partagent une seule requête.
- `useMutation` écrit, puis **invalide** les clés concernées : le cache se recharge.
- **Mise à jour optimiste** dans le kanban : quand on déplace une carte, la colonne change avant même la réponse du serveur (`onMutate`). En cas d'erreur, on revient à l'état précédent (`onError`).
- `placeholderData: keepPreviousData` garde la liste affichée pendant qu'un nouveau filtre se charge.
- Les erreurs métier (4xx) ne sont jamais réessayées ; les erreurs réseau et 5xx le sont deux fois.

## 6. MSW : développer sans backend

**MSW** (Mock Service Worker) intercepte les requêtes `fetch` au niveau du réseau : l'application ne sait pas qu'elle parle à un faux backend.

- Dans le navigateur, un service worker (`public/mockServiceWorker.js`) reçoit les requêtes et les fait traiter par `src/mocks/handlers.ts`. Il ne démarre que si `VITE_USE_MOCKS=true`, et le code des mocks n'est pas inclus dans le build de production (import dynamique éliminé par Vite).
- Un navigateur n'a qu'un service worker à la fois pour une même adresse. Avec l'API simulée, celui de MSW occupe la place : `lib/phone.ts` n'installe donc pas `public/sw.js`, celui des notifications, et joue l'accord du téléphone.
- Dans les tests Vitest, les **mêmes handlers** tournent dans Node (`src/mocks/node.ts`).
- La base simulée vit dans `sessionStorage` : elle survit à un rechargement et disparaît à la fermeture de l'onglet.
- Pour essayer le parcours LinkedIn sans configuration, exécutez `sessionStorage.setItem('hublot.mock-linkedin', 'true')` dans la console du navigateur, rechargez, puis ouvrez `/login` : le bouton apparaît et une connexion LinkedIn est simulée.
- Le backend simulé doit répondre **comme le vrai** : mêmes règles, mêmes messages, mêmes clés d'erreur, mêmes recruteurs. Sinon, une erreur que l'interface gère mal passe inaperçue (pièges 19 et 20). La suite d'intégration (section 11) joue les mêmes parcours contre l'API Rust et sert de garde-fou.

## 7. Sessions et gardes de navigation

- Le cookie `hublot_session` est `HttpOnly` : le JavaScript ne peut pas le lire. On sait si l'on est connecté en appelant `GET /api/auth/me` (`useMe()`), qui renvoie l'utilisateur ou `null`.
- Les gardes de `features/auth/guards.tsx` sont des routes « layout » :
  - `RequireAuth` renvoie vers `/login?next=...` sans session ;
  - `RequireOnboarded` renvoie vers `/onboarding` tant que l'assistant n'est pas terminé ;
  - `PublicOnly` renvoie les personnes connectées vers l'application.
- Si une session expire en cours d'usage, le client reçoit un 401, vide le cache et renvoie vers `/login` en gardant la page demandée. `safeNext()` n'accepte que des chemins internes, pour qu'un lien piégé ne redirige jamais vers un autre site.

## 8. L'enregistrement audio et l'encodage WAV

Le contrat impose pour les réponses orales un fichier **WAV mono, 16 kHz, PCM 16 bits**. Il est produit sans bibliothèque d'enregistrement :

1. `getUserMedia` ouvre le micro avec l'annulation d'écho et la réduction de bruit (`audio/recorder.ts`).
2. Un `AudioContext` reçoit le son, et un **AudioWorklet** (`audio/recorderWorklet.js`, exécuté dans le fil audio du navigateur) renvoie les échantillons au programme principal par paquets d'environ 4 096.
3. À l'arrêt, `audio/wavEncoder.ts` (TypeScript pur, testé) :
   - **fusionne** les paquets ;
   - **rééchantillonne** de la fréquence de la carte son (souvent 48 kHz) à 16 kHz, en faisant la moyenne de chaque fenêtre (cela évite des sifflements parasites) ;
   - écrit l'**en-tête RIFF** de 44 octets, puis les échantillons convertis en entiers 16 bits.

| Octets | Contenu | Valeur |
|---|---|---|
| 0–3 | « RIFF » | marque du format |
| 4–7 | taille du fichier moins 8 | 36 + taille des données |
| 8–15 | « WAVE », « fmt  » | type et début du bloc de format |
| 20–21 | format | 1 = PCM non compressé |
| 22–23 | canaux | 1 (mono) |
| 24–27 | fréquence | 16 000 |
| 28–31 | octets par seconde | 32 000 |
| 34–35 | bits par échantillon | 16 |
| 36–43 | « data » et taille | 2 octets par échantillon |

4. Le fichier part en `FormData` : `index` (la question en cours), `audio` (un Blob `audio/wav` nommé `answer.wav`) et `duration_ms`.

Pour la **lecture des questions** (`audio/playback.ts`) : si le backend envoie `question_audio`, le WAV en base64 est décodé en Blob et lu par un élément `<audio>` relié à un analyseur, qui anime le hublot. Sinon, `window.speechSynthesis` lit la question avec une voix française ou anglaise selon la langue de l'entretien.

## 9. Le déroulé de la salle d'entretien

La salle (`features/interviews/room/InterviewRoomPage.tsx`) suit une **machine à états** écrite comme une fonction pure, `roomMachine.ts`, couverte par des tests :

```mermaid
stateDiagram-v2
  [*] --> intro
  intro --> speaking: Commencer l'entretien
  speaking --> ready: fin de la question ou « Passer »
  ready --> recording: Répondre (barre d'espace)
  recording --> review: J'ai terminé, difficulté easy
  recording --> sending: J'ai terminé
  review --> ready: Recommencer ma réponse
  review --> sending: Envoyer ma réponse
  ready --> sending: réponse écrite
  sending --> speaking: question suivante
  sending --> failed: erreur réseau ou erreur IA (503)
  failed --> sending: Renvoyer ma réponse (la même)
  sending --> deliberating: dernière réponse
  deliberating --> [*]: POST /finish, puis résultats
```

Points clés :
- **Pas d'écho** : l'enregistrement ne commence qu'après la fin de la question.
- **Rien n'est perdu** : en cas d'échec, la réponse (Blob ou texte) reste en mémoire jusqu'à un envoi réussi.
- **Pas de double envoi** : les appels réseau partent d'un geste (clic, fin d'enregistrement) et jamais d'un effet React, qui s'exécute deux fois en mode strict.
- **Accessibilité** : les états « Claire parle », « Claire vous écoute » et « Claire réfléchit… » sont annoncés par une région `aria-live`. Tout se fait au clavier, la barre d'espace commence et termine la réponse, et le mode écrit reste toujours disponible.
- **Fin** : quand `next_turn` vaut `null`, l'écran « Claire délibère… » s'affiche pendant `POST /finish`, puis les résultats.
- **L'orbe du recruteur** suit la machine : `roomOrbView` (`room/roomOrb.ts`, fonction pure et testée) traduit chaque étape en état de l'orbe et en une courte ligne sous elle (voir la section 13). Quand le bilan est prêt, l'orbe pose sa coche « Bilan prêt » pendant 1,3 s (0,5 s en mouvement réduit), puis les résultats s'ouvrent.

## 10. Accessibilité et adaptation aux écrans

- Les contrastes sont vérifiés (AA) dans `DESIGN.md`, pour le thème clair comme pour le sombre, et le focus est visible partout (contour de 3 px).
- Le thème sombre suit l'appareil (`prefers-color-scheme`) ou le choix fait dans *Paramètres → Apparence*.
- Le glisser-déposer du kanban a une alternative : le sélecteur de statut de chaque carte, utilisable au clavier et au doigt, avec une annonce du déplacement.
- Panneaux et confirmations utilisent l'élément natif `<dialog>` : le focus y reste piégé, la touche Échap ferme, et le focus revient au déclencheur.
- `prefers-reduced-motion` coupe les animations signature (orbe, jauge, lever de soleil).
- La mise en page tient de 360 px de large jusqu'au grand écran.

## 11. Les tests

- **Vitest** (`npm test`) : client API (analyse des erreurs, 401, réseau), encodeur WAV, envoi d'un WAV accepté et d'un WAV à 44,1 kHz refusé, taille maximale d'une réponse orale, machine à états de la salle, formulaire de candidature, note privée, guide de la clé Gemini (trois étapes, clé refusée, clé enregistrée puis supprimée), règles du profil et placement des erreurs du serveur, validation du profil par le backend simulé, page de retour LinkedIn (un message par code), analyse d'offre (clé manquante), dates, typographie et personnalisation (y compris un emploi actuel sans entreprise).
- **Vitest, le mouvement** : bornes, courbes d'accélération (`--ease-tide`), les petits traits (interpolation, rognage), suivi du niveau sonore, voix simulée, puis le moteur de l'orbe (chaque variante dans chaque état, continuité des transitions, voix qui descend le reflet, lumière qui revient par le chemin le plus court, poses fixes du mouvement réduit), son dessin (cadre, soleil coupé par l'horizon, coche) et le composant (une boucle par orbe, rien sans mouvement). Le test du logo vérifie que `LogoMark` et les trois fichiers SVG ont la même géométrie et respectent la palette.
- **Playwright** (`npm run e2e`, contre l'API simulée) :
  - inscription et onboarding, à la main ou à partir d'un CV (`cv-import.spec.ts`) ;
  - candidature déplacée au clavier puis par glisser-déposer ;
  - annonce collée : champs remplis, doublon signalé ; sans clé Gemini, saisie à la main ;
  - bilan de la recherche : une source qui se détache, et les candidatures à compléter ;
  - deux annonces comparées depuis la liste, puis depuis une candidature, et face à face au téléphone ;
  - note privée puis note normale, et extraction STAR ;
  - simulation écrite jusqu'aux résultats ;
  - priorités du jour : un entretien préparé et une relance écrite disparaissent, sur ordinateur et sur téléphone ;
  - réponse orale enregistrée avec le micro factice de Chromium ;
  - LinkedIn simulé, mot de passe, export et suppression du compte ;
  - export Excel, depuis les compétences et depuis les paramètres ;
  - le Studio : une orbe animée bouge, s'arrête hors écran, et reste immobile avec le mouvement réduit ;
  - le mouvement de Hublot (`assistant-motion.spec.ts`) : la fenêtre s'ouvre à la hauteur de l'orbe, sans fondu, et s'y referme en rendant le focus ; l'orbe ne cache jamais la fin du tableau de bord à 1280 et 390 px ; rien ne bouge avec le mouvement réduit ; le Studio mène un faux échange et montre chaque micro-interaction (`studio-motion.spec.ts`).
  - la salle d'entretien suit l'orbe du recruteur (`data-state` : repos, écoute, réflexion, terminé ; immobile en mouvement réduit), et l'entretien simulé du Studio enchaîne ses étapes, se met en pause et change de recruteur.

  Le même lancement produit les captures de `assets/`.
- **Playwright contre la vraie API** (`npm run e2e:integration`, `tests/integration/`). La configuration `playwright.integration.config.ts` démarre l'API (`cargo run`, port 8090, mode démo IA, LinkedIn avec des identifiants factices) et Vite (port 5175, mocks coupés, proxy `/api`). Il suffit que PostgreSQL tourne. Les 25 scénarios passent presque tous par l'interface ; l'API ne sert qu'à semer des données ou à vérifier ce que le backend a enregistré :
  - inscription, onboarding, messages `409` et `401`, déconnexion et session expirée ;
  - CV importé puis relu, fichier trop lourd ou d'un autre format refusé à travers le proxy ;
  - candidatures : filtres et tri appliqués par l'API, analyse d'offre, statut, entretien réel déclaré depuis la fiche, suppression, page introuvable ;
  - annonce collée, lue par l'API, enregistrée, puis reconnue sous une autre écriture ;
  - bilan de la recherche, des premières candidatures à la conclusion, et un entretien déclaré qui change un taux ;
  - deux annonces comparées : l'avis arrive sans clic, est gardé, puis refait quand une annonce change ;
  - journal : note privée jamais envoyée à l'IA, extraction STAR, modification, filtres, suppression ; mémoire de carrière ;
  - entretien écrit jusqu'au bilan, réponse orale acceptée en WAV, reprise et suppression, entretien réel modifié ;
  - profil (règles de l'API vérifiées avant l'envoi), nom, mot de passe, export, suppression du compte, tableau de bord ;
  - compétences : une annonce lue sans clic, un plan coché jusqu'au profil, et rien d'envoyé une fois l'automatisme coupé ;
  - priorités du jour : du profil vide à « Rien d'urgent », puis les actions qui suivent ce que la personne déclare ;
  - export Excel : le fichier reçu est un vrai classeur de cinq feuilles ;
  - LinkedIn : départ vers LinkedIn, connexion annulée et demande expirée, avec les vrais codes du backend.

  Chaque test échoue si l'API a renvoyé une erreur 5xx, même masquée par l'interface. Avec `E2E_BASE_URL`, la suite vise une instance déjà lancée, par exemple la pile Docker derrière nginx, au lieu de démarrer l'API et Vite. La CI la lance à chaque PR (`.github/workflows/integration.yml`).
- **Vérification après déploiement** (`npm run e2e:smoke`, `tests/smoke/`) : en lecture seule contre `SMOKE_URL` (la production par défaut). Elle vérifie l'API et sa base sur le même domaine, les erreurs au format du contrat, les en-têtes de sécurité, le routage côté client et l'absence d'erreur dans la console. Le workflow `deploy` la lance après chaque mise en production.

## 12. Pièges rencontrés et corrections

Erreurs réellement commises pendant le développement, et comment elles ont été corrigées :

1. **TypeScript 7 incompatible avec le linter.** La dernière version de TypeScript (7.0) n'est pas acceptée par `typescript-eslint` (qui exige une version inférieure à 6.1). TypeScript a été épinglé en `~6.0.3`.
2. **Deux serveurs Vite refusés.** Vite 8 interdit un second serveur de dev pour le même projet : Playwright échouait quand `npm run dev` tournait déjà. Solution : port dédié 5174 et option `--bypass-lock`.
3. **API de MSW 3 différente.** `onUnhandledRequest` s'appelle désormais `onUnhandledFrame`, et MSW ne garde pas les cookies sous Node. La session simulée conserve donc aussi son jeton dans la base simulée, pour les tests Vitest.
4. **`erasableSyntaxOnly`.** Cette option interdit `constructor(private body)` : le champ est déclaré explicitement.
5. **Fast Refresh cassé.** Un fichier de composant qui exportait aussi une constante ou un hook (les heures du hublot, `useToast`, `errorMessage`) empêchait le rechargement à chaud. Ces exports ont été déplacés dans leurs propres fichiers.
6. **`watch()` signalé par le compilateur React.** La règle `react-hooks` a signalé `watch()` de react-hook-form utilisé dans un effet ; il a été remplacé par `subscribe()`.
7. **« DevOps » devenait « devOps ».** La phrase « Votre cap : … » mettait l'intitulé en minuscule en ne regardant que la deuxième lettre. Un test l'a révélé ; on regarde désormais tout le premier mot.
8. **Apostrophes mélangées.** Le code mêlait apostrophes droites et typographiques. Tout a été normalisé, et les espaces insécables françaises sont ajoutées par `frenchSpacing()` pour qu'un « ? » ne se retrouve jamais seul en début de ligne.
9. **Analyse d'offre invisible.** Le résultat ne s'affichait qu'après le rechargement de la candidature par la page parente. Le test de composant l'a révélé ; on affiche désormais directement le résultat de la mutation.
10. **`Blob` et `FormData` de jsdom refusés par `fetch`.** Sous jsdom, ces objets viennent de jsdom, et le `fetch` natif de Node les rejette. Le test d'envoi du WAV tourne dans l'environnement `node`.
11. **Micro factice bloqué sous macOS.** En mode headless sur macOS, la première capture micro peut rester bloquée. Le test oral vérifie d'abord la capture et se met en « skip » si elle est impossible ; la CI Linux l'exécute.
12. **Boutons bleus sur fond nuit.** Dans la salle, la règle de variante des boutons était plus spécifique que la classe de la salle. Les sélecteurs de la salle ont été renforcés.
13. **Salle bloquée sur « Claire parle ».** Sans voix de synthèse (navigateur headless), `speechSynthesis` ne signale jamais la fin de la lecture. Des garde-fous ont été ajoutés, et « Passer » termine toujours la lecture.
14. **Espace insécable invisible.** La séquence `\u00a0` tapée dans une commande est devenue un vrai caractère invisible dans un gabarit de chaîne, refusé par ESLint. Elle a été remplacée par l'utilitaire `quoteFr()`.
15. **« 1er tour rh ».** `.toLowerCase()` cassait les sigles. Des tables de libellés « en milieu de phrase » ont été créées.
16. **Double envoi en mode strict.** Les effets React s'exécutent deux fois en développement : un envoi de réponse placé dans un effet serait parti deux fois. Les envois partent donc des gestes de l'utilisateur.
17. **`last_mock_interview` mal compris.** La relecture du backend a montré que le dernier entretien peut être en cours. Le tableau de bord gère maintenant ce cas, et le mock imite le backend.
18. **Worklet intégré en `data:`.** Vite intégrait le worklet audio comme URL `data:` (fichier de moins de 4 Ko), ce qu'une CSP stricte pourrait bloquer. L'import `?url&no-inline` force un vrai fichier.

Pièges trouvés en faisant tourner le frontend contre la vraie API (phase P5) :

19. **Des mocks trop arrangeants.** Pour une année de formation invalide, le backend simulé renvoyait `details: { "education.2.year": … }` ; le vrai renvoie `details: { "education": … }`, comme le permet le contrat. Contre MSW, l'erreur s'affichait sous le champ. Contre l'API, elle disparaissait, et il ne restait que « Certaines informations sont à corriger ». Le backend simulé imite désormais le vrai, et `placeProfileErrors()` montre dans l'alerte l'erreur d'une liste, avec le nom de la section. Les règles du formulaire reprennent celles de l'API (`PROFILE_LIMITS`), pour que l'erreur n'arrive presque jamais.
20. **Des sous-champs `null`.** Le contrat ne disait pas que l'entreprise d'une expérience ou l'établissement d'une formation pouvaient valoir `null`. Le front les typait en `string`, et le tableau de bord aurait écrit « chez null ». Les types suivent désormais l'API, et le contrat le précise.
21. **Un `413` devenu `502`.** Un fichier audio trop lourd recevait bien `413` en appel direct, mais un `502` vide à travers le proxy Vite : le backend répondait avant d'avoir lu tout l'envoi, puis fermait la connexion pendant que le proxy écrivait encore. Le backend lit maintenant l'envoi jusqu'au bout, et la salle compare la taille de l'enregistrement à `max_audio_bytes` avant de l'envoyer.
22. **Des codes LinkedIn inconnus.** Le backend renvoie six codes d'erreur LinkedIn que le contrat ne listait pas (annulation, demande expirée, e-mail absent ou déjà utilisé…). La page de retour affichait pour tous le même message vague. Chaque code a maintenant son message, et le contrat les liste.
23. **`check()` trop pressé.** Les boutons radio de la vue « Liste » et des filtres du journal suivent l'URL, que React Router met à jour dans une transition. Juste après le clic, le bouton n'est pas encore coché, et le `check()` de Playwright échoue. Les tests cliquent donc, puis attendent la requête envoyée à l'API.

Pièges du sprint P7 (logo et première orbe). Les pièges 25, 26, 28 et 29 concernent l'ancien dessin, un rond bleu traversé d'un trait, remplacé depuis par L'Aube (section 13) :

24. **Un trou blanc dans le logo.** La mer profonde était faite de deux sous-tracés (le demi-disque et l'intérieur de la queue) tournant en sens contraire : avec la règle de remplissage par défaut, leur recouvrement s'annulait. Elle est devenue un seul contour.
25. **Des arches au lieu d'une écriture.** Les premières boucles de la réflexion reculaient en bas de la boucle, ce qui dessinait des « m ». Le trait recule désormais en haut de la boucle, comme un « ℓ » cursif ; les captures du Studio l'ont montré.
26. **Des étincelles rejouées.** Une gerbe finie valait 1 ; en quittant « Terminé », l'interpolation de 1 vers 0 la rejouait à rebours. Une gerbe finie vaut maintenant 0.
27. **Une orbe hors écran qui calculait.** La boucle démarrait avant le premier signal de l'IntersectionObserver. Elle attend maintenant ce signal (sauf sans IntersectionObserver, dans les tests).

Pièges du sprint P7 (la salle d'entretien) :

28. **Une hélice en morceaux.** Plus étroite que la forme, l'hélice « Hélice » passait derrière elle en plein milieu : le trait semblait coupé en tronçons. Plus large que la forme, elle l'enveloppe, et on lit enfin un ruban qui tourne autour.
29. **Un anneau en polygone.** Avec une seule ride sinusoïdale à six ou sept lobes, l'anneau d'écoute « Écho » ressemblait à un hexagone, voire à un engrenage. Deux harmoniques qui tournent en sens contraire gardent un bord organique.
30. **Une voix de synthèse sans signal.** `speechSynthesis` ne donne pas accès à l'audio : l'orbe aurait suivi une pulsation régulière, ou rien. `playQuestion` dit maintenant si son niveau est mesuré (`levelSource`) ; sinon, la salle anime l'orbe avec une voix simulée (`createSpeechEnvelope`), propre à chaque recruteur.
31. **« À vous », deux fois.** L'étiquette en pastille « À vous » et l'annonce « À vous : écrivez votre réponse. » se trouvaient toutes deux avec `getByText('À vous')`, qui cherche une sous-chaîne : Playwright refusait l'ambiguïté. Les tests demandent le texte exact. Côté interface, l'étiquette est `aria-hidden` et dit autre chose que l'annonce quand c'est possible (« Micro ouvert » plutôt que « Claire vous écoute »).
32. **Une orbe vide dans le Studio.** Une orbe créée directement dans l'état « Terminé » commence avec une coche pas encore dessinée ; hors écran, sa boucle ne tourne pas, et une capture de toute la page la montre vide. Ce n'est pas un défaut de la salle (on y arrive toujours par une transition) : les enregistrements font défiler chaque grille à l'écran avant de filmer.

Pièges du sprint P7 (mouvement de Hublot et micro-interactions) :

33. **Une fenêtre qui laissait voir la page.** La fenêtre de Hublot apparaissait par un fondu : pendant 0,3 s, la page se voyait à travers. Elle naît maintenant de l'orbe par une découpe ronde, opaque dès la première image. Première version de cette découpe : elle animait aussi la couleur de fond depuis celle du bouton… déjà retiré de la page, donc transparent. Le fond n'est plus animé du tout.
34. **Une orbe qui cachait du contenu.** L'orbe flottante couvrait « Ouvrir le journal » à 1280 px et le bas des pages sur téléphone. La coque expose le mode de Hublot (`data-assistant`) ; quand l'orbe flotte, le contenu lui réserve sa place en bas (zone sûre comprise) et les toasts passent au-dessus d'elle (`:has`).
35. **Le compteur du score et les captures.** Un compteur en JavaScript aurait pu être saisi à mi-course par la capture du README. Il lit la progression de l'animation CSS de l'arc ; une animation terminée d'avance (capture, mouvement réduit) affiche aussitôt le score final.
36. **Des éléments `fixed` dans le Studio.** La fenêtre et l'orbe de Hublot sont `fixed` : dans le Studio, elles seraient sorties du cadre. Un `transform` sur le cadre en fait leur repère, et les hauteurs passent par `--assistant-height` (100dvh par défaut).
37. **Des refs lues pendant le rendu.** Le faux échange du Studio passait ses fonctions (qui lisent des refs) à une fonction d'assemblage pendant le rendu : la règle `react-hooks/refs` l'a refusé. L'objet est construit sur place.

Pièges du thème sombre (son premier dessin, « Quart de nuit », est remplacé depuis par « Pleine mer ») :

38. **Une Encre qui change de camp.** En sombre, l'Encre devient claire et le Papier sombre. Tout ce qui posait l'Encre sur le Ciré (la pastille des relances, le bouton de la salle d'entretien) ou le Papier sur le Large (le texte des boutons) aurait perdu son contraste, et les toasts et avatars, pleins d'Encre, seraient devenus des taches claires. Des jetons de rôle disent ce qui se pose sur une couleur pleine : `--on-cire`, `--on-sea`, `--on-port`, `--solid` et `--on-solid`.
39. **Un logo et une orbe qui auraient pâli.** Le logo prenait son ciel et sa mer dans `--sky` et `--sea`, et l'orbe sa forme dans `--sea` : en sombre, le ciel serait devenu nuit et la forme bleu clair, jusque dans la salle d'entretien. Ils lisent maintenant les couleurs fixes de la marque (`--brand-*`) ; seul le cadre du logo suit l'Encre.
40. **Un écran clair avant le sombre.** Le thème appliqué par React arrive après le premier affichage : l'écran de démarrage clignotait en clair. La CSP refuse les scripts en ligne, donc un petit script du site (`public/theme-init.js`) pose `data-theme` dans le `<head>` ; nginx le sert en `no-cache`, comme `index.html`, puisque son nom ne porte pas d'empreinte.

Pièges de L'Aube (la nouvelle orbe) :

41. **Un olive sorti de nulle part.** Entre le Large et le Ciré, un dégradé passe par un vert olive hors palette. Sur fond clair, le cadre s'efface donc sous la lumière avant qu'elle s'y pose (`--orb-under-light`).
42. **Une lumière qui rembobinait.** Après une longue réflexion, la lumière avait fait plusieurs tours ; en revenant au repos, l'interpolation les refaisait tous à l'envers. Elle prend maintenant l'écart le plus court (`angleGap`).
43. **Des traits invisibles en petit.** Un trait de 1 unité vaut 0,2 px sur une orbe de 24 px. L'épaisseur a un plancher en pixels, et le reflet perd des lignes quand la place manque (`orbDetail`).

Pièges du rafraîchissement (menu, « Pleine mer », « Le Mot ») :

44. **Des barres blanches la nuit.** Les traits d'horizon étaient en `2px solid var(--ink)`. Or l'Encre devient claire en sombre : le trait discret du jour devenait une grosse barre blanche. Une séparation prend maintenant `--horizon` ou `--horizon-line`, jamais la couleur du texte.
45. **Un ancien logo qui survivait.** Le hublot rond d'origine (`Porthole`) avait été remplacé dans la salle, pas ailleurs. Il est supprimé : tout ce qui montre la marque passe par la géométrie de `logoArt.ts` (`LogoMark`, `LogoScene`).
46. **Une bulle qui cachait encore du contenu.** Réserver une place en bas ne suffit que pour la fin de la page : au milieu, la bulle flottante recouvrait un score. Le contenu lui laisse maintenant une colonne sur ordinateur ; sur téléphone et tablette, elle est dans la barre du haut.
47. **Une feuille de style vide dans Vitest.** `tokens.test.ts` lit `tokens.css?raw`, mais Vitest remplace le CSS par une chaîne vide par défaut. Il faut le nommer dans `test.css.include`.
48. **Des éléments cachés derrière les barres du téléphone.** Une barre collée au bas de la page passait sous les onglets, et un titre ouvert par son adresse sous la barre du haut. `global.css` donne un `scroll-padding-block` à la page sous 64rem, et ce qui se colle en bas s'ajoute à `--shell-tabs`.

## 13. L'orbe et le Studio

L'orbe (`components/Orb.tsx`), « L'Aube », est un SVG de quelques éléments : le cadre et sa copie dorée, visible seulement sous la lumière ; le soleil, coupé par l'horizon ; les lignes d'eau, chacune faite de deux bras et d'un reflet ; la coche. Elle ne passe par React qu'au changement d'une prop ; à chaque image, elle écrit directement les attributs qui ont changé. Chaque élément porte un `data-part` (`frame`, `sun`, `check`…), pour les tests.

Le calcul est réparti en couches, toutes pures et testées sauf la dernière :

| Fichier | Rôle |
|---|---|
| `motion/math.ts` | bornes, interpolation, courbes d'accélération, aléatoire déterministe |
| `motion/voice.ts` | suivi du niveau sonore et voix simulée |
| `motion/orb/variants.ts` | les tempéraments : Hublot, son accueil, et une variante par heure du jour (hauteur du soleil, place de la lumière, allure, houle) |
| `motion/orb/poses.ts` | la pose de chaque état : le ciel (cadre, soleil, lumière) et chaque ligne d'eau, selon le temps et le niveau |
| `motion/orb/engine.ts` | le moteur : état courant, fondu des états récents, mémoire d'une demi-seconde du niveau sonore, pose fixe du mouvement réduit |
| `motion/orb/render.ts` | traduction d'une pose en chemins SVG |
| `motion/orb/geometry.ts` | cadrage, épaisseur des traits et nombre de lignes d'eau selon la taille |
| `motion/useFrameLoop.ts` | une boucle `requestAnimationFrame` par orbe, arrêtée hors écran et onglet caché |

Le niveau sonore n'est pas une prop (elle changerait 60 fois par seconde) : l'orbe appelle `getLevel()` à chaque image, et le lisse.

**Ajouter une variante** : une entrée dans `ORB_VARIANTS` (`motion/orb/variants.ts`). Le Studio la montre aussitôt dans chaque état, et les tests du moteur la vérifient. **Ajouter un état** : son nom dans `motion/orb/types.ts`, puis sa pose dans `skyPose` et `waterPose` ; TypeScript signale tout oubli.

**Le Studio** (`features/studio/`) n'existe qu'en développement (`import.meta.env.DEV`) ou avec `VITE_STUDIO=true` : Vite remplace ces valeurs à la compilation, et la page disparaît du build de production. Ses sections sont enregistrées dans `features/studio/sections/index.ts`, une par fichier. L'adresse porte les réglages (`/studio?state=thinking&variant=dusk&tone=day&voice=1`) ; `solo=1` n'affiche que l'orbe et `tour=1` enchaîne les états, ce qui sert aux enregistrements vidéo.

### L'orbe dans la salle d'entretien

La salle (`features/interviews/room/`) affiche le recruteur avec `RecruiterOrb` : l'orbe et une courte ligne en italique, toutes deux décoratives ; l'annonce reste dans la région `aria-live` de la salle.

| Fichier | Rôle |
|---|---|
| `roomOrb.ts` | `roomOrbView` : étape de la salle → état de l'orbe et ligne affichée sous elle (« À vous », « Micro ouvert », « Lecture de votre réponse », « Bilan en préparation », « Bilan prêt ») |
| `recruiterOrb.ts` | type d'entretien → heure du jour → variante d'orbe du recruteur, couleur de son soleil et graine de sa voix simulée |
| `useRecruiterLevel.ts` | le niveau lu à chaque image : audio mesuré du recruteur, ou voix simulée si le navigateur ne fournit pas de signal ; micro pendant la réponse |
| `RecruiterOrb.tsx` | l'orbe et sa ligne, qui garde son dernier texte le temps de s'effacer |

Le Studio montre les cinq recruteurs dans la section « Entretien », avec un entretien simulé (`/studio?recruiter=dusk#interview`) qui utilise la même `roomOrbView` que la salle.

Les autres écrans qui accueillent ou font patienter (connexion, premiers pas, états vides, pages d'erreur) montrent la bulle du logo, `LogoScene`.

## 14. Hublot AI, l'assistant

`features/assistant/` place Hublot dans la coque (`AppShell`) : colonne de droite sur grand écran (`useAssistantDock`, requête `(min-width: 100rem)`), bulle qui ouvre une fenêtre ailleurs, plein écran sur téléphone. La conversation est la même d'un mode à l'autre (`useAssistantChat`).

- **Le flux** : `api/assistant.ts` envoie la question par `fetch` (un `EventSource` ne sait pas faire de `POST`) et lit le corps morceau par morceau. `parseSseChunk` découpe les événements ; un événement coupé entre deux morceaux attend le suivant. Les erreurs avant le flux gardent le format JSON habituel ; un événement `error` devient une `ApiError` ordinaire, affichée par `AiErrorNotice`.
- **La bulle** (`components/SpeechMark.tsx`) suit l'échange : `thinking` jusqu'au premier morceau, `speaking` ensuite (chaque morceau fait monter un niveau qui retombe doucement), `done` à la fin, `error` en cas d'échec. Elle est décorative : une région `role="status"` annonce l'état et la réponse complète.
- **La page lue** : `pageContextFor(pathname)` donne le type de page et, pour une candidature ou des résultats d'entretien, son identifiant. La bande « Hublot AI voit cette page » le dit à la personne.
- **Ce que garde le navigateur** : la colonne repliée ou non, et la dernière conversation ouverte (`localStorage`). Une conversation introuvable (supprimée, ou d'un autre compte) fait repartir d'une page blanche.
- **Le backend simulé** imite le vrai, flux compris (`ReadableStream`), avec la réponse de démonstration du backend.
## 15. Le mouvement de Hublot et les micro-interactions

Hublot AI, l'assistant, est découpé en deux : `Assistant` lit les données (page ouverte, conversation, clé Gemini, prénom) et `AssistantView` les montre, dans l'une des trois dispositions. C'est ce qui permet au Studio de montrer les vrais composants avec un faux échange (`features/studio/sections/chatbot/useFakeChat.ts`, même forme que `useAssistantChat`, aucun appel réseau).

| Fichier | Rôle |
|---|---|
| `motion/assistant/panelTransitions.ts` | ouvrir et fermer un panneau depuis un bouton rond (API Web Animations) : Horizon (celle de l'application), Métamorphose, Tracé, Marée ; rien avec le mouvement réduit |
| `features/assistant/AssistantView.tsx` | les trois dispositions, la transition (seulement si la personne a ouvert), le focus, le signal « réponse prête » |
| `features/assistant/AssistantLauncher.tsx` | la bulle repliée : repos, réaction au survol et au focus, signal « réponse prête » |
| `features/assistant/LiveMark.tsx` | le signe de 56 px dans la conversation, et « Hublot AI réfléchit… » à côté |
| `features/assistant/AssistantWelcome.tsx` | l'accueil, animé une fois par ouverture |
| `features/assistant/AnswerText.tsx` | les mots en fondu et la petite aube au bout pendant le flux |
| `features/assistant/motionOptions.ts` | les variantes de chaque animation et le choix de l'application (`APP_MOTION`) |
| `motion/glyphs.ts`, `components/StrokeGlyph.tsx` | de petits traits animés, comparés à l'orbe dans le Studio : réflexion, erreur qui hésite |
| `motion/pulse.ts` | le niveau « à impulsions » de l'orbe (mots reçus), partagé par `useAssistantChat` et le Studio |
| `components/LogoLoader.tsx`, `components/DrawnCheck.tsx` | le soleil qui se lève dans la bulle, la coche tracée |

L'écran de démarrage vit dans `index.html` (HTML et CSS seulement, avant tout JavaScript) ; un test vérifie qu'il dessine bien le logo de `logoArt.ts`.

## 16. La ligne de la page d'accueil

La page d'accueil (`features/landing/`) est du texte ordinaire, posé autour d'emplacements vides. `JourneyLine` mesure ces emplacements et trace par-dessus une seule ligne, du titre au dernier bouton ([direction artistique](../frontend/DESIGN.md), « La ligne »).

| Fichier | Rôle |
|---|---|
| `line/pen.ts` | le crayon : des courbes de Bézier bout à bout, donc réversibles et faciles à agrandir |
| `line/drawings.ts` | les détours du haut de page et les sept dessins, chacun dans une boîte de 400 × 300, avec la place de son soleil |
| `line/route.ts` | le trajet entier d'après les boîtes mesurées, la longueur atteinte à une hauteur de page (`reachedAt`), la vitesse du tracé (`advance`) |
| `line/JourneyLine.tsx` | la mesure (`ResizeObserver`), le suivi du défilement et l'écriture des attributs |

- **Une étape sur deux se dessine à l'envers.** La ligne arrive par la droite puis par la gauche ; `reversed` parcourt alors le même dessin dans l'autre sens.
- **Aucun rendu React au défilement** : `stroke-dasharray` est écrit directement, et la boucle `requestAnimationFrame` s'arrête dès que la ligne a rejoint le regard. React ne repasse que si la page, un dessin ou le bouton change de taille ; la part déjà tracée est gardée.
- **La ligne est coupée en tronçons** (`sections`), d'un dessin au suivant. Avec un seul chemin, chaque image repeindrait toute la page, et le défilement saccade dans WebKit.
- **Ajouter une étape** : son texte dans `STEPS` (`LandingPage.tsx`) et son dessin dans `DRAWINGS`. `route.test.ts` vérifie qu'il ne se coupe pas et se raccorde aux autres ; le bouton est entouré du bon côté, que le nombre d'étapes soit pair ou impair.
