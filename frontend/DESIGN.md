# Hublot : direction artistique « Ligne d'horizon »

Ce document fixe l'identité visuelle du frontend. Toute nouvelle page s'y conforme ; tout écart se discute ici d'abord.

## 1. Intention

Un hublot est une fenêtre ronde : on y voit le ciel, la mer et la ligne qui les sépare. Hublot montre à chacun **ce qui vient** (au-dessus de l'horizon) et **ce qu'il a déjà construit** (en dessous). L'interface est claire, calme et précise, presque silencieuse. Un seul élément porte toute l'audace visuelle : **le cercle traversé par une ligne d'horizon**. Il habite le logo (une bulle de dialogue ouverte sur l'horizon), il incarne Hublot et le recruteur pendant l'entretien (l'orbe, « L'Aube » : un soleil à l'horizon qui monte avec la voix) et il sert de jauge sur l'écran des résultats.

Le public : des étudiants, des personnes en recherche, en poste ou en reconversion, souvent sous tension avant un entretien. L'interface doit rassurer par sa clarté, jamais impressionner par sa décoration.

### Ce que nous refusons

- Les clichés marins : ancres, barres, cordages, vagues en SVG entre les sections, rayures de marinière, polices « pochoir ».
- Le kit SaaS : des cartes identiques à coins arrondis avec la même ombre grise, des dégradés décoratifs.
- La chrome de gabarit : surtitres en capitales espacées, méta-données reliées par des points médians (« A · B · C »), flèches « → » ajoutées aux boutons, police à chasse fixe pour les petites étiquettes.
- Un mot mis en italique ou en couleur dans un titre pour « faire design ».

## 2. Couleurs

