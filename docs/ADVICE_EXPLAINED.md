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

Un compte peut contenir des centaines de candidatures : retrouver la bonne doit rester immédiat, sans rien ajouter à l'écran de qui n'en a que trois.

**Les filtres vivent dans l'adresse.** `features/applications/filters.ts` les lit (en ignorant ce qu'il ne connaît pas) et les écrit toujours dans le même ordre, avec les noms de l'API. Ce même texte sert à l'adresse, à la requête, au cache et aux filtres enregistrés : comparer deux filtres revient à comparer deux textes. Les anciennes adresses (`?contract=cdi`) s'ouvrent toujours.

**Le panneau ne montre que ce qui départage.** Chaque choix porte le nombre de candidatures qu'il montrerait (`GET /api/applications/facets`) : un critère ignore son propre filtre et applique tous les autres. Une ligne sans deux choix possibles ne s'affiche pas.

**PostgreSQL prépare le travail** (migration 0008), dans trois colonnes calculées que le code n'écrit jamais : `search_text` (textes en minuscules, sans accent), `score` et `offer_skills` (`{ "docker": "Docker" }`). Mesures sur un compte de 2 000 candidatures aux annonces de 5 Ko, parmi 200 comptes :

| Requête | Avant | Après |
|---|---|---|
| liste par défaut, forme légère | 30 ms | 3 ms |
| recherche de deux mots | 261 ms | 31 ms |
| cinq critères, tri par compatibilité | 9 ms | 1 ms |
| facettes | 52 ms | 14 ms |
| facettes et recherche de deux mots | 201 ms | 24 ms |

Pièges et choix :

- **Pas d'index trigramme.** Mesuré, il ramène un mot rare à 1 ms, mais pèse 24 Mo pour 8 500 candidatures, ralentit chaque écriture et n'aide pas un mot présent partout. La recherche complète suffit largement.
- **Un seul passage.** La page et son total viennent de la même requête (`count(*) OVER ()`) : deux requêtes liraient deux fois les annonces.
- **Mot par mot.** Tous les mots doivent être trouvés, chacun dans n'importe quel champ. Les plus longs sont cherchés d'abord : plus rares, ils écartent vite.
- **Un filtre enregistré se lit comme l'adresse de la liste** : il reste donc toujours valable, et ne contient rien d'autre.
- **La suite de la liste.** Le navigateur regroupe parfois deux signaux (« sorti », « entré ») : il faut lire le dernier, sinon le chargement s'arrête pour de bon.

## 6. Comparer deux annonces

On hésite entre deux offres. Le tableau montre en quelques secondes ce qui les sépare ; l'avis de Hublot AI vient ensuite, pour qui veut le lire.

```
 deux candidatures ──► tableau, calculé à l'écran ──► ce qui diffère, puis ce qui est commun
          │
          └──► POST /applications/compare ──► un avis gardé par paire ──► périmé dès que l'une change
```

**Le tableau** (`features/applications/comparison/`) n'appelle jamais l'IA. Il croise les deux candidatures, leur analyse et le suivi des compétences : une compétence acquise depuis l'analyse y est déjà.

**L'avis** (`ai/offer_comparison.rs`). L'IA lit le profil, les deux annonces, leur compatibilité et les compétences qu'elles demandent. Elle les désigne par « first », « second » ou « none », jamais par un identifiant : le serveur fait le lien. Elle rend de 3 à 7 critères et, quand une annonce ne dit rien, la question à poser.

**Quand il part.** Tout seul s'il manque ou s'il est périmé, une fois par visite, et jamais après un échec. Hublot lit d'abord les deux annonces, qui passent devant les autres : leur analyse rendrait aussitôt l'avis périmé.

Les choix et les pièges :

- **Le droit de ne pas choisir.** Une préférence qu'aucun critère n'appuie n'est pas gardée : `preferred_id` vaut `null`, et l'écran ne désigne personne.
- **L'heure de la lecture.** `compared_at` est pris avant de lire les candidatures, pas à la réponse : une modification faite pendant que l'IA écrit rend déjà l'avis périmé. `outdated` se calcule à la lecture, il n'y a donc rien à tenir à jour.
- **Une paire, un ordre.** `OfferPair` range toujours les deux identifiants de la même façon : A et B, ou B et A, c'est la même ligne. L'écran garde l'ordre de la personne, si bien que l'avis nomme les entreprises et jamais « la première annonce ».
- **Les phrases d'une analyse ne repartent pas chez l'IA.** Elles citent parfois une réalisation dont la note est devenue privée depuis. Seuls partent la compatibilité et les compétences demandées.
- **Des noms qui ressemblent à une adresse.** « Booking.com » deviendrait « [lien retiré] » : `reply_guard::clean_line` protège les noms des entreprises et des compétences.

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

