# Documents pour les agents IA

Ce dossier rassemble tout ce qui sert à **piloter des agents IA** sur Hublot : les plans de travail, les contrats qu'ils doivent respecter et les prompts prêts à coller. Chaque document est **autonome**. Un agent qui ne connaît pas le projet (Gemini CLI, Antigravity, Claude ou autre) doit pouvoir travailler en lisant seulement le fichier qu'on lui donne, puis les fichiers du dépôt que ce document cite.

| Fichier | Pour qui | Rôle |
|---|---|---|
| [`DEVOPS_PORTAINER.md`](DEVOPS_PORTAINER.md) | l'humain et les deux agents DevOps | plan des phases P6 à P9 : état du projet, ce qui reste à faire, méthode Agile et DevOps, déploiement GitOps par Portainer (dépôt et GHCR publics, Portainer local, logs `1m`), contrat de déploiement gelé, backlog par sprint, check-list humaine, vérifications, procédures et pièges |
| [`PROMPT_AGENT_A_OPS.md`](PROMPT_AGENT_A_OPS.md) | agent A « Ops / Infra » (compte `Sushi38`, branche `ops`) | prompt à coller pour démarrer l'agent A |
| [`PROMPT_AGENT_B_CI.md`](PROMPT_AGENT_B_CI.md) | agent B « CI / Qualité / Doc » (compte `raphael-dubois`, branche `ci`) | prompt à coller pour démarrer l'agent B |
| [`LOGO_ANTIGRAVITY.md`](LOGO_ANTIGRAVITY.md) | Antigravity (agent principal et sous-agent image) | prompt pour refaire le logo de Hublot, et intégration du résultat dans le dépôt |

## Comment s'en servir

1. Lisez d'abord le mode d'emploi en tête de `DEVOPS_PORTAINER.md`, puis faites les actions humaines de sa section 9.
2. Ouvrez **une session par agent**, chacune dans sa propre copie du dépôt (clone séparé ou `git worktree`), et collez le prompt correspondant.
3. Les agents posent leurs questions dans le chat et attendent la réponse. Ils ouvrent une Issue et une pull request par sprint, mais **ne fusionnent jamais** : la relecture et la fusion reviennent à l'humain.

## Règles du dossier

- Ces fichiers sont des **contrats** : les agents les lisent mais ne les modifient pas. Un agent qui trouve une erreur ouvre une Issue avec le label `contract`, et seul l'humain corrige.
- Aucun secret ici, ni dans les prompts : le dépôt est public, et les valeurs sensibles de production vivent uniquement sur le serveur (variables de la stack Portainer et fichier d'environnement du conteneur dédié `cloudflared`), jamais dans Git.
- Un nouveau prompt d'agent rejoint ce dossier, avec une ligne dans le tableau ci-dessus.
