# Hublot : contrat d'API v1 (document gelé)

> Ce contrat est **la seule source de vérité** partagée entre l'agent backend et l'agent frontend.
> Il est commité dans `docs/API_CONTRACT.md` sur `main` **avant** le démarrage des agents.
> **Aucun agent ne le modifie.** Si un changement paraît nécessaire, l'agent ouvre une Issue GitHub avec le label `contract` et continue avec le contrat actuel. Seul l'humain met à jour ce fichier.
> Seule tolérance : le backend peut **ajouter** un champ optionnel dans une réponse (jamais en retirer, renommer ou changer de type) et doit le signaler dans la description de sa PR. Le frontend ne doit jamais dépendre d'un champ absent de ce contrat.

---

## 0. Environnement d'exécution (valeurs communes)

| Élément | Valeur |
|---|---|
| Backend (Rust/Axum) | `http://localhost:8080` |
| Frontend (Vite) | `http://localhost:5173` |
| PostgreSQL (Docker) | port hôte `5433` → conteneur `5432`, base `hublot`, utilisateur `hublot`, mot de passe `hublot` |
| Préfixe API | `/api` |
| Proxy de dev | Vite redirige `/api/*` vers `http://localhost:8080` → le navigateur ne voit **qu'une seule origine** (`localhost:5173`), les cookies fonctionnent sans configuration CORS côté front |
| Production (Docker) | `https://hublot.rdubois.eu` : nginx sert le frontend et relaie `/api/*` vers l'API, donc **une seule origine** comme en développement (voir `docs/DEPLOYMENT.md`) |

### Lancement attendu (doit fonctionner tel quel sur une machine neuve avec Docker, Rust et Node LTS)

```bash
# 1. Base de données
docker compose up -d db

# 2. Backend (les migrations s'appliquent automatiquement au démarrage)
cp backend/.env.example backend/.env
cd backend && cargo run -p hublot-api

# 3. Frontend (autre terminal)
cd frontend && cp .env.example .env && npm install && npm run dev
# → ouvrir http://localhost:5173
```

- Hublot n'a pas de clé Gemini à lui : chaque utilisateur ajoute la sienne. Avec `AI_DEMO_MODE=true` (le défaut en développement, refusé en production), un utilisateur **sans clé** obtient des réponses simulées déterministes, et tout le parcours reste utilisable.
- La persistance repose sur le volume Docker nommé `hublot_pgdata`. `docker compose down` conserve les données ; **seul** `docker compose down -v` les efface.

---

## 1. Conventions générales

- **Format :** JSON en UTF-8, clés en `snake_case`.
- **Identifiants :** UUID v4 sous forme de chaîne.
- **Dates et heures :** ISO 8601 en UTC (`"2026-11-30T14:05:00Z"`). **Dates seules :** `"YYYY-MM-DD"`. **Mois seuls** (expériences) : `"YYYY-MM"`.
- **Champs optionnels :** toujours présents dans les réponses, avec la valeur `null` s'ils sont vides (jamais omis), sauf mention contraire.
- **Listes :** `{ "items": [...], "total": <int> }`, paramètres `?limit=` (défaut 50, max 200) et `?offset=` (défaut 0).
- **Création :** `201` + l'objet créé. **Mise à jour :** `PATCH` partiel → `200` + l'objet complet. **Suppression :** `204` sans corps.
- **Isolation :** un utilisateur ne voit **que** ses données. Accéder à la ressource d'un autre utilisateur renvoie `404 NOT_FOUND` (jamais `403`, pour ne pas révéler son existence).
- **Place par compte :** 10 Mo de texte au plus, tous contenus confondus. Au-delà, créer un élément ou en allonger un renvoie `409 CONFLICT`. Lire, raccourcir, supprimer et exporter reste possible, et une simulation déjà commencée peut se terminer.

### 1.1 Authentification
- Cookie de session `hublot_session` : `HttpOnly`, `SameSite=Lax`, `Path=/`, `Secure` en production, durée 30 jours.
- Toutes les routes exigent une session, **sauf** : `GET /api/health`, `GET /api/config`, `POST /api/auth/register`, `POST /api/auth/login`, `GET /api/auth/linkedin/start`, `GET /api/auth/linkedin/callback`.
- Sans session valide : `401 UNAUTHENTICATED`.

### 1.2 Format d'erreur (unique pour toute l'API)
```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Message lisible en français, affichable tel quel à l'utilisateur.",
    "details": { "email": "Adresse e-mail invalide." }
  }
}
```
`details` vaut `null` sauf pour `VALIDATION_ERROR`, où il associe le nom de chaque champ à son message.

Ce nom est celui du champ **de premier niveau** du corps. Une erreur dans un élément de liste ou dans un objet imbriqué est rattachée à la liste ou à l'objet : une année invalide dans la deuxième formation donne `"details": { "education": "L'année doit être comprise entre 1950 et 2100." }`. Le message doit donc se comprendre seul.

| Code | HTTP | Quand |
|---|---|---|
| `VALIDATION_ERROR` | 422 | Corps ou paramètres invalides |
| `UNAUTHENTICATED` | 401 | Pas de session, session expirée, identifiants faux |
| `NOT_FOUND` | 404 | Ressource inexistante ou appartenant à un autre utilisateur |
| `CONFLICT` | 409 | E-mail déjà utilisé, compte plein (« Place par compte » ci-dessus), etc. |
| `NOTE_PRIVATE` | 403 | Action IA demandée sur une note privée |
| `INTERVIEW_FINISHED` | 409 | Réponse envoyée à un entretien terminé ou abandonné |
| `LINKEDIN_DISABLED` | 404 | LinkedIn n'est pas configuré côté serveur |
| `LINKEDIN_ALREADY_LINKED` | 409 | Ce compte LinkedIn est déjà lié à un autre utilisateur |
| `CANNOT_UNLINK_ONLY_LOGIN` | 409 | Délier LinkedIn alors qu'aucun mot de passe n'est défini |
| `LOCAL_AI_DESKTOP_ONLY` | 400 | `provider: "local"` demandé depuis le web |
| `AI_NOT_CONFIGURED` | 409 | Aucune clé Gemini enregistrée (hors mode démo) |
| `AI_KEY_INVALID` | 400 | Clé Gemini personnelle refusée par Google |
| `AI_PROVIDER_ERROR` | 503 | Erreur ou réponse inexploitable de Gemini, sur tous les modèles essayés (503 et pas 502 : Cloudflare remplace les 502 par sa propre page) |
| `JOB_SEARCH_RESERVED` | 403 | Recherche d'offres fermée à ce compte (`JOB_SEARCH_ACCESS`) |
| `JOB_SEARCH_UNAVAILABLE` | 503 | Le service d'offres ne répond pas. Les offres déjà trouvées restent |
| `MAIL_UNAVAILABLE` | 503 | Le serveur n'arrive pas à envoyer d'e-mail pour le moment |
| `PAYLOAD_TOO_LARGE` | 413 | Audio trop lourd |
| `UNSUPPORTED_MEDIA` | 415 | Audio dans un autre format que WAV |
| `RATE_LIMITED` | 429 | Trop de tentatives de connexion, d'inscription ou de changement de mot de passe en peu de temps, ou trop d'exports demandés en même temps. Rien n'est enregistré : réessayer un peu plus tard |
| `INTERNAL` | 500 | Erreur inattendue (aucun détail technique exposé) |

---

## 2. Énumérations

| Nom | Valeurs |
|---|---|
| `situation` | `student`, `job_seeking`, `employed`, `career_change` |
| `contract_type` | `cdi`, `cdd`, `internship`, `apprenticeship`, `freelance`, `other` |
| `experience_level` | `none`, `junior`, `intermediate`, `senior` |
| `application_status` | `wishlist`, `applied`, `interview`, `offer`, `rejected`, `accepted` |
| `application_source` | `linkedin`, `indeed`, `welcome_to_the_jungle`, `company_site`, `referral`, `other` |
| `remote_policy` | `onsite`, `hybrid`, `remote` |
| `note_kind` | `work_journal`, `interview_prep`, `application`, `general` |
| `real_interview_kind` | `hr`, `technical`, `manager`, `case_study`, `other` |
| `real_interview_outcome` | `pending`, `next_round`, `rejected`, `offer` |
| `mock_kind` | `hr`, `technical`, `mixed`, `annual_review`, `salary_negotiation` |
| `mock_difficulty` | `easy`, `standard`, `hard` |
| `mock_status` | `in_progress`, `completed`, `abandoned` |
| `ai_provider` | `own_key`, `local` (`local` est réservé à la future app desktop : refusé sur le web) |
| `language` | `fr`, `en` |
| `criterion_key` | `structure`, `relevance`, `concrete_examples`, `clarity`, `technical_depth`, `motivation_fit`, `negotiation` |
| `assistant_page` | `dashboard`, `offers`, `applications`, `application`, `comparison`, `journal`, `memory`, `skills`, `interviews`, `interview_results`, `settings`, `other` |
| `assistant_role` | `user`, `assistant` |
| `skill_status` | `to_learn`, `learning`, `acquired`, `ignored` |
| `skill_importance` | `required`, `nice_to_have` |
| `certification_source` | `france_competences`, `hublot` |
| `certification_status` | `suggested`, `planned`, `passed`, `dismissed` |
| `message_kind` | `cover_letter`, `follow_up`, `thank_you` |
| `priority_kind` | `follow_up`, `interview_prep`, `thank_you`, `skill`, `apply`, `offers`, `profile` |
| `job_search_access` | `open`, `reserved`, `off` |
| `job_site` | `linkedin`, `hellowork`, `welcome_to_the_jungle`, `cadremploi`, `jobteaser`, `free_work`, `public_service`, `eures`, `la_bonne_alternance`, `company_site`, `other` |
| `notification_kind` | `new_offers` |

