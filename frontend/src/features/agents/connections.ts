/**
 * Relier un agent connu : ce que chacun permet d'ouvrir d'un clic, et ce qu'il faut lui
 * donner. Vérifié dans leurs aides en décembre 2026 :
 * - Claude ouvre sa fenêtre d'ajout déjà remplie
 *   (claude.com/docs/connectors/building/directory-vs-custom) ;
 * - ChatGPT n'a pas de lien de ce genre : on ouvre la page où l'ajouter
 *   (developers.openai.com/api/docs/guides/custom-mcp-server) ;
 * - Muse se règle dans une conversation, avec une clé
 *   (meta.com/help/artificial-intelligence/1687253048996149).
 */
import type { Agent } from '../../api/types';

export const CHATGPT_PLUGINS_URL = 'https://chatgpt.com/plugins';
export const MUSE = 'Muse';

/** Ouvre la fenêtre d'ajout de Claude, avec le nom et l'adresse de ce Hublot. */
export function addToClaudeUrl(serverUrl: string): string {
  const url = new URL('https://claude.ai/customize/connectors');
  url.searchParams.set('modal', 'add-custom-connector');
  url.searchParams.set('connectorName', 'Hublot');
  url.searchParams.set('connectorUrl', serverUrl);
  return url.href;
}

/** Ce qu'on envoie à Muse. La clé n'y est pas : elle va dans son champ sécurisé. */
export function museMessage(serverUrl: string): string {
  return `Crée un connecteur personnalisé nommé Hublot pour le serveur MCP ${serverUrl} (il s'ouvre avec une clé : demande-la-moi dans ton champ sécurisé).`;
}

/**
 * Vrai si un agent peut joindre ce Hublot depuis Internet. Un Hublot lancé sur son
 * ordinateur ou son réseau n'est joignable que par un agent qui y tourne aussi.
 */
export function isOnline(serverUrl: string): boolean {
  const { protocol, hostname } = new URL(serverUrl);
  const isPrivate =
    /^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|\[)/.test(hostname) ||
    /\.(local|localhost|lan|home\.arpa)$/.test(hostname) ||
    !hostname.includes('.');
  return protocol === 'https:' && !isPrivate;
}

/** Sites où Hublot envoie son accord : c'est à eux qu'on reconnaît un agent, pas à son nom. */
const SITES = {
  claude: ['claude.ai', 'claude.com'],
  chatgpt: ['chatgpt.com', 'chat.openai.com'],
} as const;

/** Vrai si cet agent a déjà accès au compte. */
export function isConnected(agents: Agent[], who: keyof typeof SITES | 'muse'): boolean {
  return agents.some(({ host, name, revoked_at }) => {
    if (revoked_at) return false;
    if (who === 'muse') return host === null && name === MUSE;
    return SITES[who].some((site) => site === host);
  });
}
