# Prompt Antigravity : refaire le logo de Hublot

**Mode d'emploi.** Antigravity n'a pas accès au dépôt : le prompt contient tout ce qu'il faut savoir (produit, identité visuelle, logo actuel et son code SVG, contraintes techniques).

1. Copiez tout ce qui se trouve **entre les deux lignes de séparation** et collez-le dans l'agent principal d'Antigravity (Gemini 4 Carbon).
2. L'agent confie les images à un agent spécialisé en génération d'images. Il vous présente ensuite des pistes et attend votre choix avant la version finale.
3. À la fin, il vous remet les fichiers SVG, des aperçus PNG et une note de conception. Rapportez ces fichiers dans le dépôt, puis suivez la section [Après Antigravity](#après-antigravity--intégrer-le-logo-dans-le-dépôt) (ou confiez-la à Claude Code).

---

## Ta mission

Tu es directeur artistique et chef de projet de marque. Tu vas refaire le logo de **Hublot** en pilotant un **agent spécialisé en génération d'images** (le « sous-agent image »).

- **Tu n'as pas accès au code de Hublot** : tout ce qu'il faut savoir est dans ce prompt. N'invente pas d'autres contraintes, et pose-moi une question si quelque chose manque.
- Tu ne génères pas les explorations toi-même. Tu écris les briefs du sous-agent, tu tries ses images, puis tu me les présentes.
- Tu t'arrêtes aux points marqués **STOP** et tu attends ma réponse.
- Tu me parles en français. Les prompts du sous-agent sont en anglais.
- La version finale est un **SVG écrit à la main** à partir de la piste choisie. Les images du sous-agent servent de références, jamais de fichier final : pas de vectorisation automatique d'une image.

Commence par me résumer ce que tu as compris en dix lignes au plus, avec trois risques pour ce projet, puis passe à l'exploration sans attendre.

## 1. Le produit

**Hublot** est une application web (et bientôt de bureau) qui accompagne la vie professionnelle, quel que soit le contrat (CDI, CDD, stage, alternance, freelance), en trois temps :

1. **Chercher** : suivre ses candidatures sur un tableau, l'IA compare chaque offre au profil.
2. **Décrocher** : s'entraîner à l'oral face à un recruteur IA qui pose ses questions à voix haute, écoute la réponse au micro, puis note critère par critère.
3. **Évoluer** : noter ses réussites dans un journal de bord, que Hublot transforme en « mémoire de carrière » pour l'entretien annuel ou une négociation de salaire.

Slogan : *« Toutes vos opportunités, une seule fenêtre. »*

Le public est fait d'étudiants, de personnes en recherche d'emploi, en poste ou en reconversion, souvent **sous tension** avant un entretien. L'identité doit rassurer par sa clarté, jamais impressionner par sa décoration.

## 2. L'identité visuelle : « Ligne d'horizon »

Un hublot est une fenêtre ronde : on y voit le ciel, la mer et la ligne qui les sépare. Hublot montre à chacun **ce qui vient** (au-dessus de l'horizon) et **ce qu'il a déjà construit** (en dessous). L'interface est claire, calme, précise, presque silencieuse ; un seul élément porte toute l'audace visuelle : le hublot.

**Couleurs** (la palette ne change pas sans mon accord) :

| Nom | Hex | Rôle |
|---|---|---|
| Encre | `#10293A` | texte principal, contours |
| Large | `#1B5E7B` | la mer, les actions, les liens |
| Large profond | `#134A62` | survol des actions |
| Ciel | `#E4EEF1` | le ciel, les zones teintées |
| Papier | `#FFFFFF` | surfaces de contenu |
| Écume | `#F4F7F7` | fond de l'application |
| Ciré | `#FFC933` | **la lumière** : le soleil ; seule couleur chaude, toujours rare, jamais en texte sur fond clair |
| Nuit | `#0F2535` | fond de la salle d'entretien (mode nuit) |
| Texte de nuit | `#E8F0F2` | texte sur fond nuit |

**Typographies** (libres, Google Fonts) :

- **Spectral** est « la voix » : ce que Hublot dit à la personne, titres, scores. Le nom « Hublot » est composé en Spectral 600.
- **Atkinson Hyperlegible Next** est « l'instrument » : interface, données, formulaires.

**Formes** : le **cercle** est réservé aux instruments (hublot, avatar, jauge) ; le **stade** (rectangle aux bouts ronds, comme un hublot d'avion) aux boutons ; les surfaces ont un petit rayon de 10 px. Aucune ombre au repos.

**Le hublot vivant.** Le même cercle, traversé par une ligne d'horizon légèrement sous le centre, sert de logo, mais aussi :

- d'**avatar du recruteur** pendant l'entretien : l'horizon ondule avec sa voix, des rides concentriques suivent le micro quand il écoute, le soleil glisse le long de l'horizon quand il réfléchit ;
- de **jauge des résultats** : le cadre se remplit en arc de 0 à 100 autour du score.

Chaque recruteur est une heure du jour vue par le hublot (matin, midi, après-midi, fin de journée, crépuscule), avec ses propres dégradés de ciel et de mer, **uniquement à l'intérieur du hublot**. Le nouveau logo doit pouvoir cohabiter avec ce composant, ou venir avec une proposition pour le faire évoluer.

**Ce que nous refusons** :

- les clichés marins : ancre, barre, cordage, gouvernail, rose des vents, phare, mouette, vagues stylisées, rivets de hublot, rayures de marinière, polices pochoir ;
- les dégradés décoratifs, les ombres, la 3D, les reflets, les mascottes, le style « kit SaaS » ;
- du texte dans le pictogramme (le nom est posé à côté).

## 3. Le logo actuel

Un anneau épais couleur Encre, un ciel clair, une mer bleue sous l'horizon et un soleil jaune à moitié levé, décalé à droite. Le soleil levant dit « la suite de votre carrière ». Son code complet :

```svg
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512" role="img" aria-labelledby="hublot-logo-title">
  <title id="hublot-logo-title">Hublot</title>
  <!-- Hublot : un anneau, un ciel, un soleil à moitié levé et la mer sous l'horizon. -->
  <circle cx="256" cy="256" r="196" fill="#E4EEF1"/>
  <circle cx="318" cy="290" r="74" fill="#FFC933"/>
  <path d="M62.97 290A196 196 0 0 0 449.03 290Z" fill="#1B5E7B"/>
  <circle cx="256" cy="256" r="220" fill="none" stroke="#10293A" stroke-width="48"/>
</svg>
```

Il apparaît :

- dans l'en-tête de l'application et de la page d'accueil, à **28 à 32 px**, suivi du nom « Hublot » en Spectral 600 ;
- en **favicon** (16 et 32 px) et en icône iOS (180 px, sur fond Écume, logo réduit à 80 %) ;
- sur le **fond Nuit** de la salle d'entretien : l'anneau y passe en Texte de nuit `#E8F0F2` pour rester visible ;
- en tête du README, à 128 px.

Ses limites probables, à vérifier :

- il ressemble à beaucoup d'icônes « coucher de soleil » (météo, voyage, banque) ;
- l'anneau très épais domine à 16 px ;
- il n'a ni version une couleur, ni nom dessiné.

## 4. Les deux familles de pistes

Explore **les deux familles** : je choisirai.

**A. Faire évoluer le hublot.** On garde l'idée fenêtre ronde, horizon et soleil, mais on cherche un dessin à nous. Graines de départ, à enrichir :

- **A1 L'horizon qui dépasse** : la ligne d'horizon sort du cadre d'un côté. Votre trajectoire dépasse la fenêtre.
- **A2 Le H du hublot** : deux montants dans le cercle et l'horizon comme barre, un monogramme qui reste un paysage.
- **A3 Le hublot d'avion** : une fenêtre en forme de stade vertical (la forme des boutons de l'interface), avec horizon et soleil.

**B. Pistes libres**, mêmes valeurs et même palette :

- **B1 Les trois temps** : trois arcs ou paliers montants, comme trois étapes d'un lever de soleil (chercher, décrocher, évoluer).
- **B2 Une seule fenêtre** : un cadre unique à travers lequel on devine plusieurs plans (candidatures, entretiens, réussites).
- **B3 Le mot d'abord** : un logotype « hublot » dont le « o » est la fenêtre, et un pictogramme tiré de ce « o ».

Tu peux remplacer une graine par une meilleure idée, en expliquant pourquoi.

## 5. Les étapes

### Étape 1 : exploration

Pour chacune des six graines, demande au sous-agent **4 variantes**, puis garde les **2 meilleures**. Présente-moi ensuite une planche de 12 propositions. Pour chacune, donne :

- le nom et l'idée en une phrase ;
- l'image en grand, puis réduite à **32 px** et **16 px** (simule un onglet de navigateur), sur fond Écume `#F4F7F7` et sur fond Nuit `#0F2535` ;
- les notes de la grille de l'étape 6, et le principal risque.

Classe les 12 propositions et donne ta recommandation.

**STOP** : j'en choisis une ou deux, avec mes remarques.

### Étape 2 : affinage

Au plus deux tours sur la ou les pistes retenues : proportions, épaisseurs, position du soleil, rapport au nom. À chaque tour, montre-moi les mêmes tailles et les mêmes fonds.

**STOP** : je valide la version finale.

### Étape 3 : livrables

Remets-moi chaque SVG **dans un bloc de code complet** (et en fichier téléchargeable si tu le peux), puis les aperçus PNG.

1. **`logo.svg`**, le pictogramme en couleurs, écrit à la main :
   - `viewBox="0 0 512 512"`, `width="512"`, `height="512"`, `role="img"` et un `<title>Hublot</title>` ;
   - au plus 6 formes simples (`circle`, `rect`, `path`, `line`), coordonnées entières ou en demi-unités ;
   - uniquement les couleurs de la palette, en hexadécimal ;
   - **ni dégradé, ni filtre, ni texte, ni image intégrée, ni `mask`, ni `clipPath`, ni `id` sur les formes** : le dessin est recopié tel quel dans l'interface, où plusieurs logos coexistent sur une page ;
   - l'élément qui doit passer en clair sur fond Nuit (le contour ou le cadre) est le **dernier** du fichier, en Encre `#10293A`.
2. **`logo-on-dark.svg`** : la même chose pour le fond Nuit, ce dernier élément passant en Texte de nuit `#E8F0F2`.
3. **`logo-mono.svg`** : une seule couleur, en `fill="currentColor"` ou `stroke="currentColor"`, lisible en positif et en négatif.
4. **`logo-wordmark.svg`** : le pictogramme suivi du nom « Hublot ». Le nom est en Spectral 600, **converti en tracés** pour ne dépendre d'aucune police.
5. **Aperçus PNG** du pictogramme :
   - 512 × 512, fond transparent ;
   - 180 × 180, fond Écume, logo réduit à 80 % ;
   - 32 × 32 et 16 × 16.
6. **Une note de conception** en Markdown, d'une page au plus :
   - l'idée ;
   - la construction (centres, rayons, épaisseurs, position de l'horizon) ;
   - les couleurs utilisées ;
   - les tailles minimales ;
   - ce qu'il ne faut pas faire avec le logo.
   Si le nouveau logo ne ressemble plus au hublot vivant (avatar et jauge, section 2), propose-y aussi en quelques phrases la manière de faire évoluer ce composant.

## 6. Grille d'évaluation (chaque critère sur 5)

1. **16 px** : reconnaissable dans un onglet de navigateur.
2. **Singularité** : ne ressemble ni à une icône météo, voyage ou banque générique, ni à un logo connu.
3. **Sens** : on y lit la fenêtre, l'horizon, la progression ou le « cap ».
4. **Une couleur** : fonctionne en monochrome, en positif et en négatif.
5. **Cohérence** : avec l'identité « Ligne d'horizon » et le hublot vivant.
6. **Construction** : dessinable en 6 formes SVG au plus.
7. **Ton** : calme et rassurant, jamais agressif ni enfantin.

## 7. Brief type pour le sous-agent image (en anglais)

Adapte `{CONCEPT}` à chaque graine et garde tout le reste :

```text
Flat vector logo mark for "Hublot", a calm career companion app (job applications,
spoken interview practice, career memory). Concept: {CONCEPT}.
Geometric construction from a few simple shapes (circles, straight lines, arcs),
bold and readable at 16 px, generous negative space, perfectly centered,
square 1:1 canvas, plain flat background #F4F7F7.
Exact solid colors only: ink #10293A, deep sea blue #1B5E7B, pale sky #E4EEF1,
warm sun yellow #FFC933 used sparingly as the single warm accent.
Style: modern, quiet, precise, trustworthy; Swiss-style restraint.
No text, no letters (unless the concept is a letterform), no gradient, no shadow,
no 3D, no texture, no glossy effect, no mockup, no watermark.
Avoid nautical clichés: no anchor, no rope, no ship wheel, no compass rose,
no lighthouse, no seagull, no wave pattern, no porthole bolts or rivets.
```

Exemples de `{CONCEPT}` :

- A1 : `a round window with a horizon line that extends beyond the circular frame on the right side, half-risen sun`
- A2 : `a circle containing two vertical strokes joined by a horizon line, forming a subtle letter H that still reads as a landscape at sunrise`
- A3 : `a vertical stadium-shaped airplane window with a horizon line and a small rising sun`
- B1 : `three ascending concentric arcs like three stages of a sunrise, the highest one in yellow`
- B2 : `a single rounded frame through which several overlapping layers are visible, suggesting one window onto many opportunities`
- B3 : `the lowercase wordmark "hublot" in a refined serif where the letter "o" is a round window with a horizon line` (cette graine seule autorise des lettres)

## 8. Ce que tu ne fais pas

- Ne change pas la palette ou les typographies sans mon accord.
- N'imite aucun logo existant, n'utilise aucune ressource sous licence restrictive : tout doit être original.
- Ne livre pas de SVG produit par vectorisation automatique d'une image.

---

## Après Antigravity : intégrer le logo dans le dépôt

Cette partie ne se colle pas dans Antigravity. Elle sert à intégrer les fichiers rendus, à la main ou en la confiant à Claude Code, dans le respect de l'organisation du dépôt :

- une Issue « Design : nouveau logo » avec sa checklist ;
- une branche dédiée ;
- des commits Conventional Commits avec un corps *What / Why / How to test* ;
- une PR qui ferme l'Issue, avec avant/après, fusionnée par un humain.

Étapes :

1. Copiez `logo.svg` sur `assets/logo.svg`, la source unique. Rangez les autres fichiers dans `assets/` (`logo-mono.svg`, `logo-on-dark.svg`, `logo-wordmark.svg`) et la note de conception dans `docs/`.
2. Lancez `cd frontend && npm run build:logo`. Cela régénère :
   - `assets/logo.png` ;
   - `frontend/public/logo.svg` et `favicon.svg` ;
   - `frontend/public/favicon-32.png` et `apple-touch-icon.png`.
3. Recopiez le dessin dans `LogoMark` (`frontend/src/components/Logo.tsx`), avec des variables CSS de repli : `var(--sky, #e4eef1)`, `var(--cire, #ffc933)`, `var(--sea, #1b5e7b)`, `var(--ink, #10293a)`.
4. Adaptez le sélecteur `.markOnDark circle:last-child` de `Logo.module.css` à l'élément qui passe en clair sur fond sombre.
5. Mettez à jour la section « Le logo » de `frontend/DESIGN.md`. Si la note de conception propose de faire évoluer le hublot vivant (`frontend/src/components/Porthole.tsx`), traitez-le dans une Issue à part.
6. Vérifiez :
   - `cd frontend && npm run lint && npm run typecheck && npm test && npm run build` ;
   - `npm run e2e`, qui régénère les captures `assets/screenshot-*.png` avec le nouveau logo.
