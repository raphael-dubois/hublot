#!/usr/bin/env bash
# .github/scripts/gitops-release.sh <tag> [source_ref]
#
# Publie une version sur la branche GitOps `production`, suivie par Portainer :
# un nouveau commit y reprend l'arbre de <source_ref> (par défaut HEAD) et fige
# dans deploy/docker-compose.yml le tag d'image `${HUBLOT_TAG:-<tag>}` à la
# place de `${HUBLOT_TAG:-latest}`.
#
# - Fast-forward strict : le commit a pour parents l'ancien `production` et
#   <source_ref>. Jamais de --force, qui bloquerait le cache Git de Portainer.
# - Idempotent : si `production` contient déjà exactement cet arbre, rien n'est
#   poussé.
# - Aucune boucle : un push fait avec GITHUB_TOKEN ne déclenche aucun workflow,
#   et aucun workflow n'écoute la branche `production`.
#
# Variable facultative : REMOTE (défaut : origin), utile pour les essais locaux.
set -euo pipefail

tag="${1:?usage: gitops-release.sh <tag> [source_ref]}"
source_ref="${2:-HEAD}"
remote="${REMOTE:-origin}"
compose=deploy/docker-compose.yml

if [[ ! "$tag" =~ ^(latest|sha-[0-9a-f]{7})$ ]]; then
  echo "::error::Tag invalide : $tag (attendu : latest ou sha-xxxxxxx)" >&2
  exit 1
fi

source_sha="$(git rev-parse --verify "${source_ref}^{commit}")"

# Index temporaire : l'arbre de <source_ref>, avec le tag figé dans le compose.
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
export GIT_INDEX_FILE="$work/index"
git read-tree "$source_sha"

# shellcheck disable=SC2016 # `${HUBLOT_TAG:-...}` est du texte, pas du shell.
git show "${source_sha}:${compose}" \
  | sed -E 's/\$\{HUBLOT_TAG:-latest\}/${HUBLOT_TAG:-'"${tag}"'}/g' > "$work/compose.yml"
if ! grep -Fq "\${HUBLOT_TAG:-${tag}}" "$work/compose.yml"; then
  echo "::error::Impossible de figer le tag ${tag} dans ${compose}" >&2
  exit 1
fi

blob="$(git hash-object -w "$work/compose.yml")"
mode="$(git ls-tree "$source_sha" -- "$compose" | cut -d' ' -f1)"
git update-index --cacheinfo "${mode},${blob},${compose}"
tree="$(git write-tree)"

parents=()
if git ls-remote --exit-code --heads "$remote" production >/dev/null 2>&1; then
  git fetch --quiet "$remote" "+refs/heads/production:refs/remotes/${remote}/production"
  previous="$(git rev-parse "refs/remotes/${remote}/production")"
  if [ "$(git rev-parse "${previous}^{tree}")" = "$tree" ]; then
    echo "La branche production est déjà sur ${tag} (${source_sha::7}) : rien à publier."
    exit 0
  fi
  parents+=(-p "$previous")
fi
# <source_ref> devient second parent, sauf s'il est déjà dans l'historique
# (retour arrière ou republication) : l'historique de main reste lisible.
if [ "${#parents[@]}" -eq 0 ] || ! git merge-base --is-ancestor "$source_sha" "$previous"; then
  parents+=(-p "$source_sha")
fi

# En CI, le commit est signé du bot ; sur un poste, de l'identité Git locale.
if [ "${GITHUB_ACTIONS:-}" = true ]; then
  export GIT_AUTHOR_NAME="github-actions[bot]" GIT_COMMITTER_NAME="github-actions[bot]"
  export GIT_AUTHOR_EMAIL="41898282+github-actions[bot]@users.noreply.github.com"
  export GIT_COMMITTER_EMAIL="$GIT_AUTHOR_EMAIL"
fi
commit="$(git commit-tree "$tree" "${parents[@]}" \
  -m "chore(deploy): release ${tag}" \
  -m "Source : ${source_sha}")"

# Sans --force : refusé par GitHub si production a bougé entre-temps.
git push "$remote" "${commit}:refs/heads/production"
echo "Branche production avancée en fast-forward : ${tag} (commit ${commit::7}, source ${source_sha::7})"
