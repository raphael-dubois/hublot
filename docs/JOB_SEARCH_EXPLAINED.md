# La recherche d'offres, expliquée

La page **Offres** cherche un poste sur plusieurs sites à la fois, et transforme une annonce en candidature d'un clic. Les routes sont dans [`API_CONTRACT.md`](API_CONTRACT.md), section 4.15 ; le dessin de la page, dans [`frontend/DESIGN.md`](../frontend/DESIGN.md).

## 1. L'idée en une image

```
 poste, lieu, contrat, date ──► freehire ──► tri de Hublot ──► 100 offres gardées
                                                                     │
      candidature à postuler ◄── « Suivre cette offre » ◄── lecture ─┘
```

[freehire](https://freehire.me/docs/api.md) réunit les annonces de LinkedIn, HelloWork, Welcome to the Jungle, Cadremploi, EURES et des sites d'employeurs. Il répond sans clé, avec le texte complet de chaque annonce.

## 2. Qui peut chercher, et pourquoi

Les [conditions de freehire](https://freehire.me/terms) réservent l'usage gratuit à un usage personnel : sa propre recherche d'emploi, un travail de recherche, ou un outil que l'on utilise pour soi. Montrer ses offres dans un service proposé à d'autres, **payant ou non**, demande un forfait. Que Hublot soit gratuit et open source n'y change rien : ce qui compte, c'est qui lit les offres. (Conditions lues le 26 décembre 2026.)

La recherche est donc réservée par défaut à la personne qui a installé Hublot. La variable `JOB_SEARCH_ACCESS` en décide :

| Valeur | Qui cherche |
|---|---|
| `owner` (défaut) | le premier compte créé sur ce serveur |
| `alex@exemple.fr,sam@exemple.fr` | les comptes qui ont une de ces adresses |
| `everyone` | tous les comptes : seulement avec un forfait, ou l'accord écrit de freehire |
| `off` | personne ; le serveur ne contacte jamais freehire |

Une valeur mal écrite empêche l'API de démarrer : une faute de frappe n'ouvre ni ne ferme rien en silence.

Avec `owner`, si le premier compte est supprimé, le plus ancien des autres prend sa place. Pour ne dépendre que de vous, mettez votre adresse.

**Les autres comptes ne sont pas laissés de côté.** À la fin de l'inscription, Hublot les invite à se renseigner sur freehire. La page Offres leur dit pourquoi elle est fermée, comment installer leur propre Hublot, et ouvre leur recherche sur LinkedIn, Indeed, HelloWork, Welcome to the Jungle et France Travail. Une annonce collée se suit comme les autres.

## 3. Ce qui part, ce qui reste

- **Partent** : le poste, le lieu, le contrat et l'ancienneté. Ni nom, ni adresse e-mail, ni profil.
- **Restent sur le serveur** : la dernière recherche et ses offres, avec leur texte (`job_searches`, `job_offers`). Elles sont dans l'export du compte et disparaissent avec lui.
- **Le serveur seul parle à freehire**, en `https`, sans suivre de redirection, avec un délai de 20 s et une réponse de 8 Mo au plus. Les journaux disent combien d'offres sont arrivées, jamais ce qui était cherché.
- **Le lien d'une annonce** mène au site d'origine en passant par freehire. Seule la personne l'ouvre, jamais Hublot.

## 4. D'une recherche à une liste

`Freehire::search` (`hublot-core`, `job_search/freehire.rs`) pose une ou deux questions, en une seconde environ.

1. **Exactement ce qui est demandé** : tous les mots dans l'intitulé, les plus récentes d'abord.
2. **S'il y en a moins de 25**, une demande plus large. Hublot n'en garde que les intitulés qui contiennent au moins la moitié des mots, dont un qui dit le métier. « Chargé de facturation » n'est pas proche de « Chargé de communication » : `VAGUE_WORDS` liste ces mots passe-partout.

Le reste se fait chez Hublot, avec des règles fixes, sans IA :

| Module | Ce qu'il règle |
|---|---|
| `place.rs` | freehire connaît « Aix-en-Provence », pas « Aix en Provence », « Paris 11e » ni « Bretagne ». Une région devient ses grandes villes, « télétravail » devient un filtre. |
| `contract.rs` | freehire ne distingue pas un CDI d'un CDD. Hublot lit l'intitulé, puis le texte, sans se laisser prendre par une agence qui recrute « en intérim, CDD et CDI ». |
| `reading.rs` | noms de sites et d'entreprises, salaire en français, texte débarrassé de ses étoiles et de ses lignes de tirets. |
| `words.rs` | petits mots, « H/F » et signes qui ont un sens pour le service. |
| `mod.rs` | un même poste vu sur deux sites n'apparaît qu'une fois, avec la meilleure adresse : celle de l'employeur, puis un site connu. |

Les compétences du profil que l'annonce cite sont retrouvées en mots entiers (`cited_skills`). L'interface les surligne et peut trier par leur nombre.

## 5. Les nouvelles offres

Rien ne tourne en arrière-plan sur le serveur. Quand la personne revient et que la dernière recherche a plus de douze heures, l'interface la relance (`useFreshOffers`). Ce qui vient d'arriver est « nouveau » jusqu'à la prochaine visite de la page, et le tableau de bord l'annonce dans ses priorités. Une offre déjà vue sur un autre site n'est pas nouvelle. Une offre écartée ne revient pas, même par un autre site.

La même recherche relancée dans la minute ne dérange pas freehire, et deux recherches au plus lui parlent en même temps.

## 6. Quand freehire ne répond pas

Le service est jeune : environ 88 % de disponibilité sur trois mois. Les dernières offres restent lisibles, la page dit ce qui se passe et de quand elles datent. L'API répond `503 JOB_SEARCH_UNAVAILABLE` ; dans les journaux de `hublot-api`, la ligne `job search failed` donne la raison.

**Changer de service** : écrire un autre `OfferSource` (`job_search/mod.rs`) et le brancher dans `AppState::new`. Ni la base, ni les routes, ni l'écran ne changent.

## 7. En développement

`JOB_SEARCH_DEMO=true` (le défaut, refusé en production) invente des offres : ni les tests ni la CI ne contactent freehire. Pour essayer le vrai service, `JOB_SEARCH_DEMO=false` dans `backend/.env`.

## 8. Pièges rencontrés

- **Le canton de Fribourg s'écrit « FR »** : des annonces suisses passaient pour françaises. Leurs deux sites sont écartés.
- **Trois postes au même intitulé dans la même agence** ne sont pas des doublons : sur un même site, seul un texte identique les confond.
- **« Offre écartée. Annuler » prend la place de l'offre** au lieu de disparaître dans une notification : la liste ne bouge pas, et un clic de trop se rattrape sans se presser.
- **Une offre marquée « Nouvelle » le reste tant que la page est ouverte**, même si la liste est relue entre-temps : sinon la marque s'effaçait au retour d'un autre onglet.
