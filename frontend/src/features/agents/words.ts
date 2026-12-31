/** Les mots laissés par les agents, rangés par sujet : une offre ou une candidature. */
import type { AgentWord } from '../../api/types';
import { listFr } from '../../lib/typography';

/** Sur une candidature, un mot d'il y a plus longtemps ne dit plus rien d'utile. */
const FRESH_DAYS = 30;
const DAY_MS = 86_400_000;

/** Deux agents peuvent parler de la même offre : elle n'apparaît alors qu'une fois. */
export interface Subject {
  /** Identifiant de l'offre ou de la candidature. */
  id: string;
  isOffer: boolean;
  jobTitle: string;
  company: string;
  words: AgentWord[];
}

/** Dans l'ordre des mots : le sujet du plus récent d'abord. */
export function subjectsOf(words: readonly AgentWord[]): Subject[] {
  const subjects = new Map<string, Subject>();
  for (const word of words) {
    const id = word.offer_id ?? word.application_id ?? word.id;
    const known = subjects.get(id);
    if (known) known.words.push(word);
    else
      subjects.set(id, {
        id,
        isOffer: word.offer_id !== null,
        jobTitle: word.job_title,
        company: word.company,
        words: [word],
      });
  }
  return [...subjects.values()];
}

/** Les raisons des agents, par offre gardée. */
export function wordsByOffer(words: readonly AgentWord[]): ReadonlyMap<string, AgentWord[]> {
  return new Map(
    subjectsOf(words)
      .filter(({ isOffer }) => isOffer)
      .map((subject) => [subject.id, subject.words]),
  );
}

/** Ce qui vaut encore d'être montré sur cette candidature. */
export function wordsOnApplication(
  words: readonly AgentWord[],
  applicationId: string,
  now: number = Date.now(),
): AgentWord[] {
  return words.filter(
    ({ application_id, created_at }) =>
      application_id === applicationId && now - Date.parse(created_at) < FRESH_DAYS * DAY_MS,
  );
}

/** Le nom de chaque agent, une seule fois. */
export function authorsOf(words: readonly Pick<AgentWord, 'agent_id' | 'agent_name'>[]): string[] {
  return [...new Map(words.map((word) => [word.agent_id, word.agent_name])).values()];
}

/** « Claude et ChatGPT ». */
export function authorsText(words: readonly AgentWord[]): string {
  return listFr(authorsOf(words));
}
