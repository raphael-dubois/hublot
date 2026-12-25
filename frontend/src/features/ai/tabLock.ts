/**
 * Un seul onglet à la fois fait travailler l'IA automatique : deux onglets
 * ouverts liraient sinon chaque annonce deux fois.
 */
const NAME = 'hublot.reading';
/** Plus long que la lecture la plus lente, pause comprise. */
const LEASE_MS = 4 * 60_000;
const RETRY_MS = 1_000;

/** Attend `ms`, ou moins si le signal est interrompu. */
export function wait(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) return resolve();
    const done = () => {
      clearTimeout(timer);
      signal.removeEventListener('abort', done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal.addEventListener('abort', done);
  });
}

/**
 * Exécute `task` quand aucun autre onglet ne travaille. Renvoie `undefined` si
 * le signal est interrompu pendant l'attente.
 */
export async function onlyOneTab<T>(
  signal: AbortSignal,
  task: () => Promise<T>,
): Promise<T | undefined> {
  if ('locks' in navigator) {
    try {
      return await navigator.locks.request(NAME, { signal }, task);
    } catch (error) {
      if (signal.aborted) return undefined;
      throw error;
    }
  }
  // Repli (navigateur ancien, ou page servie sans HTTPS) : un jeton daté dans le
  // stockage que les onglets partagent. Un onglet fermé le laisse expirer.
  const me = Math.random().toString(36).slice(2);
  while (!claim(me)) {
    await wait(RETRY_MS, signal);
    if (signal.aborted) return undefined;
  }
  try {
    return await task();
  } finally {
    release(me);
  }
}

function claim(me: string): boolean {
  try {
    const [owner, until] = (localStorage.getItem(NAME) ?? '').split(' ');
    if (owner && Number(until) > Date.now()) return false;
    localStorage.setItem(NAME, `${me} ${Date.now() + LEASE_MS}`);
    return true;
  } catch {
    // Pas de stockage partagé : mieux vaut lire deux fois que jamais.
    return true;
  }
}

function release(me: string): void {
  try {
    if (localStorage.getItem(NAME)?.startsWith(`${me} `)) localStorage.removeItem(NAME);
  } catch {
    // Rien à rendre.
  }
}
