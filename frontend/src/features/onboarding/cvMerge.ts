/**
 * Complète le formulaire du profil avec ce que dit un CV. Ce que la personne a
 * saisi reste tel quel : les champs vides sont remplis, et les listes gagnent
 * seulement ce qui leur manque.
 */
import type { ProfileDraft } from '../../api/types';
import {
  type OnboardingValues,
  PROFILE_LIMITS,
  toEducationFields,
  toExperienceFields,
  toJobFields,
} from './schema';

type ExperienceFields = OnboardingValues['experiences'][number];
type EducationFields = OnboardingValues['education'][number];

/** Nombre d'éléments ajoutés au formulaire. */
export interface CvAdditions {
  experiences: number;
  education: number;
  skills: number;
  /** Champs simples : poste visé, niveau, lieu, présentation, emploi actuel. */
  fields: number;
}

/** Vrai si l'IA n'a rien trouvé : le fichier n'est sans doute pas un CV. */
export function isEmptyDraft(draft: ProfileDraft): boolean {
  return Object.values(draft).every((value) =>
    Array.isArray(value) ? value.length === 0 : value === null,
  );
}

/** Même texte, aux accents, majuscules, apostrophes et espaces près. */
function sameText(a: string, b: string): boolean {
  const plain = (text: string) =>
    text
      .normalize('NFD')
      .replace(/\p{Mn}/gu, '')
      .replace(/’/g, "'")
      .replace(/\s+/g, ' ')
      .trim()
      .toLowerCase();
  return plain(a) === plain(b);
}

/** Deux dates vont ensemble si elles sont égales, ou si l'une manque. */
const compatible = (a: string, b: string) => !a || !b || a === b;

function sameExperience(a: ExperienceFields, b: ExperienceFields): boolean {
  if (!sameText(a.company, b.company)) return false;
  // Un seul poste commence un mois donné dans une entreprise, même si son
  // intitulé est écrit autrement.
  if (a.company && a.start_date && a.start_date === b.start_date) return true;
  return sameText(a.title, b.title) && compatible(a.start_date, b.start_date);
}

function sameEducation(a: EducationFields, b: EducationFields): boolean {
  if (!sameText(a.degree, b.degree)) return false;
  // L'année de fin tranche. Quand elle manque, celle de début la remplace.
  return a.year && b.year ? a.year === b.year : compatible(a.start_year, b.start_year);
}

/** `kept`, suivi de ce que `found` a de nouveau, dans la limite du profil. */
function addMissing<T>(kept: T[], found: T[], isSame: (a: T, b: T) => boolean): T[] {
  const missing = found.filter((item) => !kept.some((other) => isSame(item, other)));
  return [...kept, ...missing].slice(0, PROFILE_LIMITS.maxItems);
}

/** Le formulaire complété, et le compte de ce qui lui a été ajouté. */
export function mergeCv(
  current: OnboardingValues,
  draft: ProfileDraft,
): { values: OnboardingValues; added: CvAdditions } {
  // Une ligne ajoutée puis laissée vide n'est pas une saisie.
  const experiences = current.experiences.filter((e) => e.title || e.company || e.description);
  const education = current.education.filter((e) => e.degree || e.school);

  let fields = 0;
  const fill = <T extends string>(value: T, found: T | null): T => {
    if (value.trim() || !found) return value;
    fields += 1;
    return found;
  };
  const values: OnboardingValues = {
    ...current,
    target_role: fill(current.target_role, draft.target_role),
    experience_level: fill(current.experience_level, draft.experience_level),
    location: fill(current.location, draft.location),
    summary: fill(current.summary, draft.summary),
    experiences: addMissing(experiences, draft.experiences.map(toExperienceFields), sameExperience),
    education: addMissing(education, draft.education.map(toEducationFields), sameEducation),
    skills: addMissing(current.skills, draft.skills, sameText),
  };
  if (draft.current_job && Object.values(current.current_job).every((value) => !value)) {
    values.current_job = toJobFields(draft.current_job);
    // Le formulaire ne montre cet emploi qu'à une personne en poste.
    if (current.situation === 'employed') fields += 1;
  }
  return {
    values,
    added: {
      experiences: values.experiences.length - experiences.length,
      education: values.education.length - education.length,
      skills: values.skills.length - current.skills.length,
      fields,
    },
  };
}

/** « 3 expériences », ou rien pour zéro. */
const count = (n: number, one: string, many: string) =>
  n === 0 ? '' : `${n} ${n === 1 ? one : many}`;

/** « 3 expériences, 1 formation et 8 compétences ajoutées. », ou `null` sans ajout. */
export function describeAdditions(added: CvAdditions): string | null {
  const { experiences, education, skills, fields } = added;
  const lists = [
    count(experiences, 'expérience', 'expériences'),
    count(education, 'formation', 'formations'),
    count(skills, 'compétence', 'compétences'),
  ].filter(Boolean);
  const others = lists.length
    ? count(fields, 'autre information', 'autres informations')
    : count(fields, 'information', 'informations');
  const parts = [...lists, others].filter(Boolean);
  if (parts.length === 0) return null;
  // Tous ces noms sont féminins : l'accord ne dépend que du nombre.
  const total = experiences + education + skills + fields;
  return `${new Intl.ListFormat('fr').format(parts)} ${total === 1 ? 'ajoutée' : 'ajoutées'}.`;
}