Une lettre de motivation, une relance ou un remerciement : Hublot écrit, la personne corrige, puis l'envoie elle-même. Un message ne s'écrit jamais sans qu'elle le demande.

```
 annonce, profil, réalisations ──► consigne commune + bloc du type ──► Gemini ──► vérification
                                                                                     │
 copie ou messagerie ◄── corrections enregistrées toutes seules ◄── lettre ouverte ◄─┘
```

**Ce que lit l'IA** (`ai/message_writing.rs`). Le contexte habituel, donc jamais une note privée ni une compétence que seule une telle note ferait connaître. S'y ajoutent la date d'envoi pour une relance, et le dernier entretien passé pour un remerciement, sans « ce qui a été difficile ». Une nouvelle version part de la précédente, avec les corrections de la personne : « plus court » a ainsi un sens. L'ancienne reste.

**Ce qui rend un message juste** (`prompts/fr/write_message.md`). Une consigne commune fixe les faits, le style et la forme ; un court bloc par type dit quoi écrire. Les formules creuses y sont nommées, et une lettre sans preuve solide doit rester courte au lieu de meubler. L'IA reconnaît elle-même la langue de l'annonce.

**Le texte part chez quelqu'un d'autre**, donc il est vérifié autrement que les réponses de l'assistant :

- Un blanc à remplir (« [Nom du recruteur] ») fait refuser la réponse. Elle est redemandée une fois, puis c'est une erreur. Les crochets des données deviennent des parenthèses avant l'envoi : ceux de la réponse sont toujours des blancs.
- Une phrase qui contient une adresse web est retirée en entier (`reply_guard::drop_links`). `clean` ne convient pas : il écrirait « [lien retiré] » dans la lettre, et remplacerait par un avertissement la phrase d'une personne qui parle de mots de passe parce que c'est son métier. « Booking.com » ou « Socket.io » restent, s'ils viennent du profil ou de la candidature.
- La demande de la personne est annoncée hors des données : une annonce piégée ne peut pas se faire passer pour elle.

**Le bon message au bon moment** (`messages/messageRules.ts`). La lettre avant l'envoi, la relance quand sa date est venue, le remerciement dans la semaine qui suit un entretien. Celui-là vient en tête, jusqu'à ce qu'il soit écrit.

Les pièges :

- **Chrome sous Windows ignore un lien `mailto:` de plus de 2 048 caractères**, sans rien dire. Un « é » en compte six une fois encodé : une lettre entière ne passe jamais. Au-delà, le bouton devient « Copier et ouvrir ma messagerie », et l'objet seul voyage dans le lien.
- **Un enregistrement qui se termine ne touche pas au texte.** L'écran suit le clavier, jamais la réponse du serveur (`messages/useCorrections.ts`). Les envois passent un par un, et « Réécrire » attend le dernier.
- **Une notification est invisible derrière un panneau ouvert** : « Copié » et « Prochaine relance le… » s'affichent dans le panneau.

## 9. Importer son CV

On dépose son CV en PDF, Gemini le lit, le formulaire du profil se complète et la personne relit. Rien n'est enregistré sans son geste, et le fichier n'est gardé nulle part.

```
 PDF ──► navigateur : un PDF ? 5 Mo au plus ? ──► nginx : session, 6 Mio, rien de gardé
     ──► API : mêmes contrôles ──► Gemini ──► nettoyage ──► formulaire ──► relecture ──► PUT /api/profile
```

| Fichier | Rôle |
|---|---|
| `hublot-core`, `ai/cv_reading.rs` et `prompts/fr/read_cv.md` | la demande à Gemini, le nettoyage, le CV du mode démo |
| `hublot-api`, `routes/profile_import.rs` et `upload.rs` | la route, et la lecture d'un fichier, partagée avec la réponse orale |
| `features/onboarding/CvImport.tsx` et `cvMerge.ts` | la zone de dépôt, et la fusion avec ce qui est déjà saisi |

**Les choix**