---

## 3. Objets

### User
```json
{
  "id": "uuid",
  "email": "alex@example.com",
  "display_name": "Alex Martin",
  "avatar_url": null,
  "has_password": true,
  "linkedin_connected": false,
  "onboarding_completed": false,
  "created_at": "2026-11-30T14:05:00Z"
}
```

### Profile
```json
{
  "situation": "job_seeking",
  "contract_types": ["cdi", "apprenticeship"],
  "target_role": "Développeur backend",
  "experience_level": "junior",
  "location": "Lyon",
  "skills": ["Rust", "PostgreSQL", "Docker"],
  "experiences": [
    { "title": "Développeur stagiaire", "company": "Acme", "start_date": "2025-03", "end_date": "2025-08", "description": "API REST en Rust" }
  ],
  "education": [
    { "degree": "Master 2 Informatique", "school": "Université X", "start_year": 2024, "year": 2026 }
  ],
  "summary": null,
  "current_job": null,
  "interview_language": "fr",
  "updated_at": "2026-11-30T14:05:00Z"
}
```
`current_job` vaut `{ "title": "...", "company": "...", "since": "YYYY-MM" }` ou `null`. Un profil vide existe dès l'inscription, avec des valeurs par défaut : `situation: "job_seeking"`, des tableaux vides, `interview_language: "fr"`, le reste à `null`.

Règles de `PUT /api/profile` (au-delà : `422 VALIDATION_ERROR`, sur le champ de premier niveau). Un texte facultatif vide est enregistré, puis renvoyé, comme `null`.

| Champ | Règle |
|---|---|
| `target_role`, `location` | facultatif, 200 caractères au plus |
| `summary` | facultatif, 5 000 caractères au plus |
| `skills` | 50 compétences au plus, 80 caractères chacune (doublons retirés) |
| `experiences`, `education` | 50 éléments au plus |
| `experiences[].title`, `education[].degree` | **obligatoire**, 200 caractères au plus |
| `experiences[].company`, `education[].school` | facultatif (`null`), 200 caractères au plus |
| `experiences[].start_date`, `experiences[].end_date` | facultatif (`null`), `"YYYY-MM"` ; `end_date: null` = poste en cours |
| `experiences[].description` | facultatif (`null`), 5 000 caractères au plus |
| `education[].start_year` | facultatif (`null`), année de début, entier de 1950 à 2100 ; au plus `year` quand les deux sont donnés |
| `education[].year` | facultatif (`null`), année de fin ou d'obtention, même prévue, entier de 1950 à 2100 ; `year: null` avec un `start_year` = études en cours |
| `current_job.title` | **obligatoire** quand `current_job` n'est pas `null`, 200 caractères au plus |
| `current_job.company` | facultatif (`null`), 200 caractères au plus |
| `current_job.since` | facultatif (`null`), `"YYYY-MM"` |

### AiSettings
```json
{
  "provider": "own_key",
  "has_own_key": false,
  "key_last4": null,
  "local_available": false,
  "mock_mode": false,
  "auto_analysis": true
}
```
`mock_mode` vaut `true` seulement quand le serveur est en mode démo et que l'utilisateur n'a pas de clé. Sur le web, `local_available` vaut toujours `false`. `auto_analysis` (vrai par défaut) : Hublot lance l'IA sans clic pour rester à jour (section 4.4).

### Application (candidature)
```json
{
  "id": "uuid",
  "company": "Acme",
  "job_title": "Développeur backend Rust",
  "contract_type": "cdi",
  "source": "linkedin",
  "offer_url": null,
  "offer_text": null,
  "location": "Lyon",
  "remote_policy": "hybrid",
  "salary": "38-42 k€",
  "status": "applied",
  "applied_at": "2026-11-20",
  "follow_up_at": "2026-11-27",
  "notes": null,
  "match_analysis": null,
  "analysis_todo": false,
  "created_at": "...",
  "updated_at": "..."
}
```
`analysis_todo` vaut `true` quand `offer_text` a été ajouté ou modifié depuis la dernière analyse, ou quand cette analyse date d'avant `MatchAnalysis.skills`. Sans `offer_text`, il vaut `false`. Une analyse ne change pas `updated_at` : seule la personne modifie sa candidature.

Longueurs maximales : 200 caractères pour `company`, `job_title`, `location` et `salary`, 2 048 pour `offer_url`, 5 000 pour `notes`, 50 000 pour `offer_text`.

### ApplicationSummary (candidature dans une liste)
```json
{
  "id": "uuid",
  "company": "Acme",
  "job_title": "Développeur backend Rust",
  "contract_type": "cdi",
  "source": "linkedin",
  "location": "Lyon",
  "remote_policy": "hybrid",
  "salary": "38-42 k€",
  "status": "applied",
  "applied_at": "2026-11-20",
  "follow_up_at": "2026-11-27",
  "score": 78,
  "has_offer_text": true,
  "analysis_todo": false,
  "created_at": "...",
  "updated_at": "..."
}
```
La même candidature sans ses textes longs (`offer_text`, `notes`, `match_analysis`). `score` est celui de l'analyse, ou `null`.

### MatchAnalysis
```json
{
  "score": 78,
  "summary": "Profil solide sur le backend, manque d'expérience Kubernetes.",
  "strengths": ["..."],
  "gaps": ["..."],
  "likely_questions": ["..."],
  "advice": ["..."],
  "skills": [
    { "key": "kubernetes", "name": "Kubernetes", "importance": "required", "covered": false }
  ],
  "analyzed_at": "..."
}
```
`skills` : les compétences demandées par l'annonce, 15 au plus, les plus importantes d'abord. `key` identifie la compétence dans tout Hublot (`Skill.key`). `covered` dit si le profil la couvrait au moment de l'analyse.

### ExtractedOffer (annonce lue par l'IA)
```json
{
  "company": "Acme",
  "job_title": "Développeur backend Rust",
  "contract_type": "cdi",
  "location": "Lyon",
  "remote_policy": "hybrid",
  "salary": "38-42 k€"
}
```
Un champ que l'annonce ne donne pas vaut `null`.

### OfferComparison (comparaison de deux candidatures)
```json
{
  "first_id": "uuid",
  "second_id": "uuid",
  "preferred_id": "uuid",
  "summary": "Acme correspond mieux à votre profil ; Boréal paie davantage.",
  "points": [
    { "topic": "Rémunération", "preferred_id": "uuid", "comment": "..." }
  ],
  "questions": ["..."],
  "outdated": false,
  "compared_at": "..."
}
```
`first_id` et `second_id` reviennent toujours dans le même ordre pour une même paire, quel que soit celui de la demande. `preferred_id` vaut l'un des deux, ou `null` (aucune ne se détache). `points` : de 3 à 7 critères. `questions` : ce qu'il faut demander aux entreprises pour trancher. `outdated` vaut `true` si l'une des candidatures a été modifiée ou analysée depuis.

### SavedFilter (filtre enregistré)
```json
{
  "id": "uuid",
  "name": "CDI en télétravail",
  "query": "contract_type=cdi&remote_policy=remote",
  "created_at": "...",
  "updated_at": "..."
}
```
`query` reprend les filtres et le tri de `GET /api/applications` (sans `view`, `limit` ni `offset`).

### ApplicationMessage (message prêt à envoyer)
```json
{
  "id": "uuid",
  "application_id": "uuid",
  "kind": "follow_up",
  "subject": "Ma candidature au poste de développeur backend",
  "body": "...",
  "created_at": "...",
  "updated_at": "..."
}
```
`subject` (200 caractères au plus) vaut `null` si la personne l'a effacé ; `body` en compte 5 000 au plus. Un message n'est écrit que si la personne le demande, et Hublot ne l'envoie jamais.

