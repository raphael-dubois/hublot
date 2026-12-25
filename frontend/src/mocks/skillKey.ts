/**
 * Clé d'une compétence, identique à celle du backend (`hublot-core`,
 * `domain/skill.rs`) : minuscules, sans accent ni ponctuation, synonymes
 * courants réunis. Réservé au backend simulé : l'interface reçoit les clés de
 * l'API et ne les calcule jamais.
 */
const ALIASES: Record<string, string> = {
  k8s: 'kubernetes',
  postgres: 'postgresql',
  js: 'javascript',
  ts: 'typescript',
  golang: 'go',
  node: 'nodejs',
  reactjs: 'react',
  vuejs: 'vue',
  gcp: 'google-cloud',
  'google-cloud-platform': 'google-cloud',
  rest: 'api-rest',
  'rest-api': 'api-rest',
  cicd: 'ci-cd',
  'microsoft-excel': 'excel',
  powerbi: 'power-bi',
  english: 'anglais',
  'gestion-de-projets': 'gestion-de-projet',
};

export function skillKey(name: string): string {
  const trimmed = name.trim();
  const main = trimmed.indexOf('(') > 0 ? trimmed.slice(0, trimmed.indexOf('(')) : trimmed;
  const key = main
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{Mn}/gu, '')
    .replace(/œ/g, 'oe')
    .replace(/æ/g, 'ae')
    .replace(/\+/g, 'plus')
    .replace(/#/g, 'sharp')
    .replace(/(^|[^\p{L}\p{N}])\./gu, '$1dot')
    .replace(/\./g, '')
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-|-$/g, '');
  return ALIASES[key] ?? (key || trimmed.toLowerCase());
}