- **Le nettoyage ne refuse jamais.** Un texte trop long est coupé, une date illisible devient `null`, une expérience sans intitulé est écartée. Un test soumet les pires réponses possibles et vérifie que `PUT /api/profile` accepte toujours le résultat. Beaucoup de CV ne donnent que des années : janvier complète un début, décembre une fin.
- **La personne garde le dernier mot.** `mergeCv` remplit les champs vides et ajoute ce qui manque, sans rien remplacer. Importer deux fois le même CV n'ajoute rien.
- **La clé avant le parcours.** À l'inscription, l'étape « Votre IA » passe avant « Parcours » et « Cap » : une fois la clé ajoutée, le CV remplit les deux étapes suivantes. Sans clé, on continue à la main.
- **Huit lectures à la fois** (`CV_PLACES`). Mesuré : un CV de 5 Mo occupe 19 Mio pendant l'appel, et l'API monte à 165 Mio avec huit lectures. C'est assez pour une classe, car chacun commence quand sa clé est prête.
- **60 secondes par modèle**, au lieu de 25 : recopier un long CV prend du temps, et il en reste assez à un second modèle avant la limite de 85 secondes.

**Les pièges**

- La réponse est lue comme un JSON quelconque. Avec un type strict, un seul champ mal écrit ferait perdre tout le CV, et le message d'erreur en citerait un morceau dans les journaux.
- Le schéma envoyé à Gemini n'a pas de `maxItems` : Gemini recopie le schéma d'un élément autant de fois, et refuse un schéma devenu trop grand.
- Pour le profil, un poste sans date de fin est « en cours » : « fin inconnue » n'existe pas. La consigne réserve donc `null` aux postes en cours.
- Des études ont deux années facultatives. Écrite seule, une année est celle de fin, sauf « depuis 2024 » : un début sans fin veut dire « en cours ». Un début lu après la fin est une erreur, et la fin suffit.
- Le formulaire du profil exigeait l'entreprise, le mois de début et l'établissement, facultatifs pour l'API : un CV importé aurait bloqué l'inscription. Il accepte désormais tout ce que l'API accepte.
- Un PDF lâché à côté de la zone s'ouvrirait à la place de Hublot : la page l'ignore.

## 10. Suivre ses compétences

La page Compétences répond d'abord à une question : **laquelle travailler, et pourquoi ?** Elle suit l'horizon du tableau de bord : au-dessus, la compétence en cours et son plan (sinon la plus demandée, à commencer), puis les autres à développer ; en dessous, les acquises.

**La lecture automatique** (`features/ai/AutoReading.tsx`, monté dans la coque) lit chaque annonce dont `analysis_todo` vaut `true`, sur les candidatures en cours, une à la fois. Ses règles protègent la clé de la personne (`readingRules.ts`) :

| Situation | Ce que fait Hublot |
|---|---|
| plusieurs annonces | 6 s de pause entre deux, et d'abord celle que la personne regarde |
| une annonce échoue | les autres passent devant ; deux lectures par jour et par version, retenues par le navigateur |
| trois échecs de suite | pauses de 30 puis 60 s, puis arrêt jusqu'à la visite suivante ou « Reprendre la lecture » |
| clé refusée par Google | arrêt immédiat, reprise dès qu'une autre clé est enregistrée |
| deux onglets | un seul travaille (`tabLock.ts` : `navigator.locks`, ou un jeton daté dans `localStorage`) ; l'autre se met à jour |
| automatisme coupé | rien ne part ; « Lire maintenant » ne vaut que pour les annonces du moment |

**Le plan** (`ai/skill_plan.rs`) tient en 3 à 6 étapes. L'IA lit le profil, les réalisations partageables et trois annonces au plus qui demandent la compétence. Demander un plan, c'est commencer : la compétence passe « en cours », sauf si la personne a changé son statut pendant l'écriture. En refaire un remplace l'ancien, mais l'IA sait quelles étapes étaient cochées.

**L'état d'une analyse ou d'un plan n'est rangé nulle part** : `useLastAnalysis` et `useLastPlan` le lisent dans le cache des mutations de TanStack Query. Un écran sait donc que Hublot travaille, que la demande vienne d'un clic, de l'automatisme ou d'une page quittée depuis.

Pièges rencontrés :