### Skill (compétence suivie)
```json
{
  "key": "kubernetes",
  "name": "Kubernetes",
  "status": "to_learn",
  "tracked": false,
  "in_profile": false,
  "offers": { "total": 4, "required": 3 },
  "stories": 0,
  "practice": { "count": 1, "last_score": 62, "best_score": 62, "last_at": "..." },
  "plan": {
    "steps": [ { "title": "Déployer une application sur un cluster local", "detail": "...", "done": false } ],
    "generated_at": "..."
  },
  "updated_at": null
}
```
- `key` : le nom en minuscules, sans accent ni ponctuation, synonymes courants réunis (`K8s` et `Kubernetes` ont la même clé).
- `status` est choisi par la personne (`tracked: true`), sinon déduit : `acquired` si la compétence est au profil, dans une réalisation, ou déjà couverte d'après l'analyse des annonces ; `to_learn` si une annonce la demande et que rien ne la couvre.
- `offers` compte les candidatures en cours (`wishlist`, `applied`, `interview`, `offer`) dont l'annonce la demande. `stories` compte les réalisations qui la citent.
- `practice` résume les simulations terminées qui la travaillaient (`focus_skills`), ou vaut `null`.
- `plan` vaut `null` tant qu'il n'a pas été demandé : de 3 à 6 étapes.

### Certification et UserCertification
```json
{
  "certification": {
    "id": "RS7229",
    "source": "france_competences",
    "title": "Certification TOEIC 4 compétences (écouter, parler, lire et écrire)",
    "issuer": "Educational Testing Service",
    "url": "https://www.francecompetences.fr/recherche/rs/7229/",
    "topics": ["Anglais"],
    "valid_until": "2030-07-18",
    "active": true
  },
  "status": "suggested",
  "reason": "Trois de vos annonces demandent un anglais professionnel.",
  "skills": ["Anglais"],
  "updated_at": "..."
}
```
Une certification vient du catalogue de Hublot, jamais de l'IA : le Répertoire spécifique de France compétences (`france_competences`), mis à jour chaque semaine par le serveur, et une courte liste de certifications professionnelles mondiales (`hublot`). `active` passe à `false` quand la certification sort du registre. `reason` vaut `null` si la personne l'a ajoutée elle-même.