| Jeton | Hex | Rôle | Contraste |
|---|---|---|---|
| `--ink` (Encre) | `#10293A` | Texte principal, contour du logo | 15:1 sur Papier |
| `--ink-muted` | `#4A6272` | Texte secondaire, légendes | 6,4:1 sur Papier, 5,4:1 sur Ciel |
| `--sea` (Large) | `#1B5E7B` | Actions, liens, focus, mer du logo | 7,2:1 sur Papier ; texte blanc 7,2:1 |
| `--sea-deep` | `#134A62` | Survol et état pressé des actions | texte blanc 9,6:1 |
| `--sky` (Ciel) | `#E4EEF1` | Zones teintées (« au-dessus de l'horizon »), panneaux | fond |
| `--paper` (Papier) | `#FFFFFF` | Surfaces de contenu | fond |
| `--foam` (Écume) | `#F4F7F7` | Fond de l'application derrière les surfaces | fond |
| `--cire` (Ciré) | `#FFC933` | **La lumière** : soleil du logo, soleil et lumière de l'orbe, lumière de la bulle de Hublot, icône de la page ouverte, mise en avant | jamais en texte sur clair (1,5:1) ; texte Encre dessus 9,8:1 |
| `--cire-ink` | `#8A5A00` | Texte d'avertissement (clé Gemini manquante, relance en retard) | 5,9:1 |
| `--port` (Bâbord) | `#B13A2B` | Erreurs, statut « Sans suite » | 6:1 |
| `--starboard` (Tribord) | `#1E7A55` | Succès, offre, acceptée | 5,3:1 |
| `--line` | `#C9DAE0` | Filets de séparation **décoratifs** uniquement | n/a |
| `--control` | `#6B8794` | Bordure des champs et contrôles | 3,8:1 (≥ 3:1 exigé) |

Le jaune Ciré évoque le ciré du marin et la lumière qui entre par le hublot. C'est la seule couleur chaude de l'interface claire, et elle reste rare : un soleil, un repère, une mise en avant par écran au maximum.

Rouge Bâbord et vert Tribord reprennent les marques latérales du balisage maritime : la convention reste discrète, mais elle a un sens.

### La salle d'entretien (mode nuit)

| Jeton | Hex | Rôle |
|---|---|---|
| `--night` | `#0F2535` | Fond de la salle |
| `--night-raised` | `#163246` | Panneaux et commandes |
| `--night-text` | `#E8F0F2` | Texte (13,6:1) |
| `--night-muted` | `#9DB4C0` | Texte secondaire (7,3:1) |
| `--night-sea` | `#A9DCEF` | Traits de l'orbe : cadre, eau, coche (10,6:1) |
| `--night-port` | `#FF8A7A` | Soleil de l'orbe en cas d'erreur (6,9:1) |
| `--cire` | `#FFC933` | Focus, enregistrement en cours, minuteur (10,2:1) |

La salle d'entretien garde ces couleurs dans les deux thèmes de l'interface.

### Le thème sombre, « Pleine mer »

Le large par temps couvert, pas la nuit noire. Les fonds sont le bleu du logo, assez clairs pour que Spectral, une police fine, garde ses pleins et ses déliés. Ils montent par pas francs, de l'Écume au Papier, comme en thème clair : on voit où commence une surface sans la cercler. Le Ciré reste la seule lumière chaude ; Bâbord et Tribord s'allument comme des feux de navigation. La salle d'entretien, elle, garde sa nuit : en y entrant, la lumière baisse, on change de lieu.

- **Activation** : par défaut, Hublot suit le réglage de l'appareil (`prefers-color-scheme`). *Paramètres → Apparence* propose Automatique, Clair ou Sombre (contrôle segmenté) ; le choix s'applique tout de suite et reste sur ce navigateur (`localStorage`, clé `hublot.theme`), comme le repli de l'assistant.
- **Mécanique** : le thème résolu est posé sur `<html>` (`data-theme="dark"`), et `tokens.css` redéfinit les mêmes jetons sous `:root[data-theme='dark']`. Hors de `tokens.css`, seuls quelques endroits nomment le thème : `global.css` (contrôles natifs), l'orbe de jour, le fond de la page d'accueil et l'écran de démarrage d'`index.html`. `public/theme-init.js` pose l'attribut avant le premier affichage, `src/design/theme.ts` prend le relais.

| Jeton | Clair | Sombre | Contraste en sombre |
|---|---|---|---|
| `--foam` (Écume) | `#F4F7F7` | `#162F3E` | fond de l'application |
| `--paper` (Papier) | `#FFFFFF` | `#234557` | surfaces, rail |
| `--sky` (Ciel) | `#E4EEF1` | `#1D3B4B` | zones teintées, entre l'Écume et le Papier |
| `--sky-deep` | `#D3E3E8` | `#2E5568` | piste de jauge, pastilles, survols appuyés |
| `--ink` (Encre) | `#10293A` | `#EEF5F6` | 9,2:1 sur Papier, 12,6:1 sur Écume |
| `--ink-muted` | `#4A6272` | `#B3C9D2` | 5,9:1 sur Papier, 6,9:1 sur Ciel |
| `--sea` (Large) | `#1B5E7B` | `#85D3ED` | 6,1:1 sur Papier ; texte `--on-sea` dessus 9,8:1 |
| `--sea-deep` | `#134A62` | `#B1E6F8` | en sombre, le survol éclaire au lieu d'assombrir |
| `--cire` (Ciré) | `#FFC933` | `#FFC933` | inchangé ; `--on-cire` dessus 9,8:1 |
| `--cire-soft` | `#FFF2C7` | `#4B4334` | bandeau « Mode démo IA » ; Encre dessus 8,8:1 |
| `--cire-ink` | `#8A5A00` | `#F8D376` | 7,1:1 sur Papier |
| `--port` (Bâbord) | `#B13A2B` | `#FC9D91` | feu rouge : 5:1 sur Papier |
| `--port-soft` | `#FBE9E6` | `#5E3333` | Bâbord dessus 5,2:1 |
| `--starboard` (Tribord) | `#1E7A55` | `#73E1AE` | feu vert : 6,4:1 sur Papier |
| `--starboard-soft` | `#E2F2EA` | `#244D3F` | Tribord dessus 5,9:1 |
| `--line` | `#C9DAE0` | `#3B5B6B` | filets décoratifs |
| `--control` | `#6B8794` | `#7C9EAF` | 3,6:1 sur Papier (≥ 3:1 exigé) |
| `--placeholder` | `#6F8794` | `#9AB1BC` | exemples des champs : 4,6:1 sur Papier |

Le sombre impose des **jetons de rôle** : ce qui se pose sur une couleur pleine ne peut plus être « l'Encre » ou « le Papier », qui changent de camp.

| Jeton | Clair | Sombre | Rôle |
|---|---|---|---|
| `--on-sea` | `#FFFFFF` | `#092230` | texte des boutons pleins, coches sur le Large |
| `--on-cire` | `#10293A` | `#10293A` | texte sur le Ciré (pastilles, bouton de la salle, sélection) |
| `--port-deep` / `--on-port` | `#8F2C20` / `#FFFFFF` | `#FFBFB6` / `#331415` | survol et texte du bouton de suppression (8,3:1) |
| `--solid` / `--on-solid` | `#10293A` / `#FFFFFF` | `#325C73` / `#F1F6F7` | surfaces pleines : toast, avatar, badge « Privée », interrupteur activé (6,6:1) |
| `--status-wishlist`, `--status-rejected` | `#9FBFCA`, `#D98B80` | `#97AFB9`, `#E59B91` | statuts « À postuler » et « Sans suite » |
| `--scrim` | Encre à 40 % | `rgb(6 16 24 / 0.55)` | voile derrière les panneaux et dialogues |
| `--shadow-float`, `--shadow-lifted` | ombre teintée d'Encre | ombre plus dense | ce qui flotte ; la bulle repliée soulevée |

`src/design/tokens.test.ts` mesure ces contrastes dans les deux thèmes : une couleur changée trop vite fait échouer les tests.

Règles propres au sombre :

- **La marque ne change pas de couleur.** Le logo et l'orbe lisent les couleurs fixes `--brand-sky`, `--brand-sun`, `--brand-sea`, `--brand-sea-deep` et `--brand-glint`. Seul le cadre du logo suit l'Encre, donc devient clair, comme `assets/logo-on-dark.svg`. L'orbe et la bulle de Hublot gardent partout leur lumière Ciré ; leurs traits fins, qui disparaîtraient sur un fond sombre, passent à un bleu clair.
- **La page d'accueil prend le Ciel** au lieu du Papier, trop clair pour une page entière sans surface.
- **Le Ciré n'est pas éclairci** : il est déjà la lumière. Il reste rare, un par écran au maximum.

### Les heures du jour

Chaque recruteur fictif est une **heure du jour**. Elle dépend du `kind` de l'entretien, donne sa couleur et sa hauteur au soleil de l'orbe, et ne représente jamais une personne réelle.

| `kind` | Heure | Soleil |
|---|---|---|
| `hr` | Matin | `#FFC933`, bas |
| `technical` | Midi | `#FFE68A`, haut |
| `mixed` | Après-midi | `#FFD45C`, mi-hauteur |
| `annual_review` | Fin de journée | `#FFB547`, bas |
| `salary_negotiation` | Crépuscule | `#FF9F5A`, au ras de l'eau |

Les états vides reprennent ces hauteurs, dans la bulle, avec le Ciré de la marque.

## 3. Typographie

Deux familles aux rôles nets, auto-hébergées avec Fontsource (aucun CDN : l'app reste utilisable hors ligne et respecte le RGPD) :

- **Spectral** (Production Type, Paris) est **la voix**. On l'emploie pour ce que Hublot ou le recruteur *dit* à la personne : salutations, titres de page, sous-titres des questions, verdicts, scores, titres des réalisations STAR, invitations des états vides. Graisses 300, 500 et 600, plus l'italique 400 pour les sous-titres.
- **Atkinson Hyperlegible Next** (Braille Institute) est **l'instrument** : interface, données, formulaires, navigation, texte courant. Elle a été dessinée pour la lisibilité maximale, ce qui convient à des utilisateurs stressés. Graisses 400, 500 et 700. Chiffres tabulaires (`tabular-nums`) pour les compteurs, minuteurs et scores en liste.

Règle simple : si la phrase pourrait être prononcée à voix haute par Hublot, elle est en Spectral ; si c'est une donnée ou une commande, elle est en Atkinson.

### Échelle (inspirée de *The Elements of Typographic Style*)

| Jeton | Taille | Interligne | Usage |
|---|---|---|---|
| `--step--1` | 0,875 rem (14 px) | 1,45 | Légendes, aides de champ, méta-données |
| `--step-0` | 1 rem (16 px) | 1,55 | Texte courant, contrôles |
| `--step-1` | 1,125 rem (18 px) | 1,5 | Chapeaux, texte Spectral courant |
| `--step-2` | 1,3125 rem (21 px) | 1,35 | Titres de section (Atkinson 700) |
| `--step-3` | 1,5 rem (24 px) | 1,3 | Sous-titres de l'entretien (Spectral italique) |
| `--step-4` | clamp(1,875 rem, 3vw, 2,25 rem) (30 à 36 px) | 1,15 | Titres de page (Spectral 500) |
| `--step-5` | clamp(2,5 rem, 5vw, 3 rem) (40 à 48 px) | 1,08 | Salutation du tableau de bord |
| `--step-6` | clamp(3 rem, 8vw, 4,5 rem) (48 à 72 px) | 1 | Score central, dernier titre de l'accueil |
| `--step-7` | clamp(3 rem, 0,3 rem + 6,6vw, 6 rem) (48 à 96 px) | 0,98 | Titre de l'accueil, et lui seul (Spectral 300) |

- Longueur de ligne : 65 caractères en moyenne (`max-width: 66ch`), 72 au maximum pour Spectral.
- Pas de capitales pour les étiquettes. Casse de phrase partout.
- Les titres Spectral sont serrés (`letter-spacing: -0.01em` à partir de `--step-4`) ; le texte Atkinson n'est jamais espacé artificiellement.

## 4. Espace, formes, profondeur

- **Espacement** sur une base 4 px : `--space-1` (4), `--space-2` (8), `--space-3` (12), `--space-4` (16), `--space-5` (24), `--space-6` (32), `--space-7` (48), `--space-8` (64), `--space-9` (96).
- **Les formes ont une hiérarchie, pas un rayon unique :**
  - le **cercle** est réservé aux instruments (orbe, avatar, jauge, pastille d'état) ;
  - le **stade** (`--radius-pill: 999px`) est réservé aux actions (boutons, filtres, onglets segmentés), comme un hublot d'avion ;
  - les **surfaces** (champs, panneaux, cartes de candidature) ont un petit rayon de `--radius-surface: 10px`.
- **Profondeur** : aucune ombre au repos. Une seule ombre, teintée d'Encre, réservée à ce qui flotte : panneau latéral, boîte de dialogue, toast, carte en cours de déplacement (`--shadow-float: 0 18px 40px -18px rgb(16 41 58 / 0.45)`).
- **Séparation** : on préfère une teinte (Ciel sur Écume) ou de l'espace à une bordure. Un filet `--line` sépare des régions de lecture, jamais des champs.

## 5. Mise en page

Alignement à gauche partout (texte en drapeau). Seule la salle d'entretien et la jauge des résultats sont centrées, parce qu'elles demandent toute l'attention.

### Coque de l'application (≥ 1024 px)

```
┌──────────────────┬───────────────────────────────────────────────┐
│ ◐ Hublot         │  Bonjour Alex.                                │
│                  │  Votre cap : développeur backend, à Lyon.     │
│ ☼ Aujourd'hui    │                                               │
│                  │  Priorités du jour (?)                        │
│ Votre recherche  │   Préparez votre entretien…    ( M'entraîner )│
│ ▤ Offres       5 │  Ensuite                                      │
│ ➤ Candidatures 1 │ ────────────────── horizon ─── ── ─  ─        │
│ ♪ Entretiens     │                                               │
│                  │  Où vous en êtes                              │
│ Votre parcours   │   Candidatures par statut   Dernier score     │
│ ▟ Compétences    │                                               │
│ ▯ Journal de bord│                                               │
│ ✪ Mémoire de…    │                                               │
│                  │                                          ╭──╮ │
│ (AM) Alex   ⚙ ⇥  │                                          ╰──  │
└──────────────────┴───────────────────────────────────────────────┘
```

- La navigation a **deux chapitres** (`<Navigation>`) : « Votre recherche » (Offres, Candidatures, Entretiens), ce qui bouge en ce moment ; « Votre parcours » (Compétences, Journal de bord, Mémoire de carrière), ce qui suit la personne d'un poste à l'autre. Leurs titres sont en Spectral italique : c'est Hublot qui range.
- **Chaque page a son pictogramme** (`<NavIcon>`), dessiné à la main : trait de 1,6, extrémités rondes, et **une pièce qui prend la lumière** (le soleil, la ligne surlignée de l'annonce, le signet du carnet…). Elle est Ciel au repos, s'éclaire au survol, et passe au Ciré sur la page ouverte, posée sur un fond Ciel. Pas de barre colorée au bord.
- **Un nombre n'apparaît que s'il appelle un geste** : de nouvelles offres à lire, des relances à faire. Un lecteur d'écran entend « Offres, 5 nouvelles offres ».
- **En bas** : la personne, ses réglages, la sortie, sur une ligne.
- **La cloche** est dans le rail face au logo et dans la barre du téléphone, avec le compte.
- **Sous 1024 px**, une **barre d'onglets** en bas, sous le pouce : Aujourd'hui, Offres, Candidatures, Entretiens et « Plus », qui ouvre le reste. En haut, une barre avec le logo, Hublot replié, la cloche et le compte. À 360 px, tout tient sur une colonne.
- Contenu : largeur maximale de 1120 px, marges de `--space-7`, ramenées à `--space-4` sur mobile.

### Hublot AI, l'assistant

**L'IA du site s'appelle Hublot AI**, et tout ce qu'elle fait porte son nom : « Hublot AI lit cette annonce… », « L'avis de Hublot AI ». Ce que l'application fait sans elle reste « Hublot » : chercher des offres, envoyer une alerte, rappeler une relance. On garde « l'IA » dans deux cas : « Gemini, l'IA de Google », et la promesse qu'une note privée n'est jamais envoyée à l'IA, quelle qu'elle soit.

Hublot AI répond aux questions de la personne, à côté de la page qu'elle regarde (`features/assistant`). Il est présent partout dans la coque, jamais dans la salle d'entretien.

- **Grand écran (≥ 1600 px)** : une colonne de 384 px (`--assistant-column`) dans l'espace laissé libre à droite du contenu, avec un filet à gauche comme le rail. « Replier Hublot AI » la range en bulle ; le choix est retenu dans le navigateur.
- **Ordinateur** : une bulle de 64 px flotte en bas à droite ; elle ouvre une fenêtre de 384 × 600 px, la seule surface flottante avec `--shadow-float`. Échap la referme et rend le focus à la bulle. **La bulle ne recouvre jamais la page** : le contenu lui laisse une colonne à droite.
- **Téléphone et tablette (< 1024 px)** : la bulle quitte la page et tient dans la barre du haut, à côté du compte (44 px).
- **Téléphone (< 768 px)** : la fenêtre prend tout l'écran.
- **En-tête** : le signe de Hublot (40 px) suit l'échange : `thinking` jusqu'au premier mot, `speaking` pendant que la réponse s'écrit (le niveau suit le débit du texte), `done` à la fin, `error` en cas d'échec. Commandes en instruments ronds : mes conversations, nouvelle conversation, replier.
- **Bande de contexte** sur Écume : « Hublot AI voit cette page : Candidatures. Vos notes privées restent hors de sa vue. » La personne sait toujours ce que Hublot lit.
- **Conversation** : Hublot parle en Spectral, sans bulle ; la personne écrit en Atkinson sur un bloc Ciel aligné à droite. Pas de curseur clignotant : le signe de Hublot porte le mouvement. L'état est annoncé en texte (`role="status"`), réponse complète comprise.
- **Mouvement** : voir « Le mouvement de Hublot » (section 7) : la fenêtre et la colonne s'ouvrent à la hauteur de la bulle, un signe de 56 px suit l'échange dans la conversation, l'accueil s'anime une fois par ouverture.
- **Sans clé Gemini** : la zone d'écriture laisse place à « Ajouter ma clé Gemini ».
- **Historique** : les conversations sont gardées sur le compte, listées de la plus récente à la plus ancienne, supprimables une à une ; elles partent avec l'export et disparaissent avec le compte.

### L'horizon comme structure

Sur le tableau de bord, un seul filet horizontal (l'horizon) sépare **ce qui vient** (priorités du jour, entretiens et relances, invitation à noter sa semaine) de **ce qui est acquis** (candidatures par statut, scores, mémoire de carrière). Ce filet est fin comme un cheveu (`--horizon`) : il part de la gauche et se perd vers la droite, comme un horizon. Il n'est **jamais de la couleur de l'Encre**, qui en ferait une barre blanche de nuit et une barre noire de jour. Là où une ligne doit rester pleine (en-tête de tableau, feuille posée dessus), elle prend `--horizon-line`.

### Salle d'entretien

```
┌───────────────────────────────────────────────────────────────┐
│ Arrêter l'entretien               Question 3 sur 6     01:12 │
│                                                               │
│                         ╭───────╮                             │
│                        ╱         ╲    ← l'orbe du recruteur : │
│                       │     ●     │     le soleil monte avec  │
│                       ╘═══════════╛     la voix, l'horizon    │
│                         ─────────       suit le micro         │
│                        Micro ouvert   ← étape, en italique    │
│                   Claire, chargée de recrutement              │
│                        Claire vous écoute                     │
│                                                               │
│      « Pouvez-vous me parler d'un projet dont vous êtes fier ? »│
│                                                               │
│              [ J'ai terminé ]   barre d'espace                │
│              ▁▂▃▅▃▂▁   2 min 48 restantes                     │
│                       Répondre par écrit                      │
└───────────────────────────────────────────────────────────────┘
```

## 6. Composants signature

### La bulle, en grand (`<LogoScene>`)

Là où Hublot accueille, attend ou raconte une progression (connexion, premiers pas, états vides, compétence en cours, pages d'erreur), c'est son logo qui s'ouvre en grand : même dessin que `LogoMark`, avec un soleil entier qui se lève derrière la mer. Un seul logo, partout.

- **La hauteur du soleil dit où on en est** (`sun`, de 0 à 1) : au ras de l'eau quand rien n'est fait, levé quand tout l'est.
- **`sunrise`** : il se lève une fois, à l'inscription et à la connexion. **`busy`** : il respire au-dessus de l'eau pendant que Hublot travaille.
- Décorative (`aria-hidden`), sans `id` ni masque. Avec `prefers-reduced-motion`, le soleil change de hauteur sans glisser.

La page d'accueil ne l'emploie pas : le logo y paraît une seule fois, dans l'en-tête, et les étapes ont leurs dessins (voir « La ligne »). L'image des recruteurs, c'est l'orbe (voir « L'orbe dans la salle d'entretien »).

### La ligne (`<JourneyLine>`)

« Votre parcours n'est pas une ligne droite. » La page d'accueil est **un seul trait**, celui de l'horizon et de L'Aube : il part du titre, fait trois détours, dessine sept étapes et finit autour du bouton. Rien d'autre ne décore la page : ni carte, ni bande de couleur, ni icône.

- **Sept étapes, sept dessins** : une annonce et sa loupe, un avion en papier, une voix, deux chaises, des marches, un carnet, un sommet. Aucun ne sert deux fois. Une nouvelle étape veut un nouveau dessin : une ligne continue, qui entre à gauche et sort à droite à hauteur du sol (`landing/line/drawings.ts`).
- **Un soleil par dessin**, le même disque Ciré à une place différente : dans la loupe, derrière l'avion, au bout des marches. C'est la seule exception à « un Ciré par écran ».
- **Le texte se pose sur la ligne**, à côté du dessin, à droite puis à gauche. Au téléphone, il passe sous le dessin et la ligne descend dans la marge.
- **Elle suit le regard** : un tracé pâle montre tout le trajet d'emblée ; l'encre le rejoint au défilement, une lueur Ciré à la pointe, et chaque soleil se lève à son passage. Remonter la page efface la ligne.
- **Décorative** (`aria-hidden`) : les textes disent tout. Mouvement réduit : la ligne est entière et les soleils sont levés.
- **La page ne promet que ce que tout compte peut faire** : la recherche d'offres, réservée par défaut à la personne qui installe Hublot, n'y figure pas, et la clé Gemini y est dite.

### La jauge des résultats

Le cadre du hublot se remplit en arc (de 0 à 100), le score s'affiche au centre en Spectral 300, en très grand. C'est **le** moment orchestré de l'écran des résultats (1,2 s, une seule fois). Le nombre compte au rythme de l'arc (même durée, même courbe) ; à partir de 70, quelques traits Ciré jaillissent du bout de l'arc quand il s'arrête. Tout tient dans la même séquence.

### Le guide de la clé Gemini (`<GeminiKeyGuide>`)

Hublot n'héberge pas d'IA : chacun crée sa clé Gemini. Le guide est un vrai parcours, donc des étapes numérotées (ouvrir Google AI Studio, créer la clé, la coller), reliées par un filet vertical comme une route sur une carte marine. L'étape en cours porte la lumière Ciré cerclée d'Encre ; une étape faite passe au Large avec une coche. Le parcours avance avec ce que fait la personne (ouvrir le lien, coller une clé), sans bouton « Suivant ». La même route (`<Steps>`) sert à relier un agent. Une fois la clé enregistrée, le guide laisse place à un panneau Ciel sobre : la fin de la clé, « Remplacer ma clé », « Supprimer ma clé ». Partout ailleurs, une action IA sans clé mène à « Ajouter ma clé Gemini ».

### L'import du CV (`<CvImport>`)

Une surface Ciel, une feuille, une phrase, un bouton. La disposition ne bouge pas d'un état à l'autre. La feuille est un CV traversé par la ligne d'horizon, la mer en dessous, comme le hublot. Pendant la lecture, **la mer monte et descend** ; une fois le CV lu, elle s'est retirée. C'est le seul mouvement, et il répond à un geste.

- **Ni pointillés ni nuage** : la phrase dit qu'on peut déposer un fichier, et la surface se cerne de Large quand il la survole.
- **Un seul bouton**, qui change de rôle et garde le focus : « Choisir mon CV », « Annuler », « Choisir un autre CV », ou « Ajouter ma clé Gemini » quand elle manque.
- **Le résultat** est la seule phrase en Encre grasse : « 3 expériences, 2 formations et 8 compétences ajoutées. »
- Mouvement réduit : l'horizon reste immobile, la phrase annonce l'état (`role="status"`).

### Les messages d'état

Une erreur, une alerte ou une confirmation se reconnaît à **son icône et à son fond teinté** (`--port-soft`, `--cire-soft`, `--starboard-soft`), jamais à une bande de couleur au bord : une bande épaisse pèse plus que le message. Le bouton qui répare est dans le bloc.

### L'infobulle « ? » (`<InfoTip>`)

L'écran dit l'essentiel en une phrase ; l'explication attend derrière un « ? ». Le bouton est un instrument, donc un cercle, cerclé de `--control`. Il ouvre une bulle pleine (`--solid`), celle du logo : c'est Hublot qui explique. Sa pointe arrondie désigne le bouton.

- **À la souris**, elle s'ouvre au survol ; un clic la fixe. **Au clavier et au toucher**, le bouton l'ouvre et la referme. Échap la referme sans fermer le panneau latéral qui la contient.
- **Placée** sous le bouton, au-dessus s'il n'y a pas la place, toujours entière à l'écran, jamais coupée par un panneau ou un tableau.
- **Annoncée** à l'ouverture. Son nom dit ce qu'elle explique : « Aide : Le suivi des compétences ».
- **Emplacements prévus** : `info` de `PageHeader`, de `Field`, de `Switch` et de `Drawer`, ou juste après un titre de section.

### Les priorités du jour (`<Priorities>`)

Sur le Ciel, en tête du tableau de bord, Hublot dit quoi faire maintenant : trois phrases en Spectral au plus, sans numéro, icône ni carte.

- **Une phrase, une raison, un bouton.** La raison tient en une ligne d'Atkinson (« 2ᵉ tour, technique, dans 3 jours »). Seule la première action a un bouton plein : c'est par là qu'on commence.
- **Rien d'urgent** se dit en une phrase : « Rien d'urgent aujourd'hui. »
- **« Ensuite »** reste plus discret, sans fond ni carte, et ne répète rien de ce qui est dit au-dessus. S'il n'y a rien, la partie n'existe pas.
- **En poste**, la question du journal de bord suit les priorités, sur le même Ciel.

### Le suivi des compétences

La page reprend l'horizon du tableau de bord : ce qui vient au-dessus, ce qui est acquis en dessous.

- **Une seule réponse en tête**, dans la voix de Hublot : « À travailler d'abord : Kubernetes », sa raison en une phrase, trois gestes. Dans la bulle, **le soleil se lève** à mesure que les étapes du plan sont cochées. C'est le seul Ciré de la page.
- **Le plan est une route** : des repères ronds, qui sont les cases à cocher, reliés par un filet. Seule l'étape en cours montre son détail.
- **Une étiquette pleine est acquise, une étiquette cerclée reste à remplir**, sur cette page comme dans l'analyse d'une annonce. La précision (« un plus », « en cours ») est toujours écrite.
- **Cinq lignes, le reste à la demande.** La barre donne la part des annonces qui demandent la compétence, en Large celles qui l'exigent ; le texte voisin dit la même chose.

### S'entraîner sur une compétence

Le même petit hublot suit la compétence partout : dans le bilan qui la note, puis à côté de son nom dans le suivi.

- **La compétence d'abord.** Qui vient de « M'entraîner » la trouve en tête de la préparation, déjà choisie. Pour les autres, le choix reste discret, après le type d'entretien, et n'existe pas sans compétence dans le suivi.
- **Des puces, trois au plus** : celles à développer d'emblée, les acquises derrière « 7 de plus ».
- **Un seul geste par ligne du bilan** : « Marquer acquise » à partir de 70, « M'entraîner encore » en dessous.
- **La salle ne change pas.** L'accueil dit une fois ce qui est « au programme ».

### Hublot au travail (`<AtWork>`)

Quand Hublot travaille sans qu'on le lui demande, il le dit une fois, là où la personne regarde : le trait qui s'écrit, puis « Hublot AI lit cette annonce… ». Dans la coque, une ligne au bas du rail (sur téléphone, le trait seul, avec son « ? ») mène au réglage. Rien ne s'affiche quand il n'a rien à faire, et l'arrivée du résultat ne déplace jamais le focus.

### Les offres d'emploi (`features/offers/`)

Les recherches sur le Ciel, la réponse en dessous, dans la voix de Hublot : « 12 offres répondent à votre recherche, 26 s'en approchent. » La première fois, il pose la question : « Que cherchez-vous ? »

- **Toutes les recherches sont visibles**, à un clic, avec leurs critères en une ligne et le nombre de leurs nouvelles offres. En ouvrir une referme l'autre : elles ont la forme d'un contrôle segmenté, sur deux lignes, et ne changent jamais de place. Celle qui est ouverte porte un crayon ; le formulaire se déplie sous elle.
- **On ne demande pas de nom** : une recherche porte les mots cherchés, tant que la personne n'en choisit pas un.
- **Les sites** sont des puces, comme les filtres des candidatures, derrière un bouton qui dit le choix : « Tous les sites », « LinkedIn », « 2 sites ». La liste suit tout de suite, la recherche un instant plus tard.
- **Le lieu est un seul champ, en deux segments** : la commune, puis sa distance. La distance n'apparaît qu'avec une commune et prend sa place dans le champ, pas à côté : aucun autre ne bouge. Sur la ligne du libellé, Hublot dit ce qu'il a compris : « Ille-et-Vilaine », ou « texte libre » pour une région ou du télétravail. Rien n'est refusé.
- **Les communes proposées** se lisent en registre : le nom, puis le code postal et le département, alignés d'une ligne à l'autre. Au téléphone, l'un sous l'autre. La liste flotte (ombre portée) et ne pousse rien. Le focus reste dans le champ.
- **Un domaine se dit en une ligne** sous la réponse, sans encadré : « Tout le domaine « comptabilité » », et l'infobulle dit comment viser un métier.
- **Le surligneur.** Les compétences de la personne sont surlignées dans l'annonce, comme sur une annonce de papier : on voit en deux secondes si elle est pour soi. C'est, avec l'interrupteur de l'alerte, le seul Ciré de la page. Le feutre est du Ciré transparent, pour garder sa lumière de nuit. La légende, au-dessus du texte, dit la même chose en mots.
- **L'horizon** sépare ce que la personne cherche, au-dessus, de ce qui s'en approche, en dessous. C'est le seul trait appuyé.
- **La liste et la lecture côte à côte** à partir de 1200 px : l'annonce reste à l'écran et défile seule. Plus étroit, elle s'ouvre dans un panneau. Au clavier, le focus suit la lecture, et « Revenir à la liste » le ramène.
- **Trois gestes** : « Suivre cette offre » (le seul bouton plein), « Voir l'annonce », « Écarter ». Une offre écartée laisse à sa place « Offre écartée. Annuler » : la liste ne saute pas.
- **Au téléphone**, les recherches se replient sur celle qui est ouverte, en une ligne : les offres arrivent d'abord. Les sites et l'ordre tiennent sur une ligne qui défile au doigt.
- **Un compte sans accès** lit pourquoi en deux phrases, et trouve deux sorties : freehire, ou son propre Hublot. Rien n'est grisé.

### La cloche (`<NotificationBell>`)

Ce que Hublot a trouvé pendant que la personne était ailleurs. Un instrument, donc un cercle, avec le nombre de nouvelles non lues dans le même compteur Large que les filtres.

- **C'est Hublot qui parle** : chaque nouvelle est une phrase en Spectral, son détail en Atkinson. Ce sont les textes que recevrait un téléphone : ils se comprennent seuls.
- **La liste flotte** à côté du rail, sous la barre au téléphone, sans voile : la page reste utilisable. Un clic ailleurs ou Échap la referme.
- **Une non lue** a un point Large et l'Encre ; une fois lue, elle passe en retrait et reste dans la liste. En ouvrir une mène à sa page.
- **Aucun mouvement** quand une nouvelle arrive : le nombre change, et un lecteur d'écran l'entend.
- **Ailleurs que dans Hublot**, tout se choisit dans *Paramètres → Alertes*, et rien n'est allumé d'avance. Une recherche dont l'alerte est active y mène, tant que la personne n'a que la cloche.

### Les agents (*Paramètres → Agents*, `features/agents/`)

Hublot AI et les agents se suivent dans les paramètres, chacun avec son signe et sa phrase : l'une travaille avec la clé Gemini, les autres avec leur propre IA.

- **Une connexion rapide, un bouton.** La ligne dit d'avance combien d'étapes suivent : jamais « en un clic » quand il en reste. Les étapes s'ouvrent sous le bouton pressé.
- **Une carte par agent** : d'où il vient, ses derniers passages, ce qu'il peut lire, son nom. Avec un seul agent, elle est ouverte ; à partir de deux, un « Régler » par carte.
- **« Couper l'accès »** est toujours visible, avec sa confirmation. L'agent coupé garde une ligne, le temps que la personne la retire.
- **La page d'accord** (`<AcceptAgentPage>`) est hors de la coque, comme la connexion : une question, l'adresse du site en gras, deux réponses. L'adresse est mise en avant parce que le nom est choisi par l'agent. Un programme de l'ordinateur, que Hublot ne peut pas reconnaître, le dit.

### Les mots des agents (`<WhileAway>`, `<LeftWords>`)

Une feuille de Papier au coin replié, comme leur signe. **La lumière Ciré est dans le pli tant que rien n'est lu** ; ensuite, le pli passe au Ciel.

- **Leurs mots ne sont pas la voix de Hublot** : en Atkinson, entre guillemets, jamais en Spectral. Dès qu'il y a deux agents, chaque mot est signé.
- **Aujourd'hui** : une seule feuille, sous les priorités, pour tous les agents. Trois sujets d'abord. Une offre gardée par deux agents n'a qu'une ligne.
- **Offres** : les offres gardées passent en tête, sur leur feuille, la raison à la place des compétences citées. Les autres gardent leur ordre, sous « Les autres offres ».
- **À côté d'une annonce ou d'une candidature** : la même feuille, sur le Ciel, déjà lue.
- **Une recherche proposée** (`<SearchProposals>`) a sa propre feuille, au-dessus, sur Aujourd'hui et sur Offres : elle attend une décision, pas une lecture. L'ancienne valeur barrée, la nouvelle en gras, puis ce qui ne change pas. « Accepter » est plein, « Refuser » discret, et la phrase le dit : « Rien ne change sans votre accord. »
- **Un mot lu ne disparaît pas sous les yeux** : sa ligne reste jusqu'à « C'est vu » ou à la prochaine visite. Sans mot, la feuille n'existe pas.

### Les alertes (*Paramètres → Alertes*)

- **Le code à six chiffres** se pose sur l'horizon : un seul champ, six traits, un chiffre au milieu de chacun. On voit combien il en manque sans compter. Le bloc est sur le Ciel, sous l'interrupteur qui l'a ouvert ; il s'en va une fois le code accepté.
- **Une chose à faire à la fois.** Le téléphone n'affiche que l'étape possible : ajouter ce téléphone, poser d'abord Hublot sur l'écran d'accueil d'un iPhone, ou rouvrir une permission bloquée. Un ordinateur n'a qu'une phrase.
- **Sur le téléphone**, l'icône est la bulle entière, dans la zone que chaque marque découpe à sa façon ; la barre d'état n'en garde que la silhouette.

### Les filtres des candidatures (`<FilterPanel>`)

Un critère par ligne, son nom à gauche et ses choix à la suite, comme un registre. **Seules les lignes qui départagent les candidatures de la personne s'affichent** : le panneau est court avec trois candidatures, complet avec trois cents.

- **Des puces** (stade) pour les choix qui s'ajoutent, chacune avec son nombre ; **un contrôle segmenté** pour ceux qui s'excluent. La forme dit la règle. Un choix sans candidature s'efface mais garde sa place.
- **Au repos, rien de plus** que la recherche et le bouton « Filtres ». Un filtre actif ajoute une seule ligne : le nombre de candidatures, une étiquette Ciel par filtre à retirer d'un clic, « Tout effacer » et « Enregistrer ces filtres ».
- **Les filtres enregistrés** sont des vues nommées, à un clic. Celle qui est appliquée passe au Large, comme une puce ou une case cochée.
- **Dans le tableau**, une colonne écartée par le filtre de statut reste en place (« Hors de vos filtres ») : on peut toujours y déposer une carte.
- **Sur téléphone**, le panneau devient un panneau latéral dont le bouton dit ce qu'il va montrer : « Voir 12 candidatures ».

### Le niveau (`<ScoreLevel>`)

Une note sur 100 : un hublot de 20 px où la mer monte avec elle, suivi du nombre. Une colonne se lit d'un coup d'œil, sans couleur de jugement (ni rouge ni vert). Il dit la compatibilité d'une candidature, et la dernière note d'une compétence. En grand (44 px), un trait marque **la plus haute mer** : la meilleure note, quand la dernière est plus basse.

### La comparaison de deux annonces

Une seule grille pour toute la page : l'intitulé, une annonce, l'autre. **Là où les deux annonces disent la même chose, les deux colonnes n'en font plus qu'une**, en retrait et en dessous. Ce qui les sépare reste en tête, en gras, face à face. Ni cartes, ni « VS », ni couleur de jugement.

- **Le soleil se lève du côté que Hublot conseille.** Le trait sous les noms est l'horizon (`--horizon-line`). Un demi-soleil s'y lève une fois (`--dur-signature`), avec « Conseil de Hublot AI » écrit à côté. C'est le seul Ciré de la page. Si rien ne se détache, ou si l'avis est périmé, il ne se lève pas ; sa place est réservée, son lever ne déplace rien.
- **L'avis suit les mêmes colonnes** : chaque critère se range sous l'annonce qu'il avantage, ceux qui ne tranchent pas occupent les deux.
- **Le nom de l'entreprise est la liste déroulante** qui en choisit une autre. Il peut tenir sur deux lignes au lieu d'être coupé.
- **Au téléphone**, l'intitulé passe au-dessus et les deux valeurs restent face à face.

### Le bilan de la recherche (`<Review>`)

La réponse d'abord, dans la voix de Hublot, sur le Ciel : « Ce qui marche le mieux : la recommandation. » Sa raison et cinq nombres en dessous, sans carte ni flèche de tendance.

- **Une barre par groupe, toutes sur la même échelle, de 0 à 100 %.** Un trait d'Encre marque le taux de l'ensemble : on lit d'un coup d'œil ce qui passe devant.
- **Seul le groupe de la conclusion est en Large**, les autres en `--control`. Si rien ne se détache, aucune barre ne se détache non plus. Le taux et les nombres sont toujours écrits à côté.
- **Ce qui ne se compare pas ne s'affiche pas.** Les groupes trop petits tiennent en une ligne, sans taux.
- **Trop peu de candidatures** : une phrase dit combien il en manque, au lieu d'une page de zéros.

### L'horizon d'une nouvelle candidature (`<OfferReader>`)

Au-dessus de l'horizon, l'annonce telle qu'elle est (Ciel) ; en dessous, la candidature (Papier). La bulle de Hublot est posée sur la ligne. Elle réfléchit pendant la lecture, puis pose sa coche, et les champs s'éclairent (voir « Le surligneur »). À côté, Hublot dit une seule phrase, en Spectral :

| Moment | Orbe | Phrase |
|---|---|---|
| Rien n'est collé | `idle` | « Collez l'annonce, Hublot AI remplit la suite. » |
| Lecture | `thinking` | « Hublot AI lit l'annonce… » |
| Champs remplis | `done` | « 5 champs remplis. Relisez-les avant d'enregistrer. » |
| Texte pas encore lu | `idle` | « Hublot AI peut la lire. », avec « Remplir le formulaire » |
| Échec | `error` | l'erreur et « Réessayer », puis « Vous pouvez aussi remplir à la main. » |

- **Le champ prend le focus** à l'ouverture : il n'y a plus qu'à coller. La phrase garde sa hauteur d'un moment à l'autre, pour que les champs ne bougent pas.
- **Sans clé Gemini**, la bande n'existe pas : le formulaire commence par l'entreprise et le poste.

### Le surligneur (`filled` de `<Field>`)

Quand Hublot remplit un champ à la place de la personne, il le surligne en Ciré doux, comme on surligne une annonce sur papier. C'est la mise en avant de l'écran : tout ce qui est surligné est à relire.

- **Le trait** se pose de gauche à droite, une seule fois (`--dur-panel`). Le pictogramme de l'IA, à côté du libellé, dit la même chose sans la couleur ; un lecteur d'écran entend « Rempli par Hublot AI ».
- **Il s'efface** dès que la personne modifie la valeur : elle est à elle, et Hublot n'y touche plus. Un champ déjà rempli à la main n'est jamais remplacé.

### Les messages (`<Messages>`)

Un registre de trois lignes : la lettre, la relance, le remerciement. Celui qui a du sens maintenant passe en tête, sur le Ciel de ce qui vient, et Hublot dit pourquoi en Spectral : « Relance prévue hier : c'est le moment d'écrire. » Sans raison d'écrire, aucune ligne n'est mise en avant.

- **On écrit sur la lettre.** Le message s'ouvre comme une feuille, en Spectral : c'est la voix de la personne. L'objet et le corps se corrigent sur place, et la feuille grandit avec le texte ; rien ne défile à l'intérieur. Elle est déjà là, vierge, pendant que Hublot écrit.
- **Le bouton dit ce qui va se passer** : « Copier » devient « Copié », « Ouvrir dans ma messagerie » devient « Copier et ouvrir ma messagerie » quand le texte est trop long pour un lien.
- **L'état se lit dans le panneau** (« Enregistré », « Copié »), jamais dans une notification, qui passerait derrière lui.

### Le logo, « La bulle »

Une bulle de dialogue ronde, cerclée d'Encre, avec une petite queue arrondie en bas à gauche. Dans la bulle : un ciel Ciel, un soleil Ciré plus qu'à moitié levé sur un horizon droit, une mer en deux tons (Large, et un croissant Large profond à gauche qui donne la profondeur) et un reflet Papier allongé sous l'horizon, à droite. Le soleil levant dit « la suite de votre carrière », la bulle dit « on en parle » : Hublot est un lieu où l'on s'entraîne à parler.

- **Dessiné à la main** sur une grille de 512 (coordonnées entières ou demi-unités), six formes : ciel, soleil, mer profonde, mer, reflet, puis le cadre. Les pièces de la scène débordent sous le cadre, toujours dessiné **en dernier** : aucun masque, aucun `clipPath`, donc aucun `id`, et plusieurs logos cohabitent sur une page.
- **Seulement la palette** : ni filtre, ni dégradé, ni texte. Lisible à 16 px (bulle, soleil et mer restent distincts) : pas de favicon simplifié.
- **Trois fichiers** : `assets/logo.svg` (fond clair), `assets/logo-on-dark.svg` (le cadre passe en Texte de nuit `#E8F0F2`, la scène ne change pas), `assets/logo-mono.svg` (une couleur, `currentColor` : soleil, barre d'horizon, reflet, cadre). Exports reproductibles : `npm run build:logo`.
- **Dans l'interface**, `LogoMark` reprend la même géométrie (`src/components/logoArt.ts`, vérifiée contre les fichiers par un test) avec `tone` `ink`, `paper` ou `mono`. La scène prend les couleurs fixes de la marque (`--brand-*`) ; en thème sombre, le cadre `ink` suit l'Encre et devient clair, comme `logo-on-dark.svg`. Chaque pièce porte une classe et un attribut `data-part` (`sky`, `sun`, `seaDeep`, `sea`, `glint`, `bubble`) : une animation peut viser le soleil ou le reflet sans toucher au reste.

### Trois rôles, trois signes

Hublot parle de deux façons, et on doit savoir à qui l'on s'adresse sans lire. **L'Aube** (`<Orb>`) est une voix : celle des recruteurs, en entretien. **Le Mot** (`<SpeechMark>`) est une bulle qui écrit : Hublot l'assistant, partout où il lit, répond ou prévient. Jamais l'un à la place de l'autre. Le troisième signe n'est pas une voix de Hublot : **Le Pli** (`<AgentSign>`) est celui des agents, qui viennent d'ailleurs.

### Le Mot (`<SpeechMark>`)

Une bulle fine comme un cheveu, sa pointe en bas à gauche comme celle du logo, trois lignes de texte dedans, et la même **lumière** dorée que L'Aube, qui court le long du contour. La dernière ligne est dorée : c'est là que Hublot écrit.

| État | Ce que fait la bulle |
|---|---|
| `idle` | les lignes respirent à peine, la lumière repose en haut à droite |
| `thinking` | les trois lignes se ramassent en trois points qui sautent l'un après l'autre ; la lumière fait le tour |
| `speaking` | les lignes s'allongent au rythme de la réponse, l'une après l'autre |
| `listening` | les lignes passent à droite : c'est la personne qui écrit |
| `done` | le texte s'efface, la bulle se ferme en or, la coche se dessine |
| `error` | il ne reste qu'un début de texte et un point Bâbord ; la lumière s'éteint |

- **Humeurs de la bulle repliée** : `folded` (lignes courtes), `awake` (survol et focus : elles s'allongent), `ready` (une réponse attend : la lumière bat de ligne en ligne). Le bouton prend la forme de la bulle.
- **`greets`** : à l'ouverture, la lumière dessine la bulle, puis le texte y arrive.
- **Fonds** : `tone="day"` (la coque, dans les deux thèmes) et `tone="solid"` (sur une surface pleine, comme un toast). Couleurs : `--mark-line`, `--mark-light`, `--mark-warn`.
- Mêmes proportions, même finesse et mêmes règles que l'orbe : décorative, une seule boucle, arrêtée hors écran, une pose fixe par état en mouvement réduit.

### Le Pli (`<AgentSign>`)

Une feuille, un coin replié : ce qu'un visiteur laisse derrière lui. Le même trait fin que Le Mot, et le coin seul prend la lumière Ciré. Il ne bouge jamais : un agent travaille chez lui, pas dans la page. Pas de logo de Claude, de ChatGPT ni de Muse : leur nom suffit, et tous ont la même place.

### L'orbe (`<Orb>`)

La voix des recruteurs s'appelle **L'Aube** : une fenêtre sur la mer, réduite à quelques traits. Un **cadre** rond fin comme un cheveu, posé sur l'eau ; un petit **soleil** Ciré à l'horizon ; son **reflet**, des lignes d'eau de plus en plus courtes ; et une **lumière** dorée qui court le long du cadre, comme sur une bague. Aucun aplat, aucun disque derrière : le fond de la page fait le ciel et la mer.

| État | Le ciel (cadre, soleil, lumière) | L'eau |
|---|---|---|
| `idle` | le soleil flotte à moitié levé, la lumière repose en haut à droite | une houle lente, à peine visible |
| `speaking` | le soleil monte et grandit avec la voix, la lumière s'étend | les lignes s'élargissent et se dorent, la voix les descend une à une |
| `listening` | l'horizon entier monte avec le micro, la lumière passe tout en haut | le reflet s'élargit avec la voix |
| `thinking` | le soleil est bas, la lumière fait le tour du cadre | chaque ligne s'éclaire quand la lumière passe à sa hauteur |
| `done` | l'eau se retire, le cadre se ferme en or, une coche fine se dessine sous le soleil | absente |
| `error` | le soleil rougit (Bâbord) et s'enfonce, la lumière s'éteint | un reflet court et brisé |

- **Fonds** : `tone="day"` (la coque) : traits Large, soleil Ciré ; entre les deux, le cadre passe par le blanc, car mélangés ils donneraient un olive hors palette. `tone="night"` (salle d'entretien) et la coque en thème sombre : traits `--night-sea`, soleil qui luit un peu. Les couleurs passent par des variables CSS : `--orb-line`, `--orb-sun`, `--orb-warn`.
- **Variantes** (`motion/orb/variants.ts`) : une par heure du jour pour les recruteurs ; `hublot` et `hello`, neutres, servent au Studio. La prop `greets` fait se présenter n'importe laquelle : la lumière dessine le cadre, puis le soleil sort de l'eau. Une variante ne redessine rien : elle règle la hauteur du soleil, la place de la lumière sur le cadre, l'allure et la houle.
- **Accessibilité** : l'orbe est décorative (`aria-hidden`) ; l'appelant annonce l'état en texte dans une région `aria-live`. Avec `prefers-reduced-motion`, chaque état a une pose fixe et lisible.
- **Taille** : de 16 px à plusieurs centaines. Plus l'orbe est grande, plus le trait est fin ; il garde au moins 1,15 px à l'écran, et le reflet perd des lignes quand la place manque (7, 5, 3 ou 2). `fit="tight"` : le cadre remplit la boîte (bouton, en-tête, conversation) ; `fit="stage"` : de l'air autour, pour la salle.

Le Studio (`/studio`, en développement seulement) montre chaque variante dans chaque état, avec des commandes.

### L'orbe dans la salle d'entretien

L'orbe incarne le recruteur, sur fond Nuit. Son état suit le vrai déroulé de la salle (`roomOrbView`, dans `features/interviews/room/roomOrb.ts`) :

| Étape de la salle | État de l'orbe | Ligne sous l'orbe | Annonce (`aria-live`) |
|---|---|---|---|
| Accueil, réécoute de sa réponse | `idle` | aucune | aucune à l'accueil ; « Réécoutez votre réponse… » |
| La question est lue | `speaking`, niveau de la voix | aucune (les sous-titres parlent) | « Claire parle » |
| À vous | `idle` | « À vous » | « À vous : appuyez sur « Répondre »… » |
| Réponse au micro | `listening`, niveau du micro | « Micro ouvert » | « Claire vous écoute » |
| Envoi de la réponse | `thinking` | « Lecture de votre réponse » | « Claire réfléchit… » |
| Envoi en échec | `error` | « Réponse non envoyée » | message d'erreur (`role="alert"`) |
| Délibération | `thinking` | « Bilan en préparation » | « Claire délibère… » |
| Bilan prêt | `done` (cadre fermé, coche), 1,3 s avant les résultats | « Bilan prêt » | « Votre bilan est prêt. » |

- **La ligne sous l'orbe** : deux ou trois mots en Spectral italique, Texte de nuit, sans fond ni contour. Elle complète l'annonce sans la répéter (« Micro ouvert » rappelle que le micro écoute). Elle est décorative (`aria-hidden`) : la phrase complète reste dans la région `aria-live`. Elle apparaît et s'efface en fondu (`--dur-panel`), et garde son texte le temps de disparaître.
- **La voix du recruteur** : avec l'audio du backend, le niveau est mesuré (analyseur Web Audio). La synthèse vocale du navigateur ne donne aucun signal : l'orbe suit alors une voix simulée réaliste (`createSpeechEnvelope`), dont le débit est propre à chaque recruteur.
- **Un recruteur, une heure, un tempérament.** Le cadre et l'eau sont les mêmes pour tous. L'heure du jour se lit comme sur une horloge : la hauteur du soleil, sa couleur (tableau « Les heures du jour ») et la place de la lumière sur le cadre, de gauche le matin à droite le soir. Le caractère se lit dans l'allure et dans la houle, et dans le débit de la voix simulée :

| Recruteur | Heure, variante | Tempérament | Soleil | Lumière sur le cadre | Allure | Houle | Couleur du soleil |
|---|---|---|---|---|---|---|---|
| Claire, entretien RH | Matin, `morning` | accueillante | se lève | à gauche | 1 | 1,15 | `#FFC933` |
| Thomas, entretien technique | Midi, `noon` | précis | au plus haut | tout en haut | 1,15 | 0,25 | `#FFE68A` |
| Nadia, entretien mixte | Après-midi, `afternoon` | vive | encore haut | en haut à droite | 1,35 | 1,6 | `#FFD45C` |
| Marc, entretien annuel | Fin de journée, `evening` | posé | descend | à droite | 0,8 | 0,75 | `#FFB547` |
| Isabelle, négociation de salaire | Crépuscule, `dusk` | mesurée | touche l'eau | à droite, presque à l'horizon | 0,7 | 0,55 | `#FF9F5A` |

- **Tailles** : l'orbe occupe `min(19rem, 40vh, 72vw)` dans la salle, 11rem pendant la délibération.
- **Mouvement réduit** : chaque état garde sa pose fixe et la ligne apparaît sans fondu ; la coche « Bilan prêt » ne reste que 0,5 s.

## 7. Mouvement

- Une seule séquence orchestrée par écran au maximum : sur l'accueil, la ligne trace ses détours et le premier soleil se lève ; sur les résultats, la jauge se remplit.
- Tout le reste répond à une action : ouverture d'un panneau (320 ms), confirmation, déplacement d'une carte, défilement de l'accueil.
- Pas d'apparition en fondu glissé sur chaque section, ni d'effet au survol sur chaque carte.
- Courbe `--ease-tide: cubic-bezier(0.2, 0.7, 0.2, 1)` ; durées `--dur-quick` 160 ms, `--dur-panel` 320 ms, `--dur-signature` 1200 ms.
- `prefers-reduced-motion: reduce` : animations signature désactivées, transitions ramenées à 0 ms.

### Le mouvement de l'orbe

L'Aube et Le Mot sont des personnages. L'orbe bouge en continu, mais calmement, et ne compte pas comme une « séquence orchestrée ».

- **Jamais de coupure.** D'un état à l'autre, rien n'est figé : l'ancien état continue de bouger pendant que le nouveau se fond dans lui, même si les états s'enchaînent vite. Le ciel change d'abord, puis l'eau, ligne après ligne (0,25 s de la première à la dernière). La lumière rejoint sa place par le chemin le plus court.
- **Durées** : 0,6 à 1,05 s selon l'état d'arrivée ; courbe douce aux deux bouts. Un tour de cadre pendant la réflexion prend 3,3 s à l'allure neutre.
- **Le son** : le niveau (0 à 1) est lu à chaque image et lissé (montée en 40 ms, retombée en 160 ms), comme un VU-mètre. Chaque ligne d'eau l'entend un peu après celle du dessus : la voix descend le reflet.
- **Économie** : une seule boucle `requestAnimationFrame` par orbe, arrêtée hors écran et quand l'onglet est caché ; aucun rendu React par image.
- **Mouvement réduit** : aucune boucle ; une pose fixe par état (soleil levé pour la parole, lumière en haut à gauche pour la réflexion, coche entière pour la réussite).

### Les micro-interactions

Plusieurs variantes de chacune sont comparées dans le Studio ; l'application n'en emploie qu'une par usage.

| Usage | Dans l'application | Pourquoi celle-là |
|---|---|---|
| Chargement plein écran (`FullPageLoader`) | « Lever » : dans la bulle du logo, le soleil se couche derrière l'horizon puis se lève, son reflet le suit (2,6 s, en boucle) | C'est la promesse du logo (« la suite de votre carrière ») ; « Course » est plus bavarde, « Reflet » et « Respiration » trop discrètes pour dire « j'attends » |
| Écran de démarrage (`index.html`) | Le même logo, à la même place ; il n'apparaît qu'après 200 ms et le soleil se lève une fois | Un chargement rapide ne montre rien ; un lent montre la marque au lieu d'une page blanche, puis le chargement prend la suite sans saut |
| Boutons occupés, sections (`Spinner`) | Inchangé : l'anneau | À 16 px, le logo est illisible et l'orbe et la bulle trop discrètes ; l'anneau est la convention que tout le monde lit |
| Confirmation (toasts « Enregistré ») | « Coche et étincelles » : la coche se trace d'un geste, puis huit petits traits Ciré rayonnent et se résorbent (1 s) | La même coche que celle de la bulle et de l'orbe ; « Soleil » met trop de Ciré, « Hublot » double le cercle du toast |
| Erreur (toasts, Hublot) | La bulle de Hublot, réduite à un début de texte et un point Bâbord | Aucune secousse : le dessin dit « ça n'a pas marché » sans brusquer, le même partout où Hublot parle |
| Révélation du score | « Compteur et éclat » | Le nombre et l'arc racontent la même chose ; l'éclat ne vient que pour un bon score |

Mouvement réduit : la coche est entière, sans étincelles ; la jauge est remplie et le score affiché d'emblée.

### Le mouvement de Hublot AI, l'assistant

Les variantes sont listées dans `features/assistant/motionOptions.ts` et comparées dans le Studio ; l'application emploie `APP_MOTION`.

- **Ouverture et fermeture : « Horizon ».** Une ligne d'horizon se trace à la hauteur de la bulle repliée, avec un éclat de Ciré là où elle se tenait, puis s'ouvre en fenêtre, vers le haut et vers le bas ; la fenêtre, le plein écran du téléphone et la colonne s'ouvrent de la même façon. La surface est opaque dès la première image : jamais de fondu qui laisse voir la page à travers. La fermeture rejoue l'ouverture à l'envers, plus vive, et rend la main à la bulle. « Métamorphose » (une découpe ronde), « Tracé » (le trait dessine le contour) et « Marée » (une montée en fondu) restent dans le Studio ; « Marée » est le défaut corrigé.
- **La bulle repliée** : le contour du signe se pose exactement sur le bord du bouton. Au repos, trois lignes courtes ; au survol et au focus, elles s'allongent ; fenêtre fermée, elle suit l'échange. Quand une réponse arrive fenêtre fermée, la lumière bat sur le contour et de ligne en ligne jusqu'à l'ouverture ; son nom le dit aussi (« sa réponse est prête »). Les toasts passent au-dessus d'elle.
- **Le signe de la conversation (56 px)**, au-dessus de la dernière réponse : assez grand pour que ses états se lisent. Pendant la réflexion, trois points sautent et la lumière fait le tour, « Hublot AI réfléchit… » en italique à côté, jusqu'au premier mot ; puis les lignes s'écrivent avec la réponse, et la coche se pose près du message. Celui de l'en-tête suit le même état, en petit.
- **Accueil** : une fois par ouverture demandée par la personne, la lumière dessine la bulle et le texte y arrive, puis la salutation apparaît, puis les questions, une à une (1,8 s en tout). C'est la seule séquence orchestrée du panneau ; la colonne déjà ouverte au chargement n'en joue pas, pour ne pas doubler celle de la page.
- **Texte de la réponse** : chaque nouveau mot apparaît en fondu (280 ms) et une petite bulle (22 px) suit le bout du texte pendant le flux, ses lignes portées par les mots ; elle disparaît à la fin.
- **Mouvement réduit** : aucune transition (le panneau apparaît d'un coup), accueil et mots affichés d'emblée, signes en pose fixe.

### Le mouvement de l'entretien

- **Un seul acteur.** Dans la salle, seule l'orbe bouge (et le vumètre pendant la réponse) : ni fondu sur les sous-titres, ni décor animé.
- **Le passage de témoin** se lit dans l'orbe : le soleil monte quand le recruteur parle, se pose quand c'est à vous, l'horizon suit votre micro, la lumière fait le tour du cadre pendant la réflexion, puis le recruteur reprend la parole, toujours sans coupure.
- **Chaque question commence par une respiration** : le soleil passe un instant sous l'horizon, puis se lève avec la voix (1,4 s).
- **La fin** : la réflexion de la délibération se pose en coche, dans un cadre fermé à la couleur de l'heure du recruteur, puis les résultats s'ouvrent. C'est la seule pause imposée (1,3 s).

## 8. Écriture

- On vouvoie la personne ; les boutons parlent à la première personne : « M'entraîner pour cette offre », « Extraire mes réalisations », « Ajouter ma clé Gemini ».
- Un bouton dit exactement ce qu'il fait, et le message de confirmation reprend son verbe : « Enregistrer » produit « Enregistré ».
- Les erreurs expliquent ce qui s'est passé et comment s'en sortir. Elles ne s'excusent pas et ne restent jamais vagues.
- Un écran vide invite à agir : « Ajoutez votre première candidature ».
- **Des textes courts, le détail dans l'infobulle.** Une introduction de page ou de section tient en une phrase, une aide de champ en une dizaine de mots. Ce qui demande plus (comment c'est calculé, ce qui part chez Google, d'où vient une donnée) va dans une infobulle de deux ou trois phrases. Une information nécessaire pour agir, ou une erreur, ne s'y cache jamais.
- Le vocabulaire marin reste rare et utile : « Journal de bord », « Cap ». Rien d'autre.
- Personnalisation sobre : le prénom, le cap, la progression (`trend`), écrits en phrases (« Votre cap : développeur backend, à Lyon. ») plutôt qu'en étiquettes.

### Vocabulaire des énumérations

- `application_status` : `wishlist` « À postuler », `applied` « Envoyée », `interview` « Entretien », `offer` « Offre », `rejected` « Sans suite », `accepted` « Acceptée ».
- `situation` : `student` « En études », `job_seeking` « En recherche d'emploi », `employed` « En poste », `career_change` « En reconversion ». Ces formulations évitent l'accord en genre.
- `experience_level` : `none` « Sans expérience », `junior` « Junior », `intermediate` « Intermédiaire », `senior` « Senior ».
- `skill_status` : `to_learn` « À développer », `learning` « En cours », `acquired` « Acquise », `ignored` « Écartée ». `skill_importance` : `required` « Exigée », `nice_to_have` « Un plus ».
- `certification_status` : `suggested` « Conseillée », `planned` « Prévue », `passed` « Obtenue », `dismissed` « Écartée ».
- `message_kind` : `cover_letter` « Lettre de motivation », `follow_up` « Relance », `thank_you` « Remerciement ».
- `mock_difficulty` : `easy` « Accessible », `standard` « Standard », `hard` « Exigeant ».

Tous les libellés vivent dans `src/lib/labels.ts`, séparés de la logique.

## 9. Accessibilité (plancher, pas option)

- Contrastes AA vérifiés dans les deux thèmes (voir les tableaux des couleurs) ; le Ciré n'est jamais le seul porteur d'une information sur fond clair.
- Focus visible partout : contour de 3 px `--sea` décalé de 2 px (le Large éclairci en thème sombre, `--cire` en mode nuit).
- Le thème sombre suit le réglage de l'appareil ; la personne peut le forcer dans *Paramètres → Apparence*.
- Tout est utilisable au clavier, y compris le kanban (déplacement par menu ou raccourci) et la salle d'entretien (barre d'espace).
- États annoncés (`aria-live`) pour l'entretien, les toasts et les déplacements de cartes.
- Cibles tactiles d'au moins 44 px sur mobile.

## 10. Revue de la proposition

Avant de coder, la première version du plan a été confrontée au brief, en cherchant ce qui ressemblait à une réponse par défaut :

1. **Jaune trop « or »** : le premier accent (`#F2B807`) évoquait le laiton et le luxe nautique, un cliché. Il a été remplacé par un jaune ciré plus franc (`#FFC933`), qui évoque la lumière plutôt que la richesse.
2. **Méta-données à points médians** : la première maquette affichait « Cap : Développeur backend · Lyon ». Elle a été réécrite en phrase dans la voix Spectral, ce qui renforce aussi la personnalisation.
3. **Motifs marins** : les vagues entre sections et les icônes nautiques ont été retirées. Seuls restent le cercle et la ligne droite de l'horizon, et ils ont chacun une fonction.
4. **Cartes uniformes** : le tableau de bord n'est pas une grille de cartes. Il est organisé par l'horizon, avec des teintes et de l'espace plutôt que des boîtes ombrées.

Le thème sombre a suivi le même chemin. Trois palettes ont été rendues sur le vrai tableau de bord et comparées : « Nuit d'entretien » (la salle étendue à toute l'application), « Heure bleue » (un indigo de crépuscule) et « Quart de nuit ». La première effaçait le passage en entretien, la deuxième s'éloignait du bleu de la marque. Dans la première version de « Quart de nuit », le Ciel et le Papier avaient presque la même luminance (1:1) : les cartes d'« À venir » disparaissaient dans leur panneau. Le Ciel est descendu entre l'Écume et le Papier.

« Quart de nuit » n'a pas tenu à l'usage : presque noir (`#06131C`), il effaçait les pleins et les déliés de Spectral, et n'avait plus rien du thème clair. Trois versions plus claires ont été essayées sur les vrais écrans : « Pleine mer » (le bleu du logo), « Crépuscule » (un bleu violet, texte ivoire) et « Brume » (la plus claire, presque ardoise). « Pleine mer » a été choisie : c'est celle où les deux thèmes se ressemblent. Au même moment, les traits d'horizon de 2 px à la couleur de l'Encre, blancs la nuit, sont devenus un trait fin qui se perd au loin.