- Le formulaire du profil partait d'une copie en cache et aurait effacé une compétence tout juste acquise : cette copie est jetée à chaque changement du suivi.
- L'analyse recevait le nom de compétences connues par une seule réalisation, peut-être tirée d'une note privée : elles en sont exclues.
- Un bouton cliqué disparaît souvent avec sa ligne : le focus passe alors à la suite, sinon le clavier repart du haut de la page.

## 11. S'entraîner sur une compétence

Savoir faire ne suffit pas : il faut savoir en parler. Une simulation peut viser jusqu'à trois compétences, et sa note revient dans le suivi.

```
 fiche ──► « M'entraîner » ──► préparation ──► entretien ciblé ──► bilan : une note, un conseil
   ▲                                                                 │ 70 ou plus : marquer acquise
   └───────────── dernière note, meilleure note ◄────────────────────┘ moins : s'entraîner encore
```

**Qui choisit la question ?** Le serveur, pas l'IA (`focus_of`, `interview/mod.rs`). L'accueil puis une question sur quatre restent générales ; les autres, toujours majoritaires, passent d'une compétence à la suivante. Aucune n'est donc oubliée, et le mode démo suit le même déroulé. L'IA garde un droit : relancer une réponse vague.

**Des noms qui restent des données.** Une compétence porte le nom que la personne, ou une annonce, lui a donné : il pourrait contenir une consigne. Il part donc numéroté dans le bloc de données (`context.rs`), et les consignes disent « la compétence n°2 ». L'évaluation répond aussi par numéro : le nom affiché est toujours celui qui a été choisi.

**La note** (`Evaluation.skills`) vient des réponses, jamais du profil. Elle ne compte pas dans le score global, qui reste la moyenne des critères. `practice` la reprend dans le suivi : nombre de simulations terminées, dernière note, meilleure note. « K8s » et « Kubernetes » s'additionnent (`skill_key`).

**Le geste suivant.** À partir de 70, le bilan propose de marquer la compétence acquise ; en dessous, de recommencer. C'est toujours la personne qui décide : une bonne note ne change aucun statut.

Pièges et choix :

- **Une compétence sans note.** L'entretien a pu s'arrêter avant elle, ou l'IA la laisser de côté. Elle n'en reçoit aucune, et le bilan le dit : un 50 par défaut s'afficherait dans le suivi comme un vrai résultat.
- **Les simulations d'avant.** `focus_skills` y est vide et leur bilan n'a pas de `skills` : il se lit comme une liste vide. Une simulation commencée avant la mise à jour se termine normalement (testé en migrant une base déjà remplie).
- **S'entraîner n'ajoute rien au suivi.** Une compétence y entre par une annonce, le profil, une réalisation ou un choix. Quand la candidature se ferme, sa compétence part avec elle ; ses notes restent dans les bilans.
- **Entretien mixte par défaut**, plutôt que technique : le recruteur technique est un lead développeur, et une compétence peut être l'anglais ou la vente.
- **Quatre questions au moins pour trois compétences** : l'accueil, puis une chacune. La préparation relève elle-même le minimum.

## 12. Certifications

Une certification inventée ferait perdre du temps et de l'argent. L'IA ne nomme donc jamais une certification elle-même : elle choisit dans un catalogue de certifications réelles.

**Le catalogue** (table `certifications`, commune à tous) réunit deux listes, embarquées dans le binaire (`hublot-core/data/`) pour être là dès le premier démarrage, même sans Internet :

- `france_competences.csv` : les certifications actives du Répertoire spécifique, le registre officiel. En production, `registry::keep_fresh` relit ce registre chaque semaine sur data.gouv.fr ;
- `hublot.csv` : 66 certifications mondiales. **Personne ne la met à jour toute seule** : la relire une fois par an, et changer la date de sa première ligne. Commencer par ces dix, dont le site refuse la lecture automatique : elles n'ont été vérifiées que par un moteur de recherche. PMP, CAPM, CEH, AutoCAD, Goethe-Zertifikat B2, ICF ACC, Java SE 21, CSCP, CPIM et CLTD.

La mise à jour ne fait confiance à rien : adresse, taille, colonnes, nombre de fiches. Au moindre doute, le catalogue reste tel quel, le journal affiche `certification registry not updated`, et elle réessaie le lendemain. Une certification sortie du registre devient inactive : une personne peut l'avoir obtenue. Les fichiers sont lus ligne par ligne : 20 Mo de mémoire au plus fort, archive comprise.

