/**
 * Petites préférences de l'assistant gardées dans le navigateur : la colonne
 * repliée ou non, et la conversation ouverte en dernier. Un stockage
 * inaccessible (navigation privée stricte) n'empêche rien : on oublie.
 */

const DOCK_KEY = 'hublot.assistant.docked';
const CONVERSATION_KEY = 'hublot.assistant.conversation';

function read(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string | null): void {
  try {
    if (value === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, value);
  } catch {
    // Préférence perdue : sans conséquence.
  }
}

/** La colonne est ouverte par défaut sur grand écran. */
export function readDocked(): boolean {
  return read(DOCK_KEY) !== 'false';
}

export function writeDocked(open: boolean): void {
  write(DOCK_KEY, open ? 'true' : 'false');
}

export function readConversationId(): string | null {
  return read(CONVERSATION_KEY);
}

export function writeConversationId(id: string | null): void {
  write(CONVERSATION_KEY, id);
}
