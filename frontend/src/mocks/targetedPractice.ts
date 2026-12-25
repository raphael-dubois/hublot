/**
 * Entraînement ciblé du backend simulé : quelle question vise quelle
 * compétence, les questions du mode démo et la note de chacune. Mêmes règles et
 * mêmes textes que `hublot-core` (`interview/mod.rs`, `ai/mock.rs`).
 */
import type { Evaluation, Language } from '../api/types';
import { skillKey } from './skillKey';

export const MAX_FOCUS_SKILLS = 3;

/** « K8s » et « Kubernetes » : une seule compétence, donc une seule note. */
export function uniqueSkills(names: string[]): string[] {
  const known = new Set<string>();
  return names.filter((name) => !known.has(skillKey(name)) && known.add(skillKey(name)));
}

/**
 * Place de la compétence visée par une question, ou `null` si la question reste
 * générale : l'accueil, puis une question sur quatre.
 */
export function focusOf(index: number, focusCount: number): number | null {
  if (focusCount === 0 || index % 4 === 0) return null;
  return (index - Math.floor(index / 4) - 1) % focusCount;
}

const QUESTIONS: Record<Language, ((skill: string) => string)[]> = {
  fr: [
    (s) =>
      `Parlons de la compétence ${s}. Racontez-moi une situation où elle vous a servi, et le résultat obtenu.`,
    (s) =>
      `À ce poste, à quoi vous servirait la compétence ${s} au quotidien ? Prenez un exemple concret.`,
    (s) =>
      `Sur la compétence ${s}, quelle difficulté avez-vous rencontrée, et comment l'avez-vous dépassée ?`,
    (s) =>
      `Si je vous confiais demain une mission qui demande la compétence ${s}, par quoi commenceriez-vous ?`,
    (s) =>
      `Comment vérifiez-vous la qualité de votre travail quand il repose sur la compétence ${s} ?`,
    (s) => `Comment expliqueriez-vous la compétence ${s} à une personne qui découvre le sujet ?`,
    (s) => `Qu'avez-vous appris récemment sur la compétence ${s}, et qu'en avez-vous fait ?`,
    (s) => `Quel progrès visez-vous sur la compétence ${s} dans les six prochains mois ?`,
  ],
  en: [
    (s) => `Let's talk about ${s}. Tell me about a time it helped you, and the result you got.`,
    (s) => `In this role, how would ${s} help you day to day? Give me a concrete example.`,
    (s) => `What difficulty have you met with ${s}, and how did you overcome it?`,
    (s) => `If I gave you a task that needs ${s} tomorrow, where would you start?`,
    (s) => `How do you check the quality of your work when it relies on ${s}?`,
    (s) => `How would you explain ${s} to someone who is new to it?`,
    (s) => `What have you learned recently about ${s}, and what did you do with it?`,
    (s) => `What progress are you aiming for with ${s} in the next six months?`,
  ],
};

/** Question sur une compétence visée, ou `null` si celle-ci est générale. */
export function focusQuestion(skills: string[], language: Language, index: number): string | null {
  const skill = skills[focusOf(index, skills.length) ?? -1];
  if (skill === undefined) return null;
  let asked = 0;
  for (let i = 1; i < index; i += 1) if (focusOf(i, skills.length) !== null) asked += 1;
  const bank = QUESTIONS[language];
  return bank[asked % bank.length]?.(skill) ?? null;
}

function comment(skill: string, score: number, language: Language): string {
  const [good, fair, weak] =
    language === 'fr'
      ? [
          `Vos exemples prouvent la compétence ${skill}. Gardez le plus parlant pour l'entretien.`,
          `Vos réponses montrent de bonnes bases sur la compétence ${skill}. Ajoutez un résultat chiffré.`,
          `Vos réponses restent générales sur la compétence ${skill}. Préparez une situation vécue : le problème, vos actions, le résultat.`,
        ]
      : [
          `Your examples prove your ${skill} skills. Keep the most telling one for the interview.`,
          `Your answers show a good grounding in ${skill}. Add a measurable result.`,
          `Your answers about ${skill} stay general. Prepare a real situation: the problem, your actions, the result.`,
        ];
  return score >= 70 ? good : score >= 55 ? fair : weak;
}

/**
 * Note chaque compétence sur les réponses aux questions qui la visaient. Sans
 * réponse de ce genre (entretien arrêté avant), la note est neutre.
 */
export function scoreSkills(
  skills: string[],
  language: Language,
  answers: { index: number; score: number }[],
): Evaluation['skills'] {
  return skills.map((name, position) => {
    const scores = answers
      .filter(({ index }) => focusOf(index, skills.length) === position)
      .map(({ score }) => score);
    if (scores.length === 0)
      return {
        name,
        score: 50,
        comment: "L'entretien ne l'a pas assez abordée pour la noter : note neutre de 50.",
      };
    const score = Math.floor(scores.reduce((a, b) => a + b, 0) / scores.length);
    return { name, score, comment: comment(name, score, language) };
  });
}
