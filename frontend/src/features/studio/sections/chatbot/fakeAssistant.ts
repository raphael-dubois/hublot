/**
 * Hublot factice, pour le Studio : des réponses écrites d'avance, choisies
 * par mots-clés. Aucun appel réseau.
 */
import { frenchSpacing } from '../../../../lib/typography';

const REPLIES: readonly (readonly [RegExp, string])[] = [
  [
    /entretien|commencer/i,
    "Commencez par l'entretien de jeudi chez Océane Logistique. Je vous propose trois questions pour vous échauffer, puis une simulation d'un quart d'heure dans la salle d'entretien.",
  ],
  [
    /relan/i,
    'Deux candidatures attendent une relance : Océane Logistique, envoyée il y a douze jours, et Atelier Nord. Voulez-vous que je prépare un message court et poli pour la première ?',
  ],
  [
    /réussite|journal|note/i,
    'Dans votre journal de bord, la note du 3 mars raconte comment vous avez réduit de moitié le temps de déploiement de votre équipe. Elle ferait une très bonne réponse au format STAR.',
  ],
];

const FALLBACK =
  "C'est noté. Je peux vous aider à préparer un entretien, à relancer une candidature ou à retrouver une réussite dans votre journal. Par où voulez-vous commencer ?";

/** La réponse factice à une question. */
export function fakeReply(question: string): string {
  return frenchSpacing(REPLIES.find(([pattern]) => pattern.test(question))?.[1] ?? FALLBACK);
}

/** Un échange d'exemple, pour les aperçus. */
export const SAMPLE_QUESTION = 'Comment relancer Océane Logistique sans insister ?';
export const SAMPLE_ANSWER = frenchSpacing(
  'Un message court suffit : rappelez le poste, ce que vous apportez en une phrase, puis proposez un échange de dix minutes cette semaine.',
);
