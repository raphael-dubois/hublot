# Les conseils de Hublot, expliqués

Ce guide explique les fonctions du sprint P9, celles qui rendent Hublot plus autonome : elles lisent les annonces, suivent les compétences et proposent la suite. Il complète [`BACKEND_EXPLAINED.md`](BACKEND_EXPLAINED.md) et [`FRONTEND_EXPLAINED.md`](FRONTEND_EXPLAINED.md) ; les routes sont dans [`API_CONTRACT.md`](API_CONTRACT.md).

## 1. L'idée en une image

```
 annonce ──► analyse (IA) ──► compétences demandées ──┐
 profil ──────────────────────► compétences acquises ─┼──► suivi ──► plan, certifications,
 réalisations ────────────────► compétences prouvées ─┘             entraînement, export, priorités
```

Tout part des mêmes données : une annonce analysée une fois sert à toutes les autres fonctions, sans nouvel appel à l'IA.

## 2. Une compétence, une clé

« K8s », « Kubernetes » et « Kubernetes (K8s) » désignent la même compétence. `skill_key` (`hublot-core`, `domain/skill.rs`) leur donne la même clé, `kubernetes` : minuscules, sans accent ni ponctuation, synonymes courants réunis. L'analyse donne aussi à l'IA les noms déjà connus, pour qu'elle les reprenne.

`build_skills` rassemble quatre sources, et la personne garde le dernier mot :

| Source | Ce qu'elle dit |
|---|---|
| annonces des candidatures en cours | la compétence est demandée, exigée ou « un plus » |
| profil | elle est acquise |
| réalisations | elle est prouvée |
| `tracked_skills` | le statut choisi par la personne, et son plan |

Une compétence déclarée acquise rejoint le profil : les prochaines analyses en tiennent compte.

## 3. L'IA automatique

- **Le serveur n'appelle jamais l'IA de sa propre initiative.** C'est l'interface qui lance les appels, pendant que la personne utilise Hublot.
- `applications.analysis_todo` dit quelles annonces sont à lire : elles viennent d'être ajoutées ou modifiées. Rien d'autre à retenir, donc rien à perdre si l'onglet se ferme.
- `ai_settings.auto_analysis` coupe tout, depuis les paramètres.
- Une analyse ne change pas `updated_at` : elle ne réordonne pas la liste.

## 4. Ajouter une fonction IA

`ai/structured.rs` est le chemin commun. Une fonction fournit une `StructuredRequest` et reçoit un type Rust vérifié :

1. écrire la consigne dans `ai/prompts/fr/` ;
2. mettre les données de la personne dans `RequestPart::Data` : elles sont délimitées comme non fiables ;
3. décrire la réponse par un schéma JSON ;
4. fournir la réponse du mode démo, bâtie avec les vraies données ;
5. appeler `handle.ask::<MonType>(&demande)`, puis nettoyer et borner ce qui revient avant de l'enregistrer.

Les règles de sécurité communes, le délai (85 s) et le nouvel essai sont déjà gérés.

## 5. Filtrer ses candidatures

Livré par l'issue #82.

## 6. Comparer deux annonces

Livré par l'issue #83.

## 7. Coller une annonce

Une nouvelle candidature commence par l'annonce. On la colle, Hublot remplit l'entreprise, le poste, le contrat, le lieu, le télétravail et le salaire ; la personne relit, puis enregistre.

```
 texte collé ──► POST /applications/extract ──► champs surlignés ──► relecture ──► enregistrement
                                                       │
                                                       └──► GET /applications/similar ──► « déjà suivie ? »
```

**La lecture** (`ai/offer_reading.rs`). L'IA reçoit le texte de l'annonce, et rien d'autre sur la personne. Rien n'est enregistré. Ce que l'annonce ne dit pas vaut `null` : le schéma l'autorise partout, sinon l'IA serait obligée d'inventer. Sa réponse est ensuite vérifiée (`OfferDraft::clean`) : un contrat inconnu, une adresse web ou un salaire sans montant laissent le champ vide. En mode démo, `offer_reading/demo.rs` retrouve de vraies valeurs avec quelques mots courants (« chez », « Lieu : », « CDI », « k€ »).

**Ce que Hublot a le droit d'écrire** (`useAutoFill.ts`). Un champ vide, ou encore tel qu'il l'a rempli. Une valeur tapée n'est jamais remplacée, même pendant la lecture ; une seconde annonce remplace ce que la première avait rempli. Le surlignage s'efface dès que la personne modifie la valeur.

**La même offre, deux fois** (`domain/similar.rs`). Deux candidatures se ressemblent si elles ont la même adresse, ou la même entreprise et un intitulé proche. Les intitulés se comparent mot à mot, sans accent, genre, pluriel, « H/F » ni « CDI » : tous les mots de l'un doivent être dans l'autre, et il en faut au moins deux. « Développeur backend » ressemble à « Développeuse back-end Rust (H/F) », pas à « Développeur mobile ». L'alerte informe, avec un lien ; elle n'empêche jamais d'enregistrer.

Les pièges :

- **Coller ne prévient pas toujours.** Sur un téléphone, le clavier insère lui-même le presse-papiers, sans événement `paste`. On mesure donc le texte arrivé d'un coup (`arrivedAtOnce`) : moins de 80 caractères, c'est un nom ou un titre.
- **Un lien n'est pas une annonce.** Hublot n'ouvre pas les pages. Un lien collé rejoint son champ, donne la source (LinkedIn, Indeed, Welcome to the Jungle), et Hublot redemande le texte.
- **Des adresses qui changent à chaque visite.** Les paramètres de suivi (`utm_*`, `trackingId` de LinkedIn) ne comptent pas. La page d'accueil d'un site non plus : elle est commune à toutes ses annonces.
- **Deux fois la même règle.** Le backend simulé la refait (`mocks/features/offerReading.ts`). Ses tests et ceux de Rust ont les mêmes exemples : une règle se change des deux côtés.

## 8. Messages prêts à envoyer

Livré par l'issue #85.

## 9. Importer son CV

Livré par l'issue #86.

## 10. Suivre ses compétences

Livré par l'issue #88.

## 11. S'entraîner sur une compétence

Livré par l'issue #89.

## 12. Certifications

Livré par l'issue #90.

## 13. Export Excel

Livré par l'issue #87.

## 14. Priorités du jour

Livré par l'issue #91.

## 15. Bilan de la recherche

Livré par l'issue #92.
