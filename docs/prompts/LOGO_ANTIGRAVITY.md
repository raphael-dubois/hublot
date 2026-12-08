# Prompt Antigravity : refaire le logo de Hublot

**Mode d'emploi.** Ouvrez ce dépôt dans Antigravity, puis collez tout ce qui suit la ligne de séparation dans l'agent principal (Gemini 4 Carbon). Il lit les fichiers du dépôt et confie les images à un agent spécialisé en génération d'images. Ensuite, il vous présente des pistes et attend votre choix avant la version finale. Pour finir, il dessine le SVG et l'intègre au dépôt.

---

## Ta mission

Tu es directeur artistique et chef de projet de marque. Tu vas refaire le logo de **Hublot** en pilotant un **agent spécialisé en génération d'images** (le « sous-agent image »).

- Tu ne génères pas les explorations toi-même. Tu écris les briefs du sous-agent, tu tries ses images, puis tu me les présentes.
- Tu t'arrêtes aux points marqués **STOP** et tu attends ma réponse.
- Tu me parles en français. Les prompts du sous-agent sont en anglais.
- La version finale est un **SVG écrit à la main** à partir de la piste choisie. Les images du sous-agent servent de références, jamais de fichier final : pas de vectorisation automatique d'une image.

## 1. Lis d'abord ces fichiers

| Fichier | Pourquoi |
|---|---|
| `README.md` | ce qu'est Hublot, pour qui |
| `frontend/DESIGN.md` | la direction artistique « Ligne d'horizon » : couleurs, typographies, ce que nous refusons, le logo, le hublot vivant. **Il fait foi.** |
| `assets/logo.svg`, `assets/logo.png` | le logo actuel |
| `frontend/src/components/Logo.tsx`, `Logo.module.css` | le logo dans l'interface : pictogramme SVG intégré et nom « Hublot » en Spectral 600 |
| `frontend/src/components/Porthole.tsx` | le « hublot vivant » : avatar du recruteur pendant l'entretien et jauge des résultats, dessiné comme le logo |
| `frontend/scripts/build-logo.mjs` | l'export reproductible (PNG, favicons) à partir de `assets/logo.svg` |
| `assets/screenshot-*.png` | le logo en situation |

Résume-moi ce que tu as compris en dix lignes au plus, avec trois risques pour ce projet, puis passe à l'étape 2 sans attendre.

## 2. Le contexte

**Hublot** accompagne la vie professionnelle, quel que soit le contrat, en trois temps :

1. **Chercher** : suivre ses candidatures, l'IA analyse chaque offre.
2. **Décrocher** : s'entraîner à l'oral face à un recruteur IA qui parle et note.
3. **Évoluer** : garder la mémoire de ses réussites.

Slogan : *« Toutes vos opportunités, une seule fenêtre. »* Le public est fait d'étudiants, de personnes en recherche, en poste ou en reconversion, souvent **sous tension** avant un entretien. L'identité doit rassurer par sa clarté, jamais impressionner par sa décoration.

**Le logo actuel** : un anneau épais couleur Encre, un ciel clair, une mer bleue sous l'horizon et un soleil jaune à moitié levé. Le soleil levant dit « la suite de votre carrière ». Le même dessin, animé, incarne le recruteur pendant l'entretien. Ses limites probables, à vérifier :

- il ressemble à beaucoup d'icônes « coucher de soleil » (météo, voyage, banque) ;
- l'anneau très épais domine à 16 px ;
- il n'a pas de version une couleur ni de nom dessiné.

**Ce qui ne change pas** :

- le nom « Hublot » ;
- les valeurs : clair, calme, précis, rassurant ;
- la palette ci-dessous (propose-moi tout changement, ne l'impose pas) ;
- les typographies : **Spectral** pour la voix, donc le nom ; **Atkinson Hyperlegible Next** pour l'interface.

| Jeton | Hex | Rôle |
|---|---|---|
| Encre | `#10293A` | contours, texte |
| Large | `#1B5E7B` | la mer, les actions |
| Ciel | `#E4EEF1` | le ciel, les zones teintées |
| Écume | `#F4F7F7` | fond de l'application |
| Ciré | `#FFC933` | **la lumière** : le soleil, la seule couleur chaude, toujours rare |
| Nuit | `#0F2535` | fond de la salle d'entretien |
| Texte de nuit | `#E8F0F2` | texte sur fond nuit |

**Ce que nous refusons** (DESIGN.md) :

- les clichés marins : ancre, barre, cordage, gouvernail, rose des vents, phare, mouette, vagues stylisées, rivets de hublot, rayures de marinière, polices pochoir ;
- les dégradés décoratifs, les ombres, la 3D, les reflets, les mascottes, le style « kit SaaS » ;
- du texte dans le pictogramme (le nom est à part).

## 3. Les deux familles de pistes

Explore **les deux familles** : je choisirai.

**A. Faire évoluer le hublot.** On garde l'idée fenêtre ronde, horizon et soleil, mais on cherche un dessin à nous. Graines de départ, à enrichir :

- **A1 L'horizon qui dépasse** : la ligne d'horizon sort du cadre d'un côté. Votre trajectoire dépasse la fenêtre.
- **A2 Le H du hublot** : deux montants dans le cercle et l'horizon comme barre, un monogramme qui reste un paysage.
- **A3 Le hublot d'avion** : une fenêtre en forme de stade vertical (la forme des boutons de l'interface, DESIGN.md section 4), avec horizon et soleil.

