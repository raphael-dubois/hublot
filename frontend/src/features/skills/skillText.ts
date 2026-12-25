/**
 * Phrases du suivi des compétences : combien d'annonces en demandent une, d'où
 * vient son statut. Fonctions pures, pour garder les écrans courts.
 */
import type { Skill } from '../../api/types';
import { formatRelativeDay } from '../../lib/dates';

/** Adresse de la fiche d'une compétence. */
export function skillPath(key: string): string {
  return `/app/skills?skill=${encodeURIComponent(key)}`;
}

/** Adresse qui prépare une simulation sur une compétence, désignée par son nom. */
export function practicePath(name: string): string {
  return `/app/interviews?skill=${encodeURIComponent(name)}`;
}

/**
 * La dernière note en simulation, « Dernière note, hier », puis les autres :
 * « 3 entraînements, 78 au mieux ».
 */
export function practiceSummary(
  { count, last_score, best_score, last_at }: NonNullable<Skill['practice']>,
  now?: Date,
): { last: string; past?: string } {
  const when = formatRelativeDay(last_at, now);
  if (count === 1) return { last: `Première note, ${when}` };
  const past = `${count} entraînements`;
  if (last_score >= best_score) return { last: `Votre meilleure note, ${when}`, past };
  return { last: `Dernière note, ${when}`, past: `${past}, ${best_score} au mieux` };
}

/** « 3 de vos 5 annonces la demandent, 2 l'exigent. » */
export function demandSentence({ offers }: Skill, offersAnalyzed: number): string {
  const { total, required } = offers;
  if (total === 0) return "Vous l'avez ajoutée vous-même.";
  // Une annonce modifiée compte encore dans la demande le temps d'être relue.
  const analyzed = Math.max(offersAnalyzed, total);
  let who = `${total} de vos ${analyzed} annonces`;
  if (analyzed === 1) who = 'Votre annonce';
  else if (total === 1) who = `Une de vos ${analyzed} annonces`;
  else if (total === analyzed) who = 'Toutes vos annonces';
  const many = total > 1;
  if (required === total) return `${who} l'exige${many ? 'nt' : ''}.`;
  if (required === 0) return `${who} la cite${many ? 'nt' : ''} comme un plus.`;
  return `${who} la demandent, ${required === 1 ? "une l'exige" : `${required} l'exigent`}.`;
}

/** Version courte, pour une ligne de liste : « 3 annonces, 2 l'exigent ». */
export function shortDemand({ offers }: Skill): string {
  const { total, required } = offers;
  if (total === 0) return 'Ajoutée par vous';
  const count = `${total} annonce${total > 1 ? 's' : ''}`;
  if (required === total) return `${count} l'exige${total > 1 ? 'nt' : ''}`;
  if (required === 0) return `${count}, un plus`;
  return `${count}, ${required === 1 ? "une l'exige" : `${required} l'exigent`}`;
}

/** « 2 étapes sur 5 », ou `null` sans plan. */
export function planProgress({ plan }: Skill): string | null {
  if (!plan) return null;
  const done = plan.steps.filter((step) => step.done).length;
  return `${done} étape${done > 1 ? 's' : ''} sur ${plan.steps.length}`;
}

/** D'où vient le statut affiché. */
export function statusOrigin(skill: Skill): string {
  if (skill.tracked) return 'Vous avez choisi ce statut.';
  if (skill.status === 'to_learn') return 'Vos annonces la demandent, rien ne la prouve encore.';
  if (skill.in_profile) return 'Elle est dans votre profil.';
  if (skill.stories > 0)
    return `${skill.stories} réalisation${skill.stories > 1 ? 's la citent' : ' la cite'}.`;
  return "L'analyse de vos annonces la trouve dans votre parcours.";
}

/**
 * Vrai si la compétence n'existe que parce que la personne l'a ajoutée : revenir
 * à l'automatique la retire du suivi.
 */
export function isOnlyMine(skill: Skill): boolean {
  return skill.tracked && !skill.in_profile && skill.offers.total === 0 && skill.stories === 0;
}