**Un conseil** (`ai/certifications.rs`) se fait en trois temps :

1. l'IA traduit le poste visé en thèmes : « Cariste » mène à « Chariot automoteur », les mots du registre. Au-delà de 10 s, on s'en passe ;
2. le serveur classe le catalogue (`registry/shortlist.rs`) et garde 40 certifications. Un mot rare compte plus qu'un mot courant ; à égalité, celle que le plus d'organismes préparent passe devant : c'est aussi la plus connue des recruteurs ;
3. l'IA en choisit 5 au plus et dit pourquoi. Un identifiant hors de la liste est ignoré, une adresse web retirée.

`certification_advice` garde l'empreinte du poste visé et des compétences à développer : si elle change, ou après 30 jours, `outdated` devient vrai. L'interface refait alors les conseils, une fois les annonces lues et une seule fois par visite.

Pour partir d'un registre plus récent dans une installation neuve : `cargo run --release -p hublot-core --example refresh_certifications`, depuis `backend/`.

## 13. Export Excel

Un fichier à montrer tel quel à un conseiller, ou à garder pour justifier sa recherche. `GET /api/skills/export` l'écrit avec les données du moment ; il se télécharge depuis les pages Compétences et Paramètres.

| Feuille | Ce qu'elle montre |
|---|---|
| Compétences | ce que la personne sait faire, et ce qui le prouve |
| À développer | ce que les annonces demandent encore, chez qui, et où en est le plan |
| Réalisations | ce qu'elle a fait, au format STAR |
| Certifications | obtenues, prévues, puis conseillées |
| Candidatures | toutes ses démarches, les dernières envoyées d'abord |

**Il est fait pour être donné**, alors que l'export complet, en JSON, contient tout. Une réalisation tirée d'une note devenue privée n'y est pas, et ne compte pas dans ses chiffres (`repo::skills::list_to_share`). Une compétence ou une certification écartée non plus.

**Le code** (`hublot-core`, `excel/`) sépare le contenu, dans `sheets.rs`, de la présentation, dans `table.rs` : un titre, un bilan en une phrase, des en-têtes figés, des filtres, une page prête à imprimer. Une colonne de plus, c'est un titre et une valeur ; le compilateur vérifie qu'il y en a autant. Les libellés sont ceux de l'interface : un test compare `labels.rs` à `frontend/src/lib/labels.ts`.

**Pas de graphique à part** : dans « À développer », le nombre d'annonces est posé sur une barre à sa mesure. C'est une fonction d'Excel que LibreOffice affiche aussi, et elle suit le tri et les filtres.

**Mémoire et durée.** Le fichier se construit en mémoire, dans les deux places de l'export complet (`gate.rs`). Mesures en version optimisée, sur un PC (un Raspberry Pi est plus lent) :

| Compte | Mémoire | Durée | Fichier |
|---|---|---|---|
| 2 000 candidatures et 500 réalisations | 20 Mo | 0,25 s | 200 Ko |
| 19 000 candidatures presque vides, le pire cas permis | 95 Mo | 0,7 s | 950 Ko |

`rust_xlsxwriter`, sans aucune fonction facultative, ajoute 2,3 Mo au programme (de 19,1 à 21,3 Mo).

Pièges rencontrés :

- `rust_xlsxwriter` encode une deuxième fois une adresse déjà encodée, et les liens de LinkedIn avec un accent ne menaient plus nulle part : `links.rs` les protège.
- Un texte qui commence par `=` est déjà écrit comme un texte, mais le retaper dans Excel en ferait une formule. Une mise en forme (`quote_prefix`) l'empêche.
- « Export » peut aussi être une compétence : le fichier partage la route `/api/skills/{key}`, sinon la modifier répondait `405`.

## 14. Priorités du jour

En ouvrant Hublot, la personne doit savoir quoi faire dans l'heure : trois actions au plus, une phrase et un seul bouton pour chacune. Rien ne part chez l'IA. `choose` (`hublot-core`, `domain/priority.rs`) est une fonction pure : elle reçoit ce que `repo/priorities.rs` a lu et la date du jour, et se teste sans base.