### Priority (action utile du jour)
```json
{
  "kind": "follow_up",
  "application": { "id": "uuid", "company": "Acme", "job_title": "Développeur backend" },
  "real_interview": null,
  "skill": null,
  "date": "2026-12-20",
  "new_offers": null
}
```
| `kind` | Rempli | `date` |
|---|---|---|
| `follow_up` | `application` | relance prévue |
| `interview_prep` | `real_interview` `{ "id", "company", "kind", "round_number" }`, et `application` si elle est liée | jour de l'entretien |
| `thank_you` | `real_interview` et `application` : sans candidature liée, rien n'est proposé | jour de l'entretien |
| `skill` | `skill` `{ "key", "name", "status", "offers" }` (`offers` : nombre d'annonces) | `null` |
| `apply` | `application` | `null` |
| `offers` | `new_offers` : nombre d'offres d'emploi arrivées depuis la dernière visite | `null` |
| `profile` | rien : le profil n'a pas encore de compétence | `null` |

Un objet non concerné vaut `null`. Quand chaque action apparaît, et ce qui la fait disparaître : `docs/ADVICE_EXPLAINED.md`, section 14.

### Town (commune)
```json
{
  "code": "35238",
  "name": "Rennes",
  "postal_codes": ["35000", "35200", "35700"],
  "department": "Ille-et-Vilaine",
  "department_code": "35"
}
```
`code` : code INSEE. Une commune a parfois plusieurs codes postaux, et un code postal plusieurs communes. Paris, Lyon et Marseille existent aussi par arrondissement.

### JobCriteria (ce que la personne cherche)
```json
{
  "query": "Comptabilité",
  "place": "Rennes",
  "town_code": "35238",
  "radius_km": 20,
  "contract_type": "cdi",
  "posted_within_days": 30,
  "sites": ["linkedin", "hellowork"]
}
```
- `query` (obligatoire) : un métier (« Développeur backend ») ou un domaine (« IT », « cybersécurité »), 120 caractères au plus. Une seule lettre est refusée (`422`), sauf les langages C et R ; une recherche enregistrée avant cette règle la garde tant que ses mots ne changent pas.
- `place` : le lieu tel qu'il s'affiche, 80 caractères au plus ; `null`, toute la France. Avec `town_code`, le nom de la commune. Sans lui, un texte libre : une région, plusieurs villes (« Rennes ou Brest »), « télétravail ».
- `town_code` : commune autour de laquelle chercher. Si `place` est exactement le nom ou le code postal d'une commune, le serveur la trouve lui-même ; entre deux homonymes, la plus peuplée.
- `radius_km` : `0` (la commune seulement), `10`, `20`, `30` (par défaut), `50` ou `100` ; `null` sans commune.
- `posted_within_days` : `1`, `7` ou `30` (par défaut).
- `sites` : `job_site` choisis ; liste vide, tous les sites.

### JobOffer (offre d'emploi trouvée)
```json
{
  "id": "uuid",
  "title": "Développeur backend (H/F)",
  "company": "Acme",
  "location": "Betton",
  "distance_km": 9,
  "contract_type": "cdi",
  "remote_policy": "hybrid",
  "salary": "42 000 à 50 000 € par an",
  "site": "LinkedIn",
  "site_key": "linkedin",
  "url": "https://...",
  "posted_on": "2026-12-22",
  "exact": true,
  "is_new": true,
  "hidden": false,
  "skills": ["Rust", "SQL"],
  "application_id": null
}
```
`location`, `contract_type`, `remote_policy`, `salary` et `posted_on` valent `null` quand l'annonce ne le dit pas ; `contract_type` vaut `other` pour l'intérim. `distance_km` : distance entre la commune cherchée et celle du poste, `null` sans commune ou si l'annonce ne dit pas où il est. `site` : où l'annonce a été vue, prêt à afficher ; `site_key` : le même site, parmi les `job_site`. `exact` vaut `false` pour une offre proche, dont l'intitulé ne contient pas tous les mots cherchés. `is_new` : arrivée depuis la dernière visite. `skills` : compétences du profil citées par l'annonce. `application_id` : candidature qui la suit déjà.

### JobSearch (recherche enregistrée)
```json
{
  "id": "uuid",
  "name": "Comptabilité",
  "criteria": { "JobCriteria": "..." },
  "domain": "comptabilité",
  "alerts": true,
  "new_offers": 3,
  "searched_at": "...",
  "refresh_due": false,
  "truncated": false,
  "created_at": "..."
}
```
`domain` : domaine reconnu dans `query`, prêt à placer dans une phrase ; toutes ses offres répondent alors à la recherche, quel que soit leur intitulé. `null` pour un métier. `new_offers` : offres exactes arrivées depuis la dernière visite, sans celles que la personne a écartées. `searched_at` : dernière réponse du service, `null` s'il n'a pas encore répondu à ces critères (une proposition d'agent acceptée pendant une panne). `refresh_due` vaut `true` quand la dernière recherche a plus de 12 heures ou n'a pas eu de réponse, `truncated` quand il existe d'autres offres, plus anciennes, que Hublot ne garde pas.

`JobSearchDetail` = `JobSearch & { "offers": JobOffer[] }` : les exactes d'abord, puis les plus récentes.

### Notification
```json
{
  "id": "uuid",
  "kind": "new_offers",
  "title": "3 nouvelles offres pour « Comptabilité »",
  "body": "Comptable général chez Acme, à 9 km, et 2 autres.",
  "link": "/app/offers?search=uuid",
  "created_at": "...",
  "read_at": null
}
```
Écrite par le serveur, prête à afficher partout : dans Hublot, sur un téléphone ou dans une future application. `link` : page à ouvrir dans Hublot, toujours un chemin qui commence par `/app/`. Une notification disparaît après 60 jours.

### AlertSettings (où recevoir ses alertes)
```json
{
  "email": { "available": true, "status": "off", "address": "alex@example.com" },
  "push": {
    "public_key": "BNc...",
    "devices": [ { "id": "uuid", "label": "Chrome sur Android", "created_at": "..." } ]
  }
}
```
`email.available` : le serveur sait envoyer des e-mails (`SMTP_HOST`). `email.status` : `off`, `pending` (un code vient d'être envoyé à `address`) ou `on`. `push.public_key` : clé du serveur (VAPID, base64url) à donner au navigateur pour qu'il accepte ses notifications.

### Agent (IA que la personne laisse entrer)
```json
{
  "id": "uuid",
  "name": "Claude",
  "host": "claude.ai",
  "can_write": true,
  "can_read_profile": false,
  "can_propose_searches": false,
  "created_at": "...",
  "revoked_at": null,
  "visits": [ { "started_at": "...", "ended_at": "...", "offers": 14, "words": 2 } ],
  "words": 2
}
```
`name` : annoncé par l'agent, la personne peut le changer (40 caractères). `host` : site où Hublot a envoyé son accord, `localhost` pour un programme de l'ordinateur de la personne, `null` pour une clé d'accès. `can_write` : laisser des mots. `can_read_profile` : lire le profil et les candidatures. `can_propose_searches` : proposer des recherches. `created_at` : dernier accord. `revoked_at` : accès coupé. `visits` : les vingt dernières au plus, la plus récente d'abord, avec le nombre d'offres différentes lues et de mots laissés. `words` : ses mots encore présents.

### AgentWord (mot laissé par un agent)
```json
{
  "id": "uuid",
  "agent_id": "uuid",
  "agent_name": "Claude",
  "text": "À 4 km de chez vous, et Rust est au cœur du poste.",
  "created_at": "...",
  "seen_at": null,
  "offer_id": "uuid",
  "application_id": null,
  "job_title": "Développeuse backend",
  "company": "Acme"
}
```
Texte simple de 280 caractères au plus, sur une ligne : jamais du HTML ni du Markdown. Il porte sur une offre (`offer_id`) ou sur une candidature (`application_id`), dont `job_title` et `company` rappellent l'intitulé.

### SearchProposal (recherche proposée par un agent)
```json
{
  "id": "uuid",
  "agent_id": "uuid",
  "agent_name": "Claude",
  "search_id": "uuid",
  "before": { "JobCriteria": "..." },
  "after": { "JobCriteria": "..." },
  "reason": "Votre profil parle d'administration de serveurs.",
  "state": "waiting",
  "proposed_at": "...",
  "answered_at": null
}
```
`before` : les critères au moment de la proposition, `null` pour une nouvelle recherche. `search_id` : la recherche à changer ou, une fois acceptée, celle qui a été créée ; `null` si elle n'existe pas ou plus. `reason` : texte simple de 280 caractères au plus, écrit par l'agent. `state` : `waiting` ou `accepted`.

### SearchReview (bilan de la recherche)
```json
{
  "sent": 24,
  "waiting": 12,
  "interviews": 5,
  "offers": 1,
  "rejected": 6,
  "interview_rate": 21,
  "by_source": [ { "key": "referral", "sent": 4, "interviews": 3, "rate": 75 } ],
  "by_contract_type": [],
  "by_score": [ { "key": "high", "sent": 8, "interviews": 4, "rate": 50 } ],
  "best": { "dimension": "source", "key": "referral" }
}
```
- `sent` : candidatures envoyées (tous les statuts sauf `wishlist`). `interviews` : celles qui ont obtenu un entretien (statut `interview`, `offer` ou `accepted`, ou un entretien réel déclaré). `waiting` : statut `applied`, sans entretien. `offers` : statut `offer` ou `accepted`. `rejected` : toutes celles restées sans suite, même après un entretien.
- Les taux sont des pourcentages entiers, `null` sous 3 candidatures envoyées. `key` vaut `none` quand l'information manque.
- `by_score` range les candidatures par compatibilité : `high` (70 et plus), `medium` (40 à 69), `low` (moins de 40).
- `best` : le groupe qui obtient nettement plus d'entretiens que l'ensemble, ou `null`. Il compte au moins 4 envois et 3 entretiens, et dépasse le taux de l'ensemble de 25 points, même avec un entretien de moins.

### Note (Journal de bord)
```json
{
  "id": "uuid",
  "title": "Migration de la base clients",
  "content": "Texte libre (Markdown autorisé)",
  "kind": "work_journal",
  "application_id": null,
  "is_private": false,
  "tags": ["postgres"],
  "stories_extracted_at": null,
  "created_at": "...",
  "updated_at": "..."
}
```
**Une note `is_private: true` n'est jamais envoyée à l'IA**, dans aucun contexte.

### CareerStory (Mémoire de carrière, format STAR)
```json
{
  "id": "uuid",
  "title": "Réduction du temps de déploiement",
  "situation": "...",
  "task": "...",
  "action": "...",
  "result": "...",
  "skills": ["CI/CD"],
  "source_note_id": null,
  "created_at": "...",
  "updated_at": "..."
}
```

### RealInterview (entretien réel déclaré)
```json
{
  "id": "uuid",
  "application_id": null,
  "company": "Acme",
  "date": "2026-11-28",
  "round_number": 1,
  "kind": "hr",
  "questions_asked": "Texte libre : questions dont l'utilisateur se souvient",
  "went_well": null,
  "went_badly": null,
  "feeling": 4,
  "outcome": "pending",
  "created_at": "...",
  "updated_at": "..."
}
```
`company` est obligatoire si `application_id` vaut `null`. Sinon, il est recopié depuis la candidature quand il n'est pas fourni. `feeling` va de 1 à 5.

### Interviewer
```json
{ "name": "Claire", "role": "Chargée de recrutement" }
```
Personnage fictif choisi par le backend selon `kind` (RH : chargée de recrutement ; technique : lead développeur ; entretien annuel : manager ; négociation : directrice RH).

### MockInterview (simulation)
```json
{
  "id": "uuid",
  "application_id": null,
  "kind": "hr",
  "difficulty": "standard",
  "question_count": 6,
  "language": "fr",
  "target_round": 1,
  "interviewer": { "name": "Claire", "role": "Chargée de recrutement" },
  "status": "in_progress",
  "current_index": 0,
  "overall_score": null,
  "focus_skills": ["Kubernetes"],
  "started_at": "...",
  "ended_at": null
}
```
`target_round` : le tour que la simulation prépare, d'après les entretiens réels liés à la même candidature. C'est celui du prochain entretien en attente (aujourd'hui ou plus tard) ; sinon le dernier `round_number` + 1 ; sinon 1. `focus_skills` : le nom des compétences travaillées pendant la simulation (0 à 3, 80 caractères au plus) ; deux écritures de la même (`Skill.key`) n'en font qu'une.

### Turn (un échange question/réponse)
```json
{
  "index": 0,
  "question_text": "Bonjour Alex, pouvez-vous vous présenter en quelques minutes ?",
  "question_audio": { "mime_type": "audio/wav", "base64": "UklGR..." },
  "answer_transcript": null,
  "answer_mode": null,
  "answer_duration_ms": null
}
```
- `question_audio` n'est rempli **que** dans les réponses de `POST /api/mock-interviews` et `POST /api/mock-interviews/{id}/answer`. Ailleurs, il vaut toujours `null`.
- **Si `question_audio` vaut `null`** (mode démo, synthèse vocale indisponible), le frontend lit `question_text` avec `window.speechSynthesis` dans la langue de l'entretien. Les sous-titres sont toujours affichés.
- `answer_mode` vaut `"voice"`, `"text"` ou `null`.

### Evaluation
```json
{
  "overall_score": 72,
  "verdict": "Prêt, avec quelques ajustements",
  "criteria": [
    { "key": "structure", "label": "Structure (méthode STAR)", "score": 65, "comment": "..." }
  ],
  "per_question": [
    { "index": 0, "question": "...", "answer_summary": "...", "score": 70, "feedback": "...", "better_answer": "..." }
  ],
  "strengths": ["..."],
  "improvements": ["..."],
  "next_steps": ["..."],
  "skills": [ { "name": "Kubernetes", "score": 62, "comment": "..." } ]
}
```
`skills` note les compétences de `focus_skills` que l'entretien a abordées ; une compétence restée de côté n'y figure pas. Ces notes ne comptent pas dans `overall_score`.

Critères évalués selon `kind` :
- `hr` : structure, relevance, concrete_examples, clarity, motivation_fit
- `technical` : structure, relevance, concrete_examples, clarity, technical_depth
- `mixed` : les six premiers critères
- `annual_review` : structure, concrete_examples, clarity, relevance
- `salary_negotiation` : clarity, relevance, negotiation, concrete_examples

`overall_score` est calculé **par le backend** (moyenne des critères), pas recopié depuis la réponse de l'IA.

### AssistantConversation (conversation avec Hublot AI, l'assistant)
```json
{
  "id": "uuid",
  "title": "Que dois-je relancer cette semaine ?",
  "created_at": "2026-12-17T09:20:00Z",
  "updated_at": "2026-12-17T09:21:00Z"
}
```
`title` est la première ligne non vide de la première question, coupée sur un mot à 80 caractères au plus (avec `…` si elle est coupée).

### AssistantMessage
```json
{
  "id": "uuid",
  "conversation_id": "uuid",
  "role": "user",
  "content": "Que dois-je relancer cette semaine ?",
  "page": "dashboard",
  "created_at": "2026-12-17T09:20:00Z"
}
```
`role` est un `assistant_role`. `page` est l'`assistant_page` ouverte quand la personne a écrit ; il vaut `null` pour les réponses de Hublot. Seuls les messages de la personne et les réponses de Hublot sont enregistrés, jamais le contexte envoyé à l'IA.

---

## 4. Routes

### 4.1 Système
| Méthode | Route | Réponse |
|---|---|---|
| GET | `/api/health` | `200 { "status": "ok", "database": "ok" }` (`503` avec `"database": "down"` si la base ne répond pas) |
| GET | `/api/config` | `200` voir ci-dessous |

```json
{
  "app_name": "Hublot",
  "version": "0.1.0",
  "linkedin_enabled": false,
  "ai": { "mock_mode": false },
  "interview": { "max_answer_seconds": 180, "max_audio_bytes": 10485760, "min_questions": 3, "max_questions": 12 }
}
```

### 4.2 Authentification
| Méthode | Route | Corps | Réponse |
|---|---|---|---|
| POST | `/api/auth/register` | `{ "email", "password", "display_name" }` | `201 User` + cookie. `409 CONFLICT` si l'e-mail est déjà pris. Règles : e-mail valide, mot de passe ≥ 10 caractères, `display_name` de 1 à 80 caractères |
| POST | `/api/auth/login` | `{ "email", "password" }` | `200 User` + cookie. `401 UNAUTHENTICATED` sinon (même message pour un e-mail inconnu ou un mot de passe faux) |
| POST | `/api/auth/logout` | – | `204`, cookie effacé |
| GET | `/api/auth/me` | – | `200 User` ou `401` |
| POST | `/api/auth/password` | `{ "current_password": string\|null, "new_password" }` | `204`. `current_password` est obligatoire si `has_password` vaut `true` |
| GET | `/api/auth/linkedin/start?mode=login\|link` | – | `302` vers LinkedIn. `404 LINKEDIN_DISABLED` si non configuré. `mode=link` exige une session |
| GET | `/api/auth/linkedin/callback` | (paramètres LinkedIn) | `302` vers `{FRONTEND_URL}/auth/linkedin/done?status=success&new_user=true\|false&mode=login\|link`, ou `?status=error&code=<CODE>` |
| DELETE | `/api/auth/linkedin` | – | `204`. `409 CANNOT_UNLINK_ONLY_LOGIN` si aucun mot de passe n'est défini |

**Connexion LinkedIn** (OpenID Connect, scopes `openid profile email` : nom, photo et e-mail **uniquement**) :
- `mode=login` : on cherche l'utilisateur par son identifiant LinkedIn (`sub`). Sinon, on crée un compte sans mot de passe. Si un compte Hublot utilise déjà cette adresse e-mail, rien n'est lié ni créé (`CONFLICT`) : Hublot ne vérifie pas les adresses à l'inscription, elles ne suffisent donc pas à prouver que les deux comptes sont à la même personne. `display_name` et `avatar_url` sont remplis depuis LinkedIn s'ils sont vides.
- `mode=link` (depuis les paramètres) : on lie le compte LinkedIn à l'utilisateur connecté.

**Codes de la redirection d'erreur** (`/auth/linkedin/done?status=error&code=<CODE>`) :

| `code` | Quand |
|---|---|
| `LINKEDIN_CANCELLED` | la personne a annulé sur LinkedIn (`error=user_cancelled_…`) |
| `LINKEDIN_STATE_INVALID` | demande expirée (cookie d'état de 10 minutes absent ou invalide, par exemple dans un autre navigateur), `state` ou `nonce` différent |
| `LINKEDIN_ERROR` | autre refus de LinkedIn, `code` absent, échange du code ou lecture de l'identité impossible |
| `LINKEDIN_EMAIL_MISSING` | `mode=login` : nouveau compte impossible, LinkedIn ne transmet aucun e-mail |
| `CONFLICT` | `mode=login` : l'e-mail LinkedIn est déjà celui d'un compte Hublot (se connecter avec l'e-mail, puis lier LinkedIn depuis les paramètres) |
| `LINKEDIN_ALREADY_LINKED` | `mode=link` : ce compte LinkedIn est déjà lié à un autre utilisateur |
| `UNAUTHENTICATED` | `mode=link` sans la session qui a lancé la liaison |
| `LINKEDIN_DISABLED` | LinkedIn n'est pas configuré côté serveur |
| `INTERNAL` | erreur inattendue (base de données, session) |

### 4.3 Profil et onboarding
| Méthode | Route | Corps | Réponse |
|---|---|---|---|
| GET | `/api/profile` | – | `200 Profile` |
| PUT | `/api/profile` | `Profile` sans `updated_at` (remplacement complet) | `200 Profile` |
| PATCH | `/api/account` | `{ "display_name"? }` | `200 User` |
| POST | `/api/onboarding/complete` | – | `200 User` (`onboarding_completed: true`) |
| POST 🤖 | `/api/profile/import` | **multipart/form-data** : `file`, un CV en PDF de 5 Mo au plus | `200 ProfileDraft`, voir ci-dessous |

`POST /api/profile/import` lit un CV et propose un profil **sans rien enregistrer**. `ProfileDraft` a les champs `target_role`, `experience_level`, `location`, `skills`, `experiences`, `education`, `summary` et `current_job` du `Profile`, avec les mêmes règles ; ce que le CV ne donne pas vaut `null` ou une liste vide. La personne relit, puis `PUT /api/profile` enregistre. Le fichier n'est jamais conservé. Un fichier absent ou d'un autre format renvoie `422` sur `file`, un fichier trop lourd `413`.

### 4.4 Réglages IA
| Méthode | Route | Corps | Réponse |
|---|---|---|---|
| GET | `/api/ai/settings` | – | `200 AiSettings` |
| PUT | `/api/ai/settings` | `{ "provider": "own_key", "api_key": "AIza..." }` | `200 AiSettings`. `api_key` est obligatoire s'il n'y a pas encore de clé enregistrée. Chaque nouvelle clé est testée auprès de Google avant d'être enregistrée (`400 AI_KEY_INVALID`). `"local"` → `400 LOCAL_AI_DESKTOP_ONLY` |
| PATCH | `/api/ai/settings` | `{ "auto_analysis": bool }` | `200 AiSettings` |
| DELETE | `/api/ai/settings/key` | – | `200 AiSettings` (la clé est supprimée et `provider` reste `own_key`) |

La clé personnelle n'est **jamais** renvoyée : seuls ses 4 derniers caractères le sont.
Les routes marquées 🤖 ci-dessous appellent l'IA avec la clé de l'utilisateur. Sans clé (et hors mode démo), elles répondent `409 AI_NOT_CONFIGURED` sans rien enregistrer. Hublot n'applique aucun quota : seules les limites de Google pour cette clé comptent.

**IA automatique.** Avec `auto_analysis`, l'interface appelle elle-même certaines routes 🤖 quand la personne utilise Hublot : la lecture d'une annonce qu'elle vient de coller, l'analyse d'une annonce ajoutée ou modifiée (`analysis_todo`), une comparaison ouverte pour la première fois ou périmée, les recommandations de certifications périmées, le plan d'une compétence qu'elle commence. Le serveur n'appelle jamais l'IA de sa propre initiative.

### 4.5 Candidatures
| Méthode | Route | Corps / paramètres | Réponse |
|---|---|---|---|
| GET | `/api/applications` | filtres, tri et `view=summary`, voir ci-dessous | `200 { items: Application[], total }`, ou `ApplicationSummary[]` avec `view=summary` |
| GET | `/api/applications/facets` | les mêmes filtres | `200 ApplicationFacets`, voir ci-dessous |
| POST | `/api/applications` | `company` et `job_title` obligatoires, autres champs optionnels, `status` vaut `wishlist` par défaut | `201 Application` |
| GET | `/api/applications/{id}` | – | `200 Application` |
| PATCH | `/api/applications/{id}` | champs modifiables | `200 Application` |
| DELETE | `/api/applications/{id}` | – | `204` (les notes et entretiens liés passent à `application_id: null`) |
| POST 🤖 | `/api/applications/{id}/analyze` | – | `200 Application` avec `match_analysis` rempli. Exige `offer_text` ou au moins `job_title` |
| POST 🤖 | `/api/applications/extract` | `{ "text": "..." }`, 50 000 caractères au plus | `200 ExtractedOffer`. Rien n'est enregistré |
| GET | `/api/applications/similar` | `?company=&job_title=&offer_url=` | `200 { items: ApplicationSummary[], total }` : au plus 5 candidatures qui semblent viser la même annonce (même adresse, ou même entreprise et intitulé proche). `total` compte celles renvoyées |
| GET | `/api/applications/compare` | `?first=<id>&second=<id>`, dans n'importe quel ordre | `200 { "comparison": OfferComparison\|null }`. Deux fois la même candidature : `422` |
| POST 🤖 | `/api/applications/compare` | `{ "first_id", "second_id" }` | `200 OfferComparison`, enregistrée à la place de la précédente. Deux fois la même candidature : `422` |
| GET | `/api/applications/{id}/messages` | `?limit=&offset=` | `200 { items: ApplicationMessage[], total }`, du plus récent au plus ancien |
| POST 🤖 | `/api/applications/{id}/messages` | `{ "kind": message_kind, "instructions": "..."? }` (500 caractères au plus) | `201 ApplicationMessage`, dans la langue de l'annonce |
| PATCH | `/api/messages/{id}` | `{ "subject"?: string\|null, "body"? }` | `200 ApplicationMessage` |
| DELETE | `/api/messages/{id}` | – | `204` |
| GET | `/api/saved-filters` | – | `200 { items: SavedFilter[], total }` par ordre alphabétique |
| POST | `/api/saved-filters` | `{ "name", "query" }` | `201 SavedFilter`. 20 au plus par compte et 60 caractères par nom (`422` sur `name`), un seul filtre par nom (`409 CONFLICT`) |
| PATCH / DELETE | `/api/saved-filters/{id}` | `{ "name"?, "query"? }` | `200 SavedFilter` / `204` |

**Filtres de `GET /api/applications`.** Ils se cumulent. Un filtre à plusieurs valeurs les sépare par des virgules et garde les candidatures qui ont l'une d'elles.

| Paramètre | Valeurs |
|---|---|
| `status` | un ou plusieurs `application_status` |
| `contract_type`, `source`, `remote_policy` | une ou plusieurs valeurs de l'énumération, ou `none` (non renseigné) |
| `skill` | une ou plusieurs clés de compétence (`MatchAnalysis.skills[].key`) |
| `min_score` | compatibilité minimale, de 0 à 100 |
| `applied_from`, `applied_to` | dates d'envoi, bornes comprises |
| `follow_up` | `due` (envoyée, relance du jour ou passée), `planned` (une date est prévue), `none` (aucune) |
| `analysis_todo` | `true` ou `false` |
| `q` | mots cherchés dans l'entreprise, le poste, le lieu, les notes et le texte de l'annonce, sans tenir compte des accents ni des majuscules (200 caractères au plus). Tous les mots doivent être trouvés |
| `sort` | `updated_desc` (défaut), `created_desc`, `applied_desc`, `follow_up_asc`, `score_desc`, `company_asc`. Les valeurs vides viennent en dernier |

`ApplicationFacets` donne le nombre de candidatures derrière chaque choix. Chaque groupe tient compte de tous les filtres, sauf du sien :
```json
{
  "status": { "wishlist": 2, "applied": 5, "interview": 1, "offer": 0, "rejected": 3, "accepted": 0 },
  "contract_type": { "cdi": 8, "cdd": 0, "internship": 0, "apprenticeship": 1, "freelance": 0, "other": 0, "none": 2 },
  "source": { "linkedin": 4, "indeed": 0, "welcome_to_the_jungle": 2, "company_site": 3, "referral": 1, "other": 0, "none": 1 },
  "remote_policy": { "onsite": 2, "hybrid": 6, "remote": 2, "none": 1 },
  "skills": [ { "key": "docker", "name": "Docker", "count": 6 } ]
}
```
Toutes les valeurs d'une énumération sont présentes, `none` compris. `skills` contient les 30 compétences les plus demandées, puis celles du filtre `skill` si elles n'y sont pas.

### 4.6 Journal de bord (notes)
| Méthode | Route | Corps / paramètres | Réponse |
|---|---|---|---|
| GET | `/api/notes` | `?kind=&application_id=&q=` | `200 { items: Note[], total }` triées par `updated_at` décroissant |
| POST | `/api/notes` | `title` et `content` obligatoires, `kind` vaut `general` par défaut, `is_private` vaut `false` par défaut | `201 Note` |
| GET | `/api/notes/{id}` | – | `200 Note` |
| PATCH | `/api/notes/{id}` | champs modifiables | `200 Note` |
| DELETE | `/api/notes/{id}` | – | `204` |
| POST 🤖 | `/api/notes/{id}/extract-stories` | – | `201 { items: CareerStory[] }` (0 à 3 histoires). `403 NOTE_PRIVATE` si la note est privée |

### 4.7 Mémoire de carrière
| Méthode | Route | Réponse |
|---|---|---|
| GET | `/api/stories?q=` | `200 { items: CareerStory[], total }` |
| POST | `/api/stories` | `201 CareerStory` (`title`, `situation`, `task`, `action` et `result` sont obligatoires) |
| GET / PATCH / DELETE | `/api/stories/{id}` | `200` / `200` / `204` |

### 4.8 Entretiens réels
| Méthode | Route | Réponse |
|---|---|---|
| GET | `/api/real-interviews?application_id=` | `200 { items: RealInterview[], total }` triés par `date` décroissante |
| POST | `/api/real-interviews` | `201 RealInterview` (`date` et `kind` obligatoires ; `round_number` vaut 1 par défaut) |
| GET / PATCH / DELETE | `/api/real-interviews/{id}` | `200` / `200` / `204` |

### 4.9 Simulations d'entretien (oral, tour par tour)
| Méthode | Route | Corps | Réponse |
|---|---|---|---|
| GET | `/api/mock-interviews` | `?status=` | `200 { items: MockInterview[], total }` |
| POST 🤖 | `/api/mock-interviews` | `{ "kind", "difficulty": "standard", "question_count": 6, "application_id": null, "language": "fr", "focus_skills": [] }` | `201 { "interview": MockInterview, "turn": Turn }` : la première question, avec son audio |
| GET | `/api/mock-interviews/{id}` | – | `200 MockInterview & { "turns": Turn[], "evaluation": Evaluation\|null }` |
| POST 🤖 | `/api/mock-interviews/{id}/answer` | **multipart/form-data**, voir ci-dessous | `200 { "answered_turn": Turn, "next_turn": Turn\|null, "is_last": bool }` |
| POST 🤖 | `/api/mock-interviews/{id}/finish` | – | `200 { "interview": MockInterview, "evaluation": Evaluation\|null }` |
| DELETE | `/api/mock-interviews/{id}` | – | `204` |

**Champs de `POST /answer` (multipart) :**
- `index` (obligatoire) : l'index de la question à laquelle on répond, égal à `current_index`. Sinon `422`.
- **soit** `audio` : fichier **`audio/wav`, mono, 16 kHz, PCM 16 bits**, d'au plus `max_audio_bytes` (`413`). Un autre format renvoie `415`.
- **soit** `text` : réponse tapée au clavier (secours si le micro est indisponible ou refusé).
- `duration_ms` (optionnel).

**Déroulé :**
1. `POST /api/mock-interviews` renvoie la question 0 (avec son audio).
2. Pour chaque réponse, `POST /answer` renvoie la transcription de la réponse et la question suivante. L'IA peut **relancer** (demander de préciser) plutôt que changer de sujet, mais le nombre total de questions reste `question_count`.
3. Quand `next_turn` vaut `null` (et `is_last` vaut `true`), le frontend appelle `POST /finish` et affiche « délibération » pendant l'attente (entre 5 et 20 secondes).
4. `POST /finish` peut aussi être appelé plus tôt pour arrêter l'entretien. Avec au moins une réponse, l'entretien est évalué et passe à `completed`. Sans aucune réponse, il passe à `abandoned` et `evaluation` vaut `null`.

L'audio des réponses **n'est jamais stocké** : seules les transcriptions le sont.

### 4.10 Tableau de bord et progression
| Méthode | Route | Réponse |
|---|---|---|
| GET | `/api/dashboard` | voir ci-dessous |
| GET | `/api/stats/progress` | voir ci-dessous |
| GET | `/api/stats/search` | `200 SearchReview` |
| GET | `/api/priorities` | `200 { items: Priority[] }` : de 0 à 3 actions, la plus utile d'abord. Aucun appel à l'IA |

```json
{
  "applications_by_status": { "wishlist": 2, "applied": 5, "interview": 1, "offer": 0, "rejected": 3, "accepted": 0 },
  "follow_ups_due": [ "Application[] : statut applied et follow_up_at <= aujourd'hui" ],
  "upcoming_real_interviews": [ "RealInterview[] : date >= aujourd'hui, au plus 5" ],
  "last_mock_interview": "MockInterview | null",
  "stories_count": 4,
  "notes_this_week": 2
}
```
```json
{
  "interviews": [ { "id": "uuid", "kind": "hr", "overall_score": 64, "ended_at": "..." } ],
  "criteria_averages": [ { "key": "structure", "label": "Structure (méthode STAR)", "average": 61 } ],
  "trend": 8
}
```
`trend` est la moyenne des 3 derniers entretiens terminés moins celle des 3 précédents. Il vaut `null` s'il y a moins de 4 entretiens terminés.

### 4.11 Données personnelles (RGPD)
| Méthode | Route | Réponse |
|---|---|---|
| GET | `/api/account/export` | `200` fichier JSON (`Content-Disposition: attachment; filename="hublot-export.json"`) contenant toutes les données de l'utilisateur, **sans** hash de mot de passe, clé IA ni clé d'agent |
| DELETE | `/api/account` | corps `{ "confirm": "SUPPRIMER" }` → `204`, toutes les données sont supprimées et le cookie est effacé |

L'export contient aussi `assistant_conversations` : les conversations avec Hublot AI (`AssistantConversation` avec leurs `messages: AssistantMessage[]`), de la plus ancienne à la plus récente. La suppression du compte efface ces conversations et leurs messages.

Il contient enfin `tracked_skills` (compétences dont la personne a choisi le statut, avec leur plan), `certifications` (`UserCertification[]`), `saved_filters`, `application_messages`, `offer_comparisons`, `job_searches` (`JobSearchDetail[]`, avec le texte de chaque offre), `notifications` et `agents` (section 4.18).

### 4.12 Assistant (Hublot, dans la colonne de droite)
| Méthode | Route | Corps / paramètres | Réponse |
|---|---|---|---|
| GET | `/api/assistant/conversations` | `?limit=&offset=` | `200 { items: AssistantConversation[], total }` triées par `updated_at` décroissant |
| GET | `/api/assistant/conversations/{id}` | – | `200 AssistantConversation & { "messages": AssistantMessage[] }` (messages dans l'ordre chronologique) |
| DELETE | `/api/assistant/conversations/{id}` | – | `204`, ses messages sont supprimés avec elle |
| POST 🤖 | `/api/assistant/messages` | `{ "conversation_id": "uuid"?, "text": "...", "page": { "kind": assistant_page, "id": "uuid"?, "second_id": "uuid"? }? }` | `200 text/event-stream`, voir ci-dessous |

**Corps de `POST /messages` :**
- `text` (obligatoire) : de 1 à 4 000 caractères après suppression des espaces autour. Sinon `422 VALIDATION_ERROR`.
- `conversation_id` (optionnel) : la conversation à poursuivre. Absent, une nouvelle conversation est créée. Une conversation inconnue ou d'un autre compte renvoie `404 NOT_FOUND`.
- `page` (optionnel) : la page ouverte, `other` si absente. `page.id` n'est lu que pour `application` (identifiant de la candidature), `interview_results` (identifiant de la simulation) et `comparison`, où il désigne une des deux candidatures et `page.second_id` l'autre ; un identifiant inconnu ou d'un autre compte est ignoré.

Ces erreurs, et `409 AI_NOT_CONFIGURED`, arrivent **avant** le flux, au format JSON de la section 1.2, et rien n'est enregistré.

**Flux de la réponse** (événements SSE nommés, données en JSON) :
1. `start` : `{ "conversation": AssistantConversation, "message": AssistantMessage }`, la question enregistrée (et la conversation, si elle vient d'être créée) ;
2. `delta` : `{ "text": "..." }`, un morceau de réponse, autant de fois que nécessaire ;
3. pour finir, **soit** `done` : `{ "message": AssistantMessage }`, la réponse enregistrée ; **soit** `error` : `{ "error": { "code", "message" } }`, et la question est retirée (la conversation aussi, si elle venait d'être créée), pour que la personne puisse renvoyer son message sans doublon.

Si le client se déconnecte pendant le flux, la réponse est tout de même enregistrée dans l'historique. Les notes privées n'entrent jamais dans le contexte envoyé à l'IA. Avant l'envoi et l'enregistrement, chaque adresse web de la réponse devient `[lien retiré]` et une phrase qui demande une clé, un mot de passe ou un code est remplacée par un rappel fixe.

### 4.13 Compétences
| Méthode | Route | Corps | Réponse |
|---|---|---|---|
| GET | `/api/skills` | – | `200 { items: Skill[], total, "offers_analyzed": int, "offers_todo": int }`, les plus demandées d'abord |
| POST | `/api/skills` | `{ "name", "status": "to_learn" }` | `201 Skill`. Si la compétence est déjà connue, son statut change |
| PATCH | `/api/skills/{key}` | `{ "status"?, "steps_done": [bool]? }` | `200 Skill`. `steps_done` a autant d'éléments que le plan |
| DELETE | `/api/skills/{key}` | – | `204` : le statut redevient automatique, le plan est effacé |
| POST 🤖 | `/api/skills/{key}/plan` | – | `200 Skill` avec un nouveau `plan`. La compétence passe à `learning`, sauf si la personne a changé son statut entre-temps |
| GET | `/api/skills/export` | – | `200` fichier Excel (`Content-Disposition: attachment; filename="hublot-competences.xlsx"`) : compétences, compétences à développer, réalisations, certifications et candidatures. Fait pour être donné : ni réalisation tirée d'une note devenue privée, ni compétence ou certification écartée |

Une compétence qui passe à `acquired` est ajoutée au profil, si elle n'y est pas déjà et s'il reste de la place. `offers_analyzed` et `offers_todo` comptent les candidatures en cours dont l'annonce a été analysée, ou reste à analyser.

### 4.14 Certifications
| Méthode | Route | Corps / paramètres | Réponse |
|---|---|---|---|
| GET | `/api/certifications` | – | `200 { items: UserCertification[], total, "outdated": bool, "catalogue_updated_at": date }` |
| POST 🤖 | `/api/certifications/recommend` | – | `200`, même forme. Remplace les `suggested` par 5 recommandations au plus ; ne touche pas aux autres et ne les propose plus |
| GET | `/api/certifications/search` | `?q=` (2 caractères au moins) | `200 { items: Certification[], total }`, 20 au plus |
| PUT | `/api/certifications/{id}` | `{ "status": "planned" \| "passed" \| "dismissed" }` | `200 UserCertification` |
| DELETE | `/api/certifications/{id}` | – | `204` : retirée de la liste de la personne |

`outdated` vaut `true` si rien n'a encore été recommandé, si les compétences à développer ou le poste visé ont changé depuis, ou après 30 jours. L'IA reçoit une présélection du catalogue et ne peut répondre que par des identifiants de cette liste.

### 4.15 Recherche d'offres
| Méthode | Route | Corps / paramètres | Réponse |
|---|---|---|---|
| GET | `/api/towns` | `?q=` (nom ou début de code postal) | `200 { "items": Town[] }`, 8 au plus, les plus peuplées d'abord. Liste vide sous 2 caractères. Ne contacte aucun service |
| GET | `/api/job-searches` | – | `200 { "access": job_search_access, "la_bonne_alternance": bool, "items": JobSearch[], "total" }`, de la plus ancienne à la plus récente. Ne contacte jamais un service d'offres |
| POST | `/api/job-searches` | `{ "query", "name"?, "alerts"?, ...JobCriteria }` | `201 JobSearchDetail`, après une première recherche. Rien n'y est marqué nouveau |
| GET | `/api/job-searches/{id}` | – | `200 JobSearchDetail` : les offres gardées, sans contacter de service |
| PATCH | `/api/job-searches/{id}` | `{ "name"?, "alerts"?, ...JobCriteria }`, tout est facultatif | `200 JobSearchDetail`. Des critères différents relancent la recherche ; un nom ou une alerte, non |
| DELETE | `/api/job-searches/{id}` | – | `204`. Les offres qu'aucune autre recherche n'a trouvées partent avec elle |
| POST | `/api/job-searches/{id}/refresh` | – | `200 JobSearchDetail`, après une recherche avec les mêmes critères : ce qui vient d'arriver a `is_new: true` |
| POST | `/api/job-searches/{id}/seen` | – | `204` : la personne a vu ses offres, plus rien n'y est nouveau |
| GET | `/api/job-offers/{id}` | – | `200 JobOffer & { "text": string }` : l'annonce complète |
| PATCH | `/api/job-offers/{id}` | `{ "hidden": bool }` | `200 JobOffer`. Une offre écartée quitte toutes les recherches et ne revient pas, même par un autre site |
| POST | `/api/job-offers/{id}/application` | – | `201 Application` au statut `wishlist`, remplie avec l'offre et son texte. `200` avec la candidature existante si l'offre est déjà suivie |

- `name` : 60 caractères au plus ; sans nom, celui de `query`. `alerts` : `true` par défaut. Dix recherches au plus par compte (`422` sur `name` au-delà).
- `place`, `town_code` et `radius_km` vont ensemble : en envoyer un remplace les trois.
- Si la recherche est fermée à ce compte, la liste est vide, et `GET /{id}`, `POST`, `PATCH` et `refresh` renvoient `403 JOB_SEARCH_RESERVED`. Ces trois derniers renvoient `503 JOB_SEARCH_UNAVAILABLE` si aucun service ne répond : rien n'est alors enregistré ni modifié. La même recherche relancée dans la minute renvoie le résultat gardé.
- Une offre gardée par un agent reste deux mois dans sa recherche, même si elle n'y répond plus : `exact` vaut alors `false`.
- Une offre trouvée par deux recherches n'est gardée qu'une fois : vue, écartée ou suivie dans l'une, elle l'est dans l'autre. Hublot garde 100 offres au plus par recherche, hors de la place accordée au compte ; une offre plus ancienne qui y prend une place libre n'est pas nouvelle.
- **Alertes** : le serveur relance deux fois par jour, entre 7 h et 21 h (heure de Paris), chaque recherche dont `alerts` vaut `true`, même quand Hublot est fermé. Les offres exactes qui arrivent donnent une seule notification par recherche. Après 30 jours sans visite, les alertes attendent le retour de la personne.
- Seuls les critères partent vers les services d'offres. Avec `contract_type: "apprenticeship"` et si le serveur en a la clé (`la_bonne_alternance: true`), Hublot interroge aussi La bonne alternance, le service public de l'alternance.
- `JOB_SEARCH_ACCESS` (serveur) dit qui peut chercher : `owner` par défaut (le premier compte créé), `everyone`, `off`, ou des adresses e-mail. Les conditions de freehire réservent l'usage gratuit à sa propre recherche : voir `docs/JOB_SEARCH_EXPLAINED.md`.
- Avec `JOB_SEARCH_DEMO=true` (le défaut en développement, refusé en production), les offres sont inventées et aucun service n'est contacté.

### 4.16 Notifications
| Méthode | Route | Corps | Réponse |
|---|---|---|---|
| GET | `/api/notifications` | – | `200 { "items": Notification[], "unread": <int> }` : les 30 dernières, la plus récente d'abord |
| POST | `/api/notifications/read` | `{ "ids"?: uuid[] }` | `204`. Sans `ids`, toutes sont lues |

Ouvrir une recherche (`seen`) lit aussi ses notifications.

### 4.17 Recevoir ses alertes ailleurs
| Méthode | Route | Corps | Réponse |
|---|---|---|---|
| GET | `/api/alerts` | – | `200 AlertSettings` |
| PUT | `/api/alerts/email` | `{ "enabled": bool }` | `200 AlertSettings`. La première fois, un code à six chiffres part à l'adresse du compte et `status` vaut `pending`. `409 CONFLICT` si le serveur n'envoie pas d'e-mail, ou si trois codes sont déjà partis aujourd'hui ; `503 MAIL_UNAVAILABLE` si l'envoi échoue |
| POST | `/api/alerts/email/confirm` | `{ "code": "123456" }` | `200 AlertSettings`, `status` vaut `on`. Code faux ou dépassé : `422` sur `code` |
| POST | `/api/alerts/devices` | `{ "endpoint", "keys": { "p256dh", "auth" }, "label" }` | `201 AlertSettings`. L'appareil reçoit aussitôt une première notification, qui prouve que tout marche |
| DELETE | `/api/alerts/devices/{id}` | – | `204` |

- Tout est coupé par défaut. Une alerte donne toujours une `Notification` dans Hublot ; ces réglages disent où l'envoyer en plus.
- **E-mail** : un seul par jour, le matin à partir de 8 h (heure de Paris), avec les notifications non lues arrivées depuis le précédent. Rien de nouveau, pas d'e-mail. Le code vaut 30 minutes et cinq essais, et trois codes au plus partent par jour : Hublot n'écrit jamais à une adresse qui n'a pas dit oui.
- **Téléphone** : la notification part dans la minute, chiffrée pour l'appareil (Web Push, RFC 8291). L'interface ne le propose que sur un téléphone. Dix appareils au plus (`422` sur `label` au-delà). `endpoint` n'est accepté que s'il mène au service de notifications de Google, Mozilla, Apple ou Microsoft, et si la première notification est prise (`422` sinon : l'appareil n'est pas gardé). Un appareil qui n'existe plus est oublié, et se déconnecter sur un téléphone le retire.
- L'export du compte contient l'état de ces réglages et le nom des appareils (`alert_settings`), jamais leurs adresses ni leurs clés.

### 4.18 Agents
Ce que voit la personne, avec sa session :

| Méthode | Route | Corps | Réponse |
|---|---|---|---|
| GET | `/api/agents` | – | `200 { items: Agent[], total, server_url }`, même coupés, du plus ancien au plus récent. `server_url` : l'adresse à donner à un agent |
| POST | `/api/agents` | `{ "name", "can_write"?, "can_read_profile"?, "can_propose_searches"? }` | `201 { "agent": Agent, "key": "hublot_…" }` : un agent qui entre avec une clé, montrée cette seule fois |
| PATCH | `/api/agents/{id}` | les mêmes champs, tous facultatifs | `200 Agent` |
| POST | `/api/agents/{id}/revoke` | – | `200 Agent` : l'accès est coupé tout de suite, les mots restent |
| DELETE | `/api/agents/{id}` | – | `204` : l'agent, ses visites et ses mots disparaissent |
| POST | `/api/agents/requests/read` | `{ "request" }` | `200 { name, host, can_write, can_read_profile, known }` : ce qu'il faut montrer avant d'accepter. `known` : l'`Agent`, s'il a déjà été accepté, sinon `null` |
| POST | `/api/agents/requests/accept` | `{ "request", "name"?, "can_write"?, "can_read_profile"?, "can_propose_searches"? }` | `200 { "redirect_to" }` : où envoyer le navigateur |
| POST | `/api/agents/requests/refuse` | `{ "request" }` | `200 { "redirect_to" }` ; rien n'est enregistré |
| GET | `/api/agents/words` | – | `200 { items: AgentWord[], total }`, les plus récents d'abord, sans ceux des offres écartées |
| POST | `/api/agents/words/{id}/seen` | – | `204` : la personne a lu ce mot |
| GET | `/api/agents/proposals` | – | `200 { items: SearchProposal[], total }`, les plus récentes d'abord : celles qui attendent une réponse, et celles que la personne a acceptées |
| POST | `/api/agents/proposals/{id}/accept` | – | `200 { "search": JobSearchDetail, "searched": bool }` : la recherche est enregistrée, puis lancée. `searched` vaut `false` si le service n'a pas répondu ; elle est enregistrée quand même |
| POST | `/api/agents/proposals/{id}/refuse` | – | `204` : rien ne change |

- À la création comme à l'accord, un droit absent est **refusé**. Dix agents au plus par compte, sans compter ceux qui sont coupés (`422` sur `name`).
- `request` : la demande signée que l'agent apporte dans l'adresse de la page d'accord, `/app/agents/accept?request=…`. Elle vaut une demi-heure ; ensuite, ou si elle a été modifiée, `422` sur `request`.
- Le même agent accepté de nouveau (Claude sur un second ordinateur) reste un seul `Agent` : son nom et ses droits changent partout.
- Un agent n'écrit jamais dans une recherche : seule la personne, en acceptant, le fait. `can_propose_searches` n'est jamais demandé par la page d'accord (`requests/read` ne le dit pas) : la personne l'allume elle-même.
- Une proposition ne vaut plus si la recherche a changé depuis, si la même existe déjà, ou si l'agent est coupé ou n'a plus ce droit : elle quitte la liste. L'accepter donne alors `409 CONFLICT` ou `404` ; au-delà de dix recherches, `422` sur `name` ; si la recherche d'offres est fermée au compte, `403 JOB_SEARCH_RESERVED`.
- L'export du compte contient `agents` (`Agent[]`, avec leurs `messages: AgentWord[]` et leurs `proposals: SearchProposal[]`), jamais leurs clés.

Ce que voient les agents, sans cookie. Ces adresses et leurs réponses sont fixées par MCP et OAuth 2.1, pas par ce contrat :

| Méthode | Route | Rôle |
|---|---|---|
| POST | `/mcp` | le serveur MCP (`2026-07-28`, et les versions depuis `2025-03-26`). `Authorization: Bearer <clé ou jeton>`, sinon `401` avec `WWW-Authenticate` |
| GET | `/.well-known/oauth-protected-resource`, `/.well-known/oauth-protected-resource/mcp` | qui donne l'accès à `/mcp` |
| GET | `/.well-known/oauth-authorization-server` | comment le demander |
| GET | `/oauth/authorize` | demande d'accès : `303` vers la page d'accord, ou vers l'agent avec une erreur |
| POST | `/oauth/token` | un code ou un renouvellement, contre une heure d'accès |
| POST | `/oauth/register` | enregistrement d'un agent qui ne publie pas de fiche |

Le détail est dans le [guide des agents](AGENTS_EXPLAINED.md).

---

## 5. Phases de livraison (numérotation commune aux deux agents)

| Phase | Backend | Frontend |
|---|---|---|
| **P0 Fondations** | Workspace Cargo, Docker Compose, migrations, `/health`, `/config`, format d'erreur, `.env.example`, CI | Projet Vite, direction artistique (skill frontend-design), logo, routage, client API, mocks MSW, page d'accueil |
| **P1 Socle (exigences du TP)** | Inscription, connexion, sessions, profil, onboarding, CRUD candidatures, CRUD notes, tableau de bord | Inscription, connexion, onboarding (sans IA), tableau de bord, candidatures (kanban et liste), journal de bord |
| **P2 IA** | Réglages IA (clé personnelle, chiffrement, mode démo), analyse d'offre, extraction STAR, CRUD mémoire de carrière | Étape IA de l'onboarding et des paramètres, analyse d'offre, extraction STAR, mémoire de carrière |
| **P3 Entretiens** | Simulations orales tour par tour, évaluation, entretiens réels, progression | Salle d'entretien vocale, résultats, historique et progression, déclaration d'entretiens réels |
| **P4 Compte et LinkedIn** | Connexion LinkedIn (désactivée si non configurée), mot de passe, export et suppression du compte, finitions | Bouton LinkedIn, paramètres du compte, RGPD, tests de bout en bout, captures d'écran, README final |
| **P5 Intégration et déploiement** | Lecture complète d'un audio trop lourd avant le `413`, message d'année explicite, images Docker de production | Contrôle de taille audio, erreurs du profil visibles, messages LinkedIn, types nullables, mocks réalignés, suite de bout en bout contre le vrai backend ; DevOps : stack derrière Cloudflare Tunnel, GHCR, déploiement par runner |
| **P9 Conseils** | Compétences, certifications, filtres, comparaison, messages, import du CV, export Excel, priorités et bilan | Les mêmes, avec des textes courts et une infobulle « ? » pour les explications |
| **P11 Offres** | Communes et rayon, domaines, La bonne alternance, recherches enregistrées, alertes et notifications | Lieu complété en tapant, filtre par site, recherches et alertes |

À la fin de **P1**, tout ce que le barème du TP exige est fonctionnel : CRUD, persistance, branches et PR.
