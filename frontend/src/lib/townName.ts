/**
 * Nom de commune comparable, comme sur le serveur : ni accent, ni trait d'union, ni
 * apostrophe. « St Malo » vaut « Saint-Malo », et « Paris 11e », « Paris 11 ».
 */
export function plainTownName(name: string): string {
  return name
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/œ/g, 'oe')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\bst(e?)\b/g, 'saint$1')
    .replace(/\b(\d+)(?:er|e|eme)\b/g, '$1')
    .replace(/\b(?:arrondissement|cedex)\b/g, '')
    .replace(/ +/g, ' ')
    .trim();
}