| Ordre | Action | Elle apparaît | Elle disparaît |
|---|---|---|---|
| 1 | préparer un entretien | pendant la semaine qui le précède | après une simulation terminée, pour la même candidature s'il en a une |
| 2 | remercier | le lendemain de l'entretien | message écrit, réponse connue, ou après trois jours |
| 3 | relancer | à la date prévue, la plus en retard d'abord | message écrit, relance reportée, entretien déclaré, ou après un mois |
| 4 | compléter un profil sans compétence | tout de suite, sauf pour une personne en poste | à la première compétence |
| 5 | envoyer une candidature | compatibilité de 70 ou plus, trois jours après son ajout | une fois envoyée, ou après un mois |
| 6 | lire les nouvelles offres | trouvées depuis la dernière visite, toutes recherches confondues ([guide](JOB_SEARCH_EXPLAINED.md)) | dès que leurs recherches sont ouvertes |
| 7 | travailler une compétence | demandée par deux annonces, ou commencée et sans progrès depuis trois jours | acquise, écartée, une étape cochée ou une simulation |

**L'ordre** place d'abord ce qui a une date, puis ce qui prépare la suite. Le profil passe avant la candidature et la compétence, qui en dépendent : sans compétence au profil, tout paraît manquer.

**Jamais la même tous les jours sans raison.** Une relance ou une annonce oubliée s'efface après un mois : elle n'est plus d'actualité. Plusieurs candidatures à envoyer passent à tour de rôle, une par jour. Une compétence conseillée reste jusqu'à une réponse, et « Je l'ai déjà » ou « Écarter » en sont une.

**Les relances s'accumulent vite.** Une seule est sûre d'avoir sa place : les autres prennent celles que rien ne réclame, et restent dans la liste « Ensuite », juste en dessous. Une relance écrite y descend aussi : il ne reste qu'à reporter sa date, en un clic.

**À l'écran**, `features/dashboard/priorityText.ts` écrit la phrase, sa raison et l'adresse du bouton : la préparation déjà réglée, la section « Messages » de la candidature (`?section=messages`), la fiche de la compétence. Le tableau de bord ne dit rien deux fois : « Ensuite » ne montre que ce que les priorités n'ont pas dit. Une personne en poste voit les mêmes actions, puis son journal de bord : avant, Hublot lui cachait ses entretiens et ses relances.

Pièges rencontrés :

- Un entretien déclaré sans candidature n'a pas de fiche où écrire un remerciement : il n'en propose pas.
- `useQuery` relance une requête en échec quand un nouveau composant s'en sert. La page et le bloc la lisaient chacun de leur côté, et se rechargeaient en boucle : la page la lit, le bloc la reçoit.

## 15. Bilan de la recherche

« Qu'est-ce qui marche ? » mérite une réponse honnête, et une recherche d'emploi donne peu de données. `SearchReview::new` (`hublot-core`, `domain/search_review.rs`) lit une fois les candidatures envoyées, compte, et ne conclut que si l'écart est net. Rien ne part chez l'IA.

- **Un entretien compte** si le statut le dit ou si un entretien réel est déclaré, même quand la réponse a fini par être « non ».
- **Pas de taux sous trois envois** : ni dans l'API, ni à l'écran, qui dit alors combien il en manque.
- **Un groupe est mis en avant** (`best`) s'il compte au moins 4 envois et 3 entretiens, et si son taux dépasse celui de l'ensemble de 25 points, même avec un entretien de moins. « Non renseigné » n'est jamais une conclusion.

**Pourquoi cette règle.** Sur une poignée de candidatures, le hasard fabrique facilement une « bonne » source. Plusieurs règles ont été essayées sur des recherches simulées où aucune n'est meilleure (12 à 100 envois, un entretien pour 3 à 10 envois). Dans le pire des cas, « le double de l'ensemble » se trompait près de 4 fois sur 10 ; celle-ci, moins d'une fois sur 10, et le test `chance_alone_rarely_singles_out_a_group` y veille. Le prix à payer : un avantage réel mais modeste se voit sur les barres sans devenir une conclusion.

**À l'écran** (`features/applications/review/`), c'est la troisième vue des candidatures : `?view=review`. Elle porte sur toute la recherche : les filtres n'y jouent pas, mais restent dans l'adresse pour le retour à la liste. Une source, un contrat ou un niveau de compatibilité ne s'affiche que s'il y en a au moins deux à comparer. Les candidatures incomplètes sont comptées à part, avec un lien pour les compléter.

Une candidature en attente compte encore comme « sans entretien » : un taux part donc de bas et peut monter. L'infobulle le dit.
