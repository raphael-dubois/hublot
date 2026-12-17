/**
 * Section « Entretien » du Studio : les animations de la salle d'entretien
 * (orbe du recruteur, réponses orales, transitions entre les questions).
 * À remplir dans ce fichier seulement ; elle est déjà enregistrée dans
 * `sections/index.ts`.
 */
import { Upcoming } from '../StudioSection';

export function InterviewSection() {
  return (
    <Upcoming>
      L'orbe du recruteur dans la salle d'entretien, sur fond Nuit : elle pose la question, vous
      écoute, réfléchit, puis passe à la suivante.
    </Upcoming>
  );
}
