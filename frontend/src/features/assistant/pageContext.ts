/**
 * La page ouverte, telle que Hublot la lit pour répondre : son type, l'objet
 * qu'elle montre (une candidature, deux annonces comparées, les résultats d'un
 * entretien) et le nom affiché dans la bande « Hublot AI voit cette page ».
 */
import type { AssistantPage, AssistantPageRef } from '../../api/types';

export interface AssistantPageContext {
  ref: AssistantPageRef;
  /** Nom de la page, tel que la navigation l'écrit. */
  label: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const LABELS: Record<AssistantPage, string> = {
  dashboard: "Aujourd'hui",
  offers: 'Offres',
  applications: 'Candidatures',
  application: 'cette candidature',
  comparison: 'la comparaison de ces annonces',
  journal: 'Journal de bord',
  memory: 'Mémoire de carrière',
  skills: 'Compétences',
  interviews: 'Entretiens',
  interview_results: 'les résultats de cet entretien',
  settings: 'Paramètres',
  other: 'Hublot',
};

/** Un identifiant qui n'en est pas un ne part pas : Hublot lit la page sans son objet. */
const isId = (id: string | null | undefined): id is string => Boolean(id && UUID.test(id));

function context(kind: AssistantPage, id?: string): AssistantPageContext {
  return { ref: isId(id) ? { kind, id } : { kind }, label: LABELS[kind] };
}

/** Les deux annonces comparées sont dans l'adresse (`?first=…&second=…`). */
function comparisonContext(search: string): AssistantPageContext {
  const params = new URLSearchParams(search);
  const [id, second_id] = [params.get('first'), params.get('second')];
  const page = context('comparison');
  return isId(id) && isId(second_id) ? { ...page, ref: { ...page.ref, id, second_id } } : page;
}

/** Page de l'application correspondant à une adresse (`/app/...`). */
export function pageContextFor(pathname: string, search = ''): AssistantPageContext {
  const parts = pathname.replace(/\/+$/, '').split('/').filter(Boolean);
  if (parts[0] !== 'app') return context('other');
  const [, section, id, sub] = parts;
  switch (section) {
    case undefined:
      return context('dashboard');
    case 'offers':
      return context('offers');
    case 'applications':
      if (id === 'compare') return comparisonContext(search);
      return id ? context('application', id) : context('applications');
    case 'journal':
      return context('journal');
    case 'memory':
      return context('memory');
    case 'skills':
      return context('skills');
    case 'interviews':
      if (id && sub === 'results') return context('interview_results', id);
      return context('interviews');
    case 'settings':
      return context('settings');
    default:
      return context('other');
  }
}

/** Questions proposées pour lancer une conversation, selon la page. */
export function suggestionsFor(kind: AssistantPage): string[] {
  switch (kind) {
    case 'dashboard':
      return ["Par quoi commencer aujourd'hui ?", 'Quelles relances faire cette semaine ?'];
    case 'offers':
      return ["Quelles offres lire d'abord ?", 'Quel autre intitulé chercher ?'];
    case 'applications':
      return ['Quelles candidatures relancer ?', 'Où en est ma recherche ?'];
    case 'application':
      return ['Comment me préparer pour ce poste ?', 'Comment relancer pour ce poste ?'];
    case 'comparison':
      return ['Laquelle me correspond le mieux ?', 'Que demander avant de choisir ?'];
    case 'skills':
      return ["Quelle compétence travailler d'abord ?", 'Comment prouver une compétence ?'];
    case 'journal':
      return ["Qu'est-ce qui fait une note utile ?", 'Quelles réussites mettre en avant ?'];
    case 'memory':
      return ['Quelle réalisation renforcer ?', 'Comment raconter une réussite en entretien ?'];
    case 'interviews':
      return ["Quel entretien préparer d'abord ?", 'Comment me présenter en deux minutes ?'];
    case 'interview_results':
      return ['Que retravailler en priorité ?', 'Comment améliorer ma réponse la plus faible ?'];
    default:
      return ["Comment Hublot peut-il m'aider ?", 'Par quoi commencer dans Hublot ?'];
  }
}
