# La recherche d'offres, expliquée

La page **Offres** garde jusqu'à dix recherches, chacune sur plusieurs sites à la fois. Hublot les relance tout seul, prévient des nouvelles offres, et transforme une annonce en candidature d'un clic. Les routes sont dans [`API_CONTRACT.md`](API_CONTRACT.md), sections 4.15 à 4.17 ; le dessin de la page, dans [`frontend/DESIGN.md`](../frontend/DESIGN.md).

## 1. L'idée en une image

```
 poste, lieu, distance,     ┌─► freehire ────────────┐
 contrat, date, sites ──────┤                        ├─► tri de Hublot ──► 100 offres par recherche
        ▲                   └─► La bonne alternance ─┘                         │        │
        │                       (alternances, avec sa clé)                     │        │
        │                                                                      │        │
        └── deux fois par jour, même Hublot fermé ──► notification ◄───────────┘        │
                                          cloche, téléphone, e-mail ◄──┘                │
                                                                                        │
                         candidature à postuler ◄── « Suivre cette offre » ◄── lecture ─┘
```

[freehire](https://freehire.me/docs/api.md) réunit les annonces de LinkedIn, HelloWork, Welcome to the Jungle, Cadremploi, EURES et des sites d'employeurs. Il répond sans clé, avec le texte complet de chaque annonce. **La bonne alternance**, le service public de l'alternance, s'y ajoute pour une recherche d'alternance, si le serveur a sa clé ([comment l'obtenir](DEPLOYMENT.md#la-bonne-alternance)).

## 2. Qui peut chercher, et pourquoi

Les [conditions de freehire](https://freehire.me/terms) réservent l'usage gratuit à un usage personnel : sa propre recherche d'emploi, un travail de recherche, ou un outil que l'on utilise pour soi. Montrer ses offres dans un service proposé à d'autres, **payant ou non**, demande un forfait. Que Hublot soit gratuit et open source n'y change rien : ce qui compte, c'est qui lit les offres. (Conditions lues le 26 décembre 2026.)

La recherche est donc réservée par défaut à la personne qui a installé Hublot. La variable `JOB_SEARCH_ACCESS` en décide :

| Valeur | Qui cherche |
|---|---|
| `owner` (défaut) | le premier compte créé sur ce serveur |
| `alex@exemple.fr,sam@exemple.fr` | les comptes qui ont une de ces adresses |
| `everyone` | tous les comptes : seulement avec un forfait, ou l'accord écrit de freehire |
| `off` | personne ; le serveur ne contacte jamais freehire |

Une valeur mal écrite empêche l'API de démarrer : une faute de frappe n'ouvre ni ne ferme rien en silence. La même règle vaut pour les alertes : un compte à qui la recherche est fermée garde ses recherches, mais le serveur ne les relance plus.

Avec `owner`, si le premier compte est supprimé, le plus ancien des autres prend sa place. Pour ne dépendre que de vous, mettez votre adresse.

**Les autres comptes ne sont pas laissés de côté.** À la fin de l'inscription, Hublot les invite à se renseigner sur freehire. La page Offres leur dit pourquoi elle est fermée, comment installer leur propre Hublot, et ouvre leur recherche sur LinkedIn, Indeed, HelloWork, Welcome to the Jungle et France Travail. Une annonce collée se suit comme les autres.

## 3. Ce qui part, ce qui reste

- **Partent** : le poste, le lieu, le contrat, l'ancienneté et les sites choisis. Autour d'une commune, freehire reçoit la liste des communes du rayon ; La bonne alternance, la position de la commune, la distance et des codes de métier. Ni nom, ni adresse e-mail, ni profil, ni le nom donné à la recherche.
- **Ne part pas** : ce que la personne tape dans « Lieu » avant de chercher. Hublot connaît lui-même toutes les communes.
- **Restent sur le serveur** : les recherches (`job_searches`), leurs offres avec leur texte (`job_offers`, `job_search_offers`) et les notifications. Elles sont dans l'export du compte et disparaissent avec lui.
- **Le serveur seul parle à ces services**, en `https`, sans suivre de redirection, avec un délai de 20 s et une réponse de 8 Mo au plus. Les journaux disent combien d'offres sont arrivées, jamais ce qui était cherché, ni la clé.
- **Les alertes** partent seulement si la personne l'a demandé (section 7). Le service de notifications du téléphone les transporte chiffrées, sans pouvoir les lire. L'hébergeur de courrier du serveur, lui, voit les e-mails qu'il porte.
- **Le lien d'une annonce** mène au site d'origine en passant par freehire. Seule la personne l'ouvre, jamais Hublot.

## 4. D'une recherche à une liste

Hublot lit d'abord ce qui est écrit : une commune ou un texte libre, un métier ou un domaine. Il interroge ensuite freehire (`job_search/freehire.rs`), en deux demandes au plus et une seconde environ. Tout se fait avec des règles fixes, sans IA.

### Un métier

« Comptable » ou « Développeur web » se cherchent dans les intitulés.

1. **Exactement ce qui est demandé** : tous les mots, les plus récentes d'abord.
2. **S'il y en a moins de 25**, une demande plus large. Hublot n'en garde que les intitulés qui contiennent au moins la moitié des mots, dont un qui dit le métier. « Chargé de facturation » n'est pas proche de « Chargé de communication » : `VAGUE_WORDS` liste ces mots passe-partout.

Une seule lettre ne dit pas quel métier chercher : elle est refusée, sauf pour les langages C et R (`is_too_short`).

### Un domaine

« Comptabilité », « RH » ou « IT » ne sont pas des mots d'intitulé : un gestionnaire de paie travaille dans les ressources humaines, son annonce ne le dit pas. Quand toute la recherche nomme un des 25 domaines de `domains.rs`, Hublot demande les catégories de freehire, et à part les intitulés qui contiennent un mot du domaine. Toutes ces offres répondent à la recherche, et la page le dit : « Tout le domaine « comptabilité » ».

Une catégorie n'a été retenue qu'après lecture de cent vrais intitulés, si neuf sur dix au moins étaient du domaine. Sans catégorie assez juste, seuls les mots servent. Pour ajouter un domaine, faites la même lecture : un domaine douteux vaut moins que pas de domaine.

### Une commune et une distance

- **35 000 communes sont dans Hublot**, avec leurs codes postaux et leur position. `GET /api/towns` les propose pendant la frappe, en moins d'une milliseconde sur un serveur ordinaire. Avec les métiers de La bonne alternance, elles ajoutent 1,6 Mo à un programme de 25 Mo.
- **Un lieu écrit en entier est reconnu** sans être choisi : « Rennes », « 35000 », « 69003 Lyon », « Lyon, Rhône-Alpes », ou un ancien nom toujours employé (« Évry »). La distance est alors de 30 km. Une région, plusieurs villes et « télétravail » restent un texte libre, sans distance.
- **Chaque offre est mesurée.** freehire connaît les villes, pas les distances : Hublot lui donne toutes les communes du rayon, puis vérifie chaque réponse, à vol d'oiseau, d'un centre à l'autre. Une offre trop loin, ou dont rien ne dit où est le poste, n'est pas montrée. (Autour d'une commune, 263 annonces sur 263 disaient où.)
- **Entre deux homonymes, l'annonce tranche** : Bassens est en Gironde et en Savoie. Hublot lit le pays, puis la région, le département ou le code postal ; sans rien de tout cela, il prend la commune la plus peuplée. Prendre la plus proche se trompait à chaque fois.
- **Un télétravail complet** suit la même règle. « Télétravail », à la place du lieu, les trouve tous.

### Une alternance

La bonne alternance cherche par code de métier, pas par mot. `trades.rs` trouve les codes dont les appellations contiennent tous les mots (« Développeur web » donne `M1855`) ; un domaine a les siens dans `domains.rs`. C'est large : Hublot relit ensuite chaque intitulé, comme pour freehire. Les deux services sont interrogés en même temps, et une offre vue des deux côtés n'apparaît qu'une fois.

> Ce client est écrit d'après la documentation du service et testé contre un faux serveur. Il n'a pas encore servi avec une vraie clé.

### Les modules

| Module | Ce qu'il règle |
|---|---|
| `towns.rs` | les communes : suggestions, commune qu'un texte désigne, homonymes, distances. |
| `place.rs` | le lieu comme freehire le connaît : les communes du rayon, une région qui devient ses grandes villes, « télétravail » qui devient un filtre. Puis le lieu de chaque offre : « Vitré et 3 autres villes ». |
| `domains.rs` | les domaines, leurs catégories, leurs mots et leurs codes de métier. |
| `contract.rs` | freehire ne distingue pas un CDI d'un CDD. Hublot lit l'intitulé, puis le texte, sans se laisser prendre par une agence qui recrute « en intérim, CDD et CDI ». |
| `reading.rs` | noms de sites et d'entreprises, salaire en français, texte débarrassé de ses étoiles et de ses lignes de tirets. |
| `words.rs` | petits mots, « H/F » et signes qui ont un sens pour le service. |
| `alternance.rs`, `trades.rs` | La bonne alternance, et les métiers qu'elle connaît. |
| `calling.rs` | l'appel d'un service : `https`, délai, taille, et des erreurs qui ne disent jamais ce qui était cherché. |
| `sites.rs` | le nom de chaque site, et le choix de la personne traduit pour le service. |
| `mod.rs` | un même poste vu sur deux sites n'apparaît qu'une fois, avec la meilleure adresse : celle de l'employeur, puis un site connu. |

Les compétences du profil que l'annonce cite sont retrouvées en mots entiers (`cited_skills`). L'interface les surligne et peut trier par leur nombre.

## 5. Plusieurs recherches, une seule fois chaque offre

Deux recherches trouvent souvent la même annonce. Elle n'est gardée qu'une fois par compte :

| Où | Quoi |
|---|---|
| `job_offers` | l'annonce, et ce que la personne en a fait : vue, écartée |
| `job_search_offers` | quelle recherche l'a trouvée, et ce qui en dépend : lieu affiché, distance, exacte ou proche |

Vue, écartée ou suivie dans une recherche, elle l'est donc dans les autres. Si chacune a trouvé **le même poste sur un site différent**, ce sont deux annonces, et l'une suit l'autre (`same_jobs`). Une offre que plus aucune recherche ne trouve s'en va, sauf si un agent l'a gardée : elle reste deux mois dans la recherche où il l'a vue, même si la personne en change les critères. Une offre écartée reste deux mois, sans son texte, pour être reconnue.

Changer les critères relance la recherche ; changer son nom ou son alerte, non. Sans nom choisi, elle porte les mots cherchés. Si une réponse arrive après que la personne a changé d'avis, elle est abandonnée (`renew`). Un agent peut proposer une recherche ou un changement : la personne accepte ou refuse ([guide des agents](AGENTS_EXPLAINED.md#5-les-recherches-proposées)).

La même recherche relancée dans la minute ne dérange pas freehire, et deux recherches au plus lui parlent en même temps.

## 6. Les alertes

En production, `alerts::watch` (`hublot-api`) fait un passage tous les quarts d'heure environ. `alerts::pass` relance les recherches dues, **une par une**, avec une pause entre deux :

- leur alerte est active, et elles datent de presque douze heures : deux fois par jour, donc ;
- il est entre 7 h et 21 h à Paris ;
- la personne est venue dans Hublot depuis moins de trente jours (la cloche demande ses notifications, c'est le signe qu'elle est là) ;
- la recherche lui est ouverte (`JOB_SEARCH_ACCESS`).

Ce qui arrive est « nouveau » jusqu'à ce que la personne ouvre la recherche. Le tableau de bord le compte, toutes recherches confondues. Les offres **exactes et jamais vues** donnent une notification, écrite dans la même transaction :

- une par recherche ; si la précédente n'est pas lue, elle est remplacée, avec le nouveau total ;
- une offre n'est annoncée qu'une fois, même si plusieurs recherches la trouvent ;
- une liste coupée à cent offres en laisse voir de plus anciennes quand d'autres s'en vont : elles s'affichent, sans être annoncées ;
- rien de neuf, pas de notification.

La table `notifications` ne sait rien des offres : un sujet, deux textes, une page à ouvrir. D'autres fonctions peuvent y écrire. Une notification s'efface après soixante jours.

## 7. Les recevoir ailleurs que dans Hublot

La cloche suffit pour qui ouvre Hublot chaque jour. Dans *Paramètres → Alertes*, la personne peut aussi recevoir ses nouvelles par e-mail et sur son téléphone. Tout est coupé au départ. En production, le **facteur** (`postman::watch`) passe chaque minute et porte ce qui n'est pas encore sorti :

| | Téléphone | E-mail |
|---|---|---|
| Quand | dans la minute | une fois par jour, entre 8 h et midi à Paris |
| Quoi | chaque notification non lue de moins d'un jour | les notifications non lues arrivées depuis le dernier message |
| L'accord | la question du navigateur, puis une première notification qui prouve que tout marche | un code à six chiffres, envoyé à l'adresse du compte |
| Si l'envoi rate | nouvel essai après 2 minutes, puis 4, 8, jusqu'à une heure | pareil, tant que c'est le matin |

Le facteur ne sait pas qui a écrit les notifications, et ceux qui les écrivent ne savent pas qui les portera : l'IA et une future application Android pourront se servir du même chemin.

### Le téléphone

```text
notification ──► chiffrée pour l'appareil ──► signée par Hublot ──► service du navigateur ──► sw.js
```

- **Le navigateur** du téléphone donne à Hublot une adresse chez son service de notifications (Google, Mozilla, Apple ou Microsoft) et deux clés. Le message est chiffré avec elles (RFC 8291) : le service le transporte sans pouvoir le lire.
- **La clé du serveur** signe chaque envoi (RFC 8292), et le téléphone n'accepte qu'elle. Elle se crée au premier besoin et reste chiffrée en base. Si `ENCRYPTION_KEY` change, elle est perdue : les téléphones sont oubliés et se réinscrivent d'un toucher.
- **Le serveur n'écrit qu'à ces quatre services** (`push/service.rs`), en `https` et sans suivre de redirection : une adresse inventée ne lui fait pas frapper ailleurs. Un appareil que son service ne connaît plus est oublié. Se déconnecter sur un téléphone lui rend le silence.
- **`public/sw.js`** affiche la notification et ouvre la bonne page de Hublot. Il ne met rien en cache : une nouvelle version s'affiche aussitôt.
- **Sur ordinateur**, Hublot ne propose rien. **Sur iPhone**, Apple n'accepte les notifications que d'une application posée sur l'écran d'accueil : Hublot l'explique avant de demander l'accord.

### L'e-mail

- **Le compte de courrier** est celui du serveur (`SMTP_*`, [guide de déploiement](DEPLOYMENT.md)). Sans lui, l'e-mail n'est pas proposé. Le chiffrement est obligatoire et le certificat vérifié : si le serveur de courrier n'en offre pas, rien ne part, pas même le mot de passe.
- **Le code** prouve que l'adresse est bien celle de la personne : sans lui, on pourrait inscrire quelqu'un d'autre. Il vaut trente minutes et cinq essais, trois partent par jour au plus, et la base n'en garde qu'une empreinte.
- **Le message** est court, en texte et en HTML, sans image ni pisteur : Hublot ne sait pas s'il a été ouvert. Tout texte venu d'une annonce est échappé.

## 8. Quand un service ne répond pas

freehire est jeune : environ 88 % de disponibilité sur trois mois. Les dernières offres restent lisibles, la page dit ce qui se passe et de quand elles datent. L'API répond `503 JOB_SEARCH_UNAVAILABLE` ; dans les journaux de `hublot-api`, la ligne `job search failed` donne la raison.

**Si une partie seulement a répondu**, Hublot montre ce qu'il a, et les journaux disent `one of the job services failed`. Les offres déjà trouvées restent alors, cent au plus et tant qu'elles sont assez récentes : effacées, elles reviendraient « nouvelles » à la recherche suivante.

Une panne pendant les alertes arrête le passage : rien ne change, rien n'est annoncé, et le suivant commence par une autre recherche. Une demande que freehire refuse toujours ne bloque donc pas les autres.

**Une proposition d'agent acceptée pendant une panne** est enregistrée quand même : `searched_at` reste vide jusqu'à la première réponse. Hublot réessaie quand la personne ouvre la recherche et, si l'alerte est active, à son prochain passage. Depuis le formulaire, au contraire, rien n'est enregistré : la personne est là, sa saisie aussi.

**Changer de service** : écrire un autre `OfferSource` (`job_search/mod.rs`) et le brancher dans `AppState::new`. Ni la base, ni les routes, ni l'écran ne changent.

## 9. En développement

`JOB_SEARCH_DEMO=true` (le défaut, refusé en production) invente des offres : ni les tests ni la CI ne contactent freehire. Autour d'une commune, elles sont dans de vraies communes voisines, et la distance les trie comme en vrai. Pour essayer les vrais services, `JOB_SEARCH_DEMO=false` dans `backend/.env`. Les alertes ne tournent qu'en production ; les tests appellent `alerts::pass` et `postman::pass` à l'heure de leur choix, et l'interface simulée les imite.

**Mettre à jour les listes embarquées**, si l'on veut les dernières communes fusionnées (chaque 1er janvier) ou les derniers métiers :

```bash
cd backend
cargo run --release -p hublot-core --example refresh_towns    # geo.api.gouv.fr
cargo run --release -p hublot-core --example refresh_trades   # France Travail (ROME)
```

Les deux sont sous Licence Ouverte. Une liste ancienne ne casse rien : une commune disparue redevient un texte libre.

Avec `PUSH_DEMO=true` (le défaut, refusé en production), une notification est acceptée sans rien envoyer. L'e-mail demande un vrai compte de courrier dans `backend/.env`. Dans l'interface simulée, le code est toujours `123456`.

## 10. Pièges rencontrés

- **Revel est aussi Tallinn.** freehire range Cassel avec Kassel, et La Haye aux Pays-Bas : autour d'une grande ville, le tiers des annonces venait d'Estonie. `NAMESAKES` écarte les dix pays en cause.
- **Une adresse trop longue est refusée.** Cent kilomètres autour de Paris font trois mille communes : Hublot nomme les plus peuplées, puis ajoute les cinq plus grandes agglomérations.
- **`is_tech` n'est pas l'informatique** : freehire y range la haute tension et les dispositifs médicaux.
- **Le canton de Fribourg s'écrit « FR »** : des annonces suisses passaient pour françaises. Leurs deux sites sont écartés.
- **Trois postes au même intitulé dans la même agence** ne sont pas des doublons : sur un même site, seul un texte identique les confond.
- **« Offre écartée. Annuler » prend la place de l'offre** au lieu de disparaître dans une notification : la liste ne bouge pas, et un clic de trop se rattrape sans se presser.
- **Une offre marquée « Nouvelle » le reste tant que la page est ouverte**, même si la liste est relue entre-temps : sinon la marque s'effaçait au retour d'un autre onglet.
- **« Presque » douze heures, et pas douze** : une recherche faite à 7 h 10 repartirait à 19 h 20, puis à 7 h 30, et glisserait ainsi jusqu'à sauter un soir.
- **Une recherche ouverte entre dans l'adresse** dès l'arrivée : la page ouvre celle qui a du nouveau, et sautait à une autre une fois ses offres vues.
- **Cocher trois sites ne fait qu'une demande** : la liste suit tout de suite, la recherche une seconde après le dernier choix, ou dès que la personne s'en va.
- **Un envoi est noté avant de partir**, puis effacé s'il rate. Dans l'autre sens, une base pleine, qui lit encore mais n'écrit plus, ferait repartir le même e-mail chaque minute.
- **« Partie » se note sur la notification, pas avec une heure** : une recherche commencée à 7 h 59 écrit la sienne après le message de 8 h. Avec « tout ce qui est arrivé depuis 8 h », elle se serait perdue.
- **Safari ne pose sa question que dans la foulée du toucher** : l'accord est demandé avant d'installer le service worker, pas après.