**B. Pistes libres**, mêmes valeurs et même palette :

- **B1 Les trois temps** : trois arcs ou paliers montants, comme trois étapes d'un lever de soleil (chercher, décrocher, évoluer).
- **B2 Une seule fenêtre** : un cadre unique à travers lequel on devine plusieurs plans (candidatures, entretiens, réussites).
- **B3 Le mot d'abord** : un logotype « hublot » dont le « o » est la fenêtre, et un pictogramme tiré de ce « o ».

Tu peux remplacer une graine par une meilleure idée, en expliquant pourquoi.

## 4. Les étapes

### Étape 1 : exploration

Pour chacune des six graines, demande au sous-agent **4 variantes**, puis garde les **2 meilleures**. Présente-moi ensuite une planche de 12 propositions. Pour chacune, donne :

- le nom et l'idée en une phrase ;
- l'image en grand, puis réduite à **32 px** et **16 px** (simule un onglet de navigateur), sur fond Écume `#F4F7F7` et sur fond Nuit `#0F2535` ;
- les notes de la grille de l'étape 5, et le principal risque.

Classe les 12 propositions et donne ta recommandation.

**STOP** : j'en choisis une ou deux, avec mes remarques.

### Étape 2 : affinage

Au plus deux tours sur la ou les pistes retenues : proportions, épaisseurs, position du soleil, rapport au nom. À chaque tour, montre-moi les mêmes tailles et les mêmes fonds.

**STOP** : je valide la version finale.

### Étape 3 : livrables et intégration au dépôt

1. **`assets/logo.svg`**, la source unique, écrite à la main et remplacée :
   - `viewBox="0 0 512 512"` ;
   - au plus 6 formes simples (`circle`, `rect`, `path`), coordonnées entières ou en demi-unités ;
   - uniquement les couleurs de la palette ;
   - ni dégradé, ni filtre, ni texte, ni image intégrée ;
   - garde `role="img"` et le `<title>`.
2. **`assets/logo-mono.svg`** : version une couleur en `currentColor`, lisible en positif et en négatif.
3. **`assets/logo-wordmark.svg`** : pictogramme et nom « Hublot ». Le nom est vectorisé, ou composé en Spectral 600 comme dans `Logo.module.css`.
4. Lance `cd frontend && npm run build:logo` : cela régénère `assets/logo.png`, `public/logo.svg`, `public/favicon.svg`, `public/favicon-32.png` et `public/apple-touch-icon.png`.
5. Mets à jour `LogoMark` dans **`frontend/src/components/Logo.tsx`** avec le même dessin :
   - couleurs par variables CSS avec repli : `var(--sky, #e4eef1)`, `var(--cire, #ffc933)`, `var(--sea, #1b5e7b)`, `var(--ink, #10293a)` ;
   - **ni `id`, ni masque, ni `clipPath`** : plusieurs logos coexistent sur une page ;
   - sur fond sombre, `Logo.module.css` recolore l'anneau avec `.markOnDark circle:last-child` : adapte ce sélecteur si la structure change.
6. Mets à jour la section « Le logo » de **`frontend/DESIGN.md`** : description et raisons du choix.
7. Si le nouveau logo ne ressemble plus au hublot vivant (`Porthole.tsx` : avatar et jauge), **propose-moi** l'adaptation, mais ne la code pas sans mon accord.
8. Vérifie :
   - `cd frontend && npm run lint && npm run typecheck && npm test && npm run build` ;
   - `npm run e2e`, qui régénère les captures `assets/screenshot-*.png` avec le nouveau logo.
9. Suis l'organisation du dépôt (README, « Organisation GitHub ») :
   - une Issue « Design : nouveau logo » avec sa checklist ;
   - une branche dédiée ;
   - des commits Conventional Commits en anglais, avec un corps *What / Why / How to test* ;
   - une PR qui ferme l'Issue (`Closes #n`), avec avant/après.
   Tu ne fusionnes jamais toi-même.

## 5. Grille d'évaluation (chaque critère sur 5)

1. **16 px** : reconnaissable dans un onglet de navigateur.
2. **Singularité** : ne ressemble ni à une icône météo, voyage ou banque générique, ni à un logo connu.
3. **Sens** : on y lit la fenêtre, l'horizon, la progression ou le « cap ».
4. **Une couleur** : fonctionne en monochrome, en positif et en négatif.
5. **Cohérence** : avec DESIGN.md et le hublot vivant.
6. **Construction** : dessinable en 6 formes SVG au plus.
7. **Ton** : calme et rassurant, jamais agressif ni enfantin.

## 6. Brief type pour le sous-agent image (en anglais)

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

## 7. Ce que tu ne fais pas

- Ne modifie aucun fichier hors de ceux de l'étape 3.
- Ne change pas la palette ou les typographies sans mon accord.
- N'imite aucun logo existant, n'utilise aucune ressource sous licence restrictive : tout doit être original.
- Ne pousse rien sur `main` et ne fusionne aucune PR.
