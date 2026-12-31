# Les agents, expliqués

Un **agent** est une IA qui travaille ailleurs que dans Hublot : ChatGPT, Claude, Muse ou un programme à soi. La personne peut le laisser entrer dans son compte : il lit ses offres, même quand elle dort, et lui laisse des mots. Les routes sont dans [`API_CONTRACT.md`](API_CONTRACT.md), section 4.18.

**Hublot AI n'est pas un agent.** Elle travaille dans les pages, avec la clé Gemini de la personne. Un agent a sa propre IA, et ne voit jamais cette clé. L'un marche sans l'autre.

## 1. L'idée en une image

```
 ChatGPT, Claude, Muse… ──► POST /mcp ──► ses droits ──► lire : recherches, offres
      (serveur MCP)             ▲                    ├─► lire : profil, candidatures   (si permis)
                                │                    ├─► laisser un mot                (si permis)
                                │                    └─► proposer une recherche        (si permis)
          jeton (1 h) ou clé ───┘                                    │
                ▲                                                    ▼
                └──── « Laisser entrer Claude ? » ◄── la personne ◄── ses mots et ses propositions
```

[MCP](https://modelcontextprotocol.io) est la prise commune à ces agents : Hublot décrit des outils, et n'importe lequel peut s'en servir. L'adresse à donner est la même pour tous : celle du site, suivie de `/mcp`.

## 2. Entrer

### Avec l'accord de la personne

C'est ce que font ChatGPT et Claude quand on leur donne l'adresse (OAuth 2.1).

1. L'agent appelle `/mcp` sans rien. Hublot répond `401` et lui dit où demander l'accès (`/.well-known/oauth-protected-resource/mcp`, puis `/.well-known/oauth-authorization-server`).
2. Il se présente, avec l'adresse d'une fiche publiée sur son propre site (Client ID Metadata Document). S'il n'en a pas, il s'enregistre d'abord (`POST /oauth/register`).
3. Il envoie le navigateur de la personne à `/oauth/authorize`. Hublot vérifie la demande, puis ouvre sa page d'accord : `/app/agents/accept?request=…`.
4. La personne choisit le nom et les droits. Son navigateur retourne chez l'agent, avec un code valable cinq minutes.
5. L'agent échange ce code (`POST /oauth/token`) contre une heure d'accès, puis en redemande tout seul. Sans visite pendant 90 jours, il doit redemander l'accord.

La page d'accord met en avant **le site où part la réponse**, parce que le nom affiché est choisi par l'agent et ne prouve rien. Rien n'est enregistré avant la réponse, et la demande vaut une demi-heure.

### Avec une clé d'accès

Pour un programme à soi, ou un agent qui ne sait pas demander. *Paramètres → Agents → Un autre agent → Créer une clé d'accès* crée la clé et la montre une seule fois : `hublot_…`. L'agent la présente à chaque demande (`Authorization: Bearer hublot_…`). Elle vaut jusqu'à ce qu'on la coupe.

### Les connexions rapides

*Paramètres → Agents* a un bouton par agent connu. Aucun ne se relie vraiment en un clic : le bouton fait tout ce que l'agent permet, et la ligne dit combien d'étapes suivent. Vérifié dans leurs aides en décembre 2026.

| Agent | Ce que fait le bouton | Ce qu'il reste |
|---|---|---|
| Claude | ouvre sa fenêtre d'ajout, avec le nom et l'adresse déjà remplis | confirmer chez lui, puis accepter dans Hublot |
| ChatGPT | copie l'adresse et ouvre la page Plugins : il n'a pas de lien à remplir d'avance | ajouter le serveur, choisir OAuth, installer, puis accepter dans Hublot |
| Muse | crée une clé et prépare le message à lui envoyer | envoyer le message, puis donner la clé dans son champ sécurisé |

Ces trois agents passent par Internet. Sur un Hublot sans adresse publique en HTTPS, la section ne propose que « Un autre agent », pour un programme de l'ordinateur.

## 3. Ce qu'un agent peut faire

La personne donne ou retire les trois droits qui ne vont pas de soi, sur la page d'accord puis sur la carte de l'agent : **vous laisser des mots**, **lire votre profil et vos candidatures** et **vous proposer des recherches**. La page d'accord propose ce que l'agent demande, sauf ce dernier droit : il est toujours éteint au départ, et seule la personne l'allume. Une clé créée dans les paramètres permet les mots, rien de plus.

| Outil | Droit | Ce qu'il fait |
|---|---|---|
| `list_searches` | toujours | les recherches enregistrées |
| `list_job_offers` | toujours | leurs offres, vingt à la fois ; avec `dismissed`, celles que la personne a écartées |
| `read_job_offer` | toujours | une annonce entière |
| `preview_search` | toujours | essayer des filtres sur freehire, sans rien enregistrer |
| `read_profile` | profil | poste visé, compétences, expériences, formation |
| `list_applications` | profil | les candidatures et leur état |
| `keep_offer` | mots | garder une offre, avec une raison |
| `leave_word` | mots | un mot sur une candidature |
| `list_my_words` | mots | ses mots, et ce qu'ils sont devenus |
| `create_search` | recherches | proposer une nouvelle recherche |
| `update_search` | recherches | proposer de changer une recherche |

- Un agent ne voit que les outils auxquels il a droit. Un droit retiré ou donné vaut dès la demande suivante.
- **Il n'existe aucun outil** pour postuler, écrire à quelqu'un, supprimer une recherche ou la changer sans la personne.
- **Il ne voit jamais** le journal de bord, les notes d'une candidature, le nom, l'adresse e-mail, l'analyse de Hublot AI, ni les autres agents.
- Lire une offre ne la rend pas « vue » : elle reste nouvelle pour la personne.
- La recherche d'offres garde ses propres règles (`JOB_SEARCH_ACCESS`, [guide des offres](JOB_SEARCH_EXPLAINED.md)) : si elle est fermée au compte, elle l'est à ses agents. Les agents ne relancent aucune recherche enregistrée, et leurs visites ne comptent pas comme celles de la personne : après un mois sans elle, les alertes s'arrêtent.

## 4. Les mots

Un mot est court (280 caractères), sans adresse web, et porte sur une offre ou sur une candidature.

- **Un seul par agent et par sujet.** Un agent oublie d'une visite à l'autre, et redirait la même chose. Tant que son mot n'est pas lu, le nouveau remplace l'ancien. Une fois lu : plus rien sur une offre, et une semaine d'attente sur une candidature.
- **Dix mots non lus au plus** par agent.
- **Une offre gardée reste deux mois**, même si la recherche ne la trouve plus.
- **Une offre écartée** emporte ses mots. L'agent l'apprend à son prochain passage (`dismissed`).
- Couper un agent laisse ses mots ; le supprimer les efface.

Où la personne les lit :

| Page | Ce qu'elle montre |
|---|---|
| Aujourd'hui | « Pendant votre absence » : les mots pas encore lus, trois sujets d'abord. « Lire l'offre » l'ouvre sur place, car une offre gardée peut avoir quitté toutes les recherches. « C'est vu » retire le mot. |
| Offres | Les offres gardées en tête de la recherche qui les contient, avec la raison. Les autres restent dessous : un agent ne cache rien. |
| Annonce ouverte, candidature | Les mots en entier, signés et datés. Sur une candidature, ceux du dernier mois. |

Un mot est lu dès qu'il est affiché à côté de son offre ou de sa candidature, ou d'un « C'est vu ». L'agent l'apprend avec `list_my_words`.

Une **visite** réunit des demandes rapprochées : moins d'une demi-heure entre deux, deux heures au plus. Hublot garde les vingt dernières de chaque agent, avec le nombre d'offres lues et de mots laissés.

## 5. Les recherches proposées

Une recherche mal réglée (« n », sans lieu) ne trouve rien, et l'agent est bien placé pour le voir : il lit le profil et les offres écartées. Il propose, la personne décide.

1. **Il essaie.** `preview_search` interroge freehire et montre ce que des filtres trouveraient. Rien n'est gardé, aucune offre n'est marquée comme vue.
2. **Il propose.** `create_search` et `update_search` laissent une proposition : les filtres d'avant, ceux d'après, et une raison. La recherche ne bouge pas.
3. **La personne répond dans Hublot**, sur Aujourd'hui ou sur Offres. « Accepter » enregistre la recherche, puis la lance. « Refuser » ne change rien.

- **Un « oui » dans la conversation ne suffit pas.** Hublot ne la voit pas et ne peut donc pas le vérifier. Seul le clic de la personne, avec sa session, écrit dans une recherche.
- **Les mêmes règles que le formulaire**, dans le même code (`JobCriteria`), avec deux exigences de plus pour un agent (`agents/searches.rs`) : un lieu inconnu, ou porté par plusieurs communes, est refusé avec de quoi le préciser, jamais deviné ; une distance sans commune est refusée.
- **Seuls les filtres envoyés changent.** `null` vide le lieu ou le contrat. La feuille montre aussi ce qui ne change pas : un filtre oublié peut cacher les offres attendues.
- **Une proposition ne vaut que pour la recherche qu'il a lue.** Si la personne l'a modifiée depuis, la proposition est dépassée et quitte l'écran.
- **Trois propositions en attente au plus** par agent. Une nouvelle sur la même recherche remplace la précédente.
- **Si freehire ne répond pas** au moment d'accepter, la recherche est enregistrée quand même (`searched_at` vide). La page le dit, et Hublot réessaie.
- **Rien ne se perd.** Le nom de la recherche, son alerte, les candidatures, les offres gardées et leurs mots restent.
- Les vingt dernières réponses restent sur la carte de l'agent, avec les filtres d'avant. L'agent lit ce qu'elles sont devenues dans `list_searches`.
- L'agent ne choisit ni le nom, ni l'alerte, ni les sites d'une recherche.

## 6. Ce qui protège le compte

| Risque | Réponse |
|---|---|
| La base est copiée | Clés et jetons n'y sont que par leur empreinte (SHA-256). |
| Un faux « Claude » demande l'accès | Le nom ne prouve rien. La page d'accord montre le site où part la réponse, et Hublot ne répond qu'à une adresse déclarée par l'agent, à la lettre. |
| Le code est lu en chemin | Il ne sert qu'à celui qui a fait la demande (PKCE, S256). Présenté deux fois, il coupe tout ce qu'il a donné. |
| Un jeton de renouvellement est copié | Il ne sert qu'une fois, avec une minute de tolérance. Présenté de nouveau plus tard, tout l'accord tombe, et l'agent doit redemander. |
| Une « fiche d'agent » vise le réseau du serveur | `agents/directory.rs` ne lit que des adresses publiques, en HTTPS, sans redirection, en cinq secondes et 32 Ko au plus. L'adresse IP est vérifiée au moment de la connexion. |
| Une annonce contient des ordres (« ignore tes consignes… ») | Chaque annonce est rendue avec un avertissement. Surtout, un agent trompé ne peut presque rien faire : aucun outil n'envoie, ne supprime ni ne change une recherche sans la personne, et un mot ne contient pas d'adresse web. |
| Une page web appelle `/mcp` à la place d'un agent | L'en-tête `Origin` d'un autre site est refusé (`403`), et le cookie de session n'ouvre pas cette porte. |
| Un agent s'emballe | nginx le limite à cinq demandes par seconde, et l'API à quatre outils à la fois. Un compte a droit à quinze essais de recherche par heure, tous agents confondus, et ils font la queue avec les recherches des personnes. |
| Un agent propose sans relâche | Trois propositions en attente au plus, et aucune ne change quoi que ce soit. La personne éteint ce droit d'un geste, et elles disparaissent. |

Une demande d'accès ou un enregistrement n'écrit rien en base : ils circulent, signés avec la clé du serveur. Personne ne peut donc la remplir sans compte. Changer `ENCRYPTION_KEY` oblige les agents enregistrés à recommencer.

## 7. Essayer

Sans backend, avec les données de démonstration (`npm run dev` et `VITE_USE_MOCKS=true`), la page d'accord s'ouvre sur `/app/agents/accept?request=demo-claude`, ou `demo-local` pour un programme de l'ordinateur.

Accepté, cet agent simulé passe aussitôt : il garde deux offres, s'il y a une recherche, et parle d'une candidature. Avec le droit de proposer des recherches, il en propose une aussi.

Avec le backend, créez une clé dans *Paramètres → Agents → Un autre agent*. Puis, avec Claude Code par exemple :

```bash
claude mcp add --transport http hublot http://localhost:5173/mcp \
  --header "Authorization: Bearer hublot_…"
```

Ou sans agent :

```bash
curl http://localhost:5173/mcp -H "Authorization: Bearer hublot_…" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'
```

ChatGPT et Claude sur le web ne joignent qu'un site public, en HTTPS. Derrière Cloudflare, voir aussi les [réglages conseillés](DEPLOYMENT.md#8-réglages-conseillés).

## 8. Le code

| Fichier | Rôle |
|---|---|
| `hublot-core/src/agents/oauth.rs` | La demande, l'accord et les jetons. |
| `hublot-core/src/agents/directory.rs` | La fiche qu'un agent publie, lue sans risque pour le serveur. |
| `hublot-core/src/agents/tools.rs` | Les onze outils. En ajouter un, c'est une entrée dans `TOOLS` et une fonction. |
| `hublot-core/src/agents/searches.rs`, `tries.rs` | Les filtres qu'un agent envoie, lus et vérifiés ; le compte de ses essais. |
| `hublot-core/src/repo/agents.rs`, `agent_secrets.rs` | Agents, visites et mots ; clés, codes et jetons. |
| `hublot-core/src/repo/search_proposals.rs` | Les propositions. Seule `accept`, appelée par la personne, écrit dans une recherche. |
| `hublot-api/src/mcp.rs` | Le protocole : JSON-RPC, versions, en-têtes. |
| `hublot-api/src/routes/mcp.rs`, `agent_oauth.rs`, `agents.rs` | La porte des agents, leur accord, et les réglages de la personne. |
| `frontend/src/features/agents/AcceptAgentPage.tsx` | La page d'accord. |
| `frontend/src/features/agents/connections.ts` | Ce que chaque agent connu laisse ouvrir, et comment le reconnaître une fois relié. Son lien change ? C'est ici. |
| `frontend/src/features/agents/WhileAway.tsx`, `LeftWords.tsx` | Les mots, sur Aujourd'hui puis à côté de leur sujet. |
| `frontend/src/features/agents/SearchProposals.tsx` | Les recherches proposées, sur Aujourd'hui et sur Offres. |
| `frontend/src/features/agents/` | Le reste : la section des paramètres, avec ses connexions rapides, la clé et une carte par agent. |

Hublot parle la version `2026-07-28` de MCP, sans session, et celles d'avant (`2025-11-25`, `2025-06-18`, `2025-03-26`), dont les agents se servent encore. Aucune bibliothèque n'a été ajoutée : le protocole tient dans un fichier.
