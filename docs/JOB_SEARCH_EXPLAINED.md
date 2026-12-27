# La recherche d'offres, expliquée

La page **Offres** garde jusqu'à dix recherches, chacune sur plusieurs sites à la fois. Hublot les relance tout seul, prévient des nouvelles offres, et transforme une annonce en candidature d'un clic. Les routes sont dans [`API_CONTRACT.md`](API_CONTRACT.md), sections 4.15 à 4.17 ; le dessin de la page, dans [`frontend/DESIGN.md`](../frontend/DESIGN.md).

## 1. L'idée en une image

```
 poste, lieu, contrat, date, sites ──► freehire ──► tri de Hublot ──► 100 offres par recherche
        ▲                                                                   │        │
        └── deux fois par jour, même Hublot fermé ──► notification ◄────────┘        │
                                          cloche, téléphone, e-mail ◄──┘             │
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

Une valeur mal écrite empêche l'API de démarrer : une faute de frappe n'ouvre ni ne ferme rien en silence. La même règle vaut pour les alertes : un compte à qui la recherche est fermée garde ses recherches, mais le serveur ne les relance plus.

Avec `owner`, si le premier compte est supprimé, le plus ancien des autres prend sa place. Pour ne dépendre que de vous, mettez votre adresse.

**Les autres comptes ne sont pas laissés de côté.** À la fin de l'inscription, Hublot les invite à se renseigner sur freehire. La page Offres leur dit pourquoi elle est fermée, comment installer leur propre Hublot, et ouvre leur recherche sur LinkedIn, Indeed, HelloWork, Welcome to the Jungle et France Travail. Une annonce collée se suit comme les autres.

## 3. Ce qui part, ce qui reste

- **Partent** : le poste, le lieu, le contrat, l'ancienneté et les sites choisis. Ni nom, ni adresse e-mail, ni profil, ni le nom donné à la recherche.
- **Restent sur le serveur** : les recherches (`job_searches`), leurs offres avec leur texte (`job_offers`, `job_search_offers`) et les notifications. Elles sont dans l'export du compte et disparaissent avec lui.
- **Le serveur seul parle à freehire**, en `https`, sans suivre de redirection, avec un délai de 20 s et une réponse de 8 Mo au plus. Les journaux disent combien d'offres sont arrivées, jamais ce qui était cherché.
- **Les alertes** partent seulement si la personne l'a demandé (section 7). Le service de notifications du téléphone les transporte chiffrées, sans pouvoir les lire. L'hébergeur de courrier du serveur, lui, voit les e-mails qu'il porte.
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
| `sites.rs` | le nom de chaque site, et le choix de la personne traduit pour le service. |
| `mod.rs` | un même poste vu sur deux sites n'apparaît qu'une fois, avec la meilleure adresse : celle de l'employeur, puis un site connu. |

Les compétences du profil que l'annonce cite sont retrouvées en mots entiers (`cited_skills`). L'interface les surligne et peut trier par leur nombre.

## 5. Plusieurs recherches, une seule fois chaque offre

Deux recherches trouvent souvent la même annonce. Elle n'est gardée qu'une fois par compte :

| Où | Quoi |
|---|---|
| `job_offers` | l'annonce, et ce que la personne en a fait : vue, écartée |
| `job_search_offers` | quelle recherche l'a trouvée, et ce qui en dépend : lieu affiché, distance, exacte ou proche |

Vue, écartée ou suivie dans une recherche, elle l'est donc dans les autres. Si chacune a trouvé **le même poste sur un site différent**, ce sont deux annonces, et l'une suit l'autre (`same_jobs`). Une offre que plus aucune recherche ne trouve s'en va ; une offre écartée reste deux mois, sans son texte, pour être reconnue.

Changer les critères relance la recherche ; changer son nom ou son alerte, non. Sans nom choisi, elle porte les mots cherchés. Si une réponse arrive après que la personne a changé d'avis, elle est abandonnée (`renew`).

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

## 8. Quand freehire ne répond pas

Le service est jeune : environ 88 % de disponibilité sur trois mois. Les dernières offres restent lisibles, la page dit ce qui se passe et de quand elles datent. L'API répond `503 JOB_SEARCH_UNAVAILABLE` ; dans les journaux de `hublot-api`, la ligne `job search failed` donne la raison.

Une panne pendant les alertes arrête le passage : rien ne change, rien n'est annoncé, et le suivant commence par une autre recherche. Une demande que freehire refuse toujours ne bloque donc pas les autres.

**Changer de service** : écrire un autre `OfferSource` (`job_search/mod.rs`) et le brancher dans `AppState::new`. Ni la base, ni les routes, ni l'écran ne changent.

## 9. En développement

`JOB_SEARCH_DEMO=true` (le défaut, refusé en production) invente des offres : ni les tests ni la CI ne contactent freehire. Pour essayer le vrai service, `JOB_SEARCH_DEMO=false` dans `backend/.env`. Les alertes ne tournent qu'en production ; les tests appellent `alerts::pass` et `postman::pass` à l'heure de leur choix, et l'interface simulée les imite.

Avec `PUSH_DEMO=true` (le défaut, refusé en production), une notification est acceptée sans rien envoyer. L'e-mail demande un vrai compte de courrier dans `backend/.env`. Dans l'interface simulée, le code est toujours `123456`.

## 10. Pièges rencontrés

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
