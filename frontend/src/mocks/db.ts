/**
 * Base de données en mémoire du backend simulé (MSW).
 *
 * L'état est persisté dans `sessionStorage` : il survit aux rechargements de
 * l'onglet mais disparaît à sa fermeture, comme une session de démonstration.
 * Un compte de démonstration pré-rempli permet d'explorer l'application sans
 * rien saisir (voir `DEMO_ACCOUNT`).
 */
import type {
  Agent,
  AgentWord,
  AiProvider,
  AlertDevice,
  Application,
  ApplicationMessage,
  ApplicationSource,
  AssistantConversation,
  AssistantMessage,
  CareerStory,
  Evaluation,
  JobCriteria,
  JobOffer,
  JobOfferDetail,
  MockInterview,
  Note,
  Notification,
  OfferComparison,
  Profile,
  RealInterview,
  SavedFilter,
  SearchProposal,
  Skill,
  Turn,
  User,
  UserCertification,
} from '../api/types';
import { addDays, nowIso, todayIso } from './time';

export interface StoredUser extends User {
  password: string | null;
}

export interface StoredAi {
  provider: AiProvider;
  api_key: string | null;
  /** Absent d'un état enregistré plus ancien : l'IA automatique est activée. */
  auto_analysis?: boolean;
}

/** Compétence dont la personne a choisi le statut. */
export type StoredSkill = Pick<Skill, 'key' | 'name' | 'status' | 'plan'> & {
  created_at: string;
  updated_at: string;
};

/** Avis sur deux candidatures, avec ce qu'il a lu (pour savoir s'il est périmé). */
export type StoredComparison = Omit<OfferComparison, 'outdated'> & { read: string };

/** Ce qu'une recherche sait d'une offre, et pas les autres. */
export type JobMatch = Pick<JobOffer, 'location' | 'distance_km' | 'exact'> & { offer_id: string };

/**
 * Offre gardée une seule fois par compte. Ce qui la relie à la personne se calcule à la
 * lecture ; `location` aide à reconnaître le même poste sur un autre site.
 */
export type StoredJobOffer = Omit<
  JobOfferDetail,
  'skills' | 'application_id' | 'distance_km' | 'exact' | 'is_new'
> & {
  source: ApplicationSource;
  seen: boolean;
  /** Une notification l'a déjà annoncée. */
  announced: boolean;
};

export interface StoredJobSearch {
  id: string;
  /** Nom choisi par la personne ; `null` : la recherche porte ses mots. */
  name: string | null;
  criteria: JobCriteria;
  alerts: boolean;
  /** `null` : le service n'a pas encore répondu à ces critères. */
  searched_at: string | null;
  created_at: string;
  found: JobMatch[];
}

export type Owned<T> = T & { user_id: string };

export interface StoredMockInterview {
  user_id: string;
  interview: MockInterview;
  turns: Turn[];
  evaluation: Evaluation | null;
}

export interface MockSettings {
  linkedinEnabled: boolean;
  /** Mode démo (`AI_DEMO_MODE`) : réponses simulées pour qui n'a pas de clé. */
  mockMode: boolean;
}

export interface StoredEmailAlerts {
  enabled: boolean;
  /** Adresse qui a recopié son code. */
  confirmed: string | null;
  code_sent_at: string | null;
  code_tries: number;
  codes_on: string | null;
  codes_sent: number;
}

export interface StoredDevice extends AlertDevice {
  endpoint: string;
}

/** Le reste d'un `AgentWord` se lit sur l'agent, l'offre et la candidature. */
export type StoredAgentWord = Omit<AgentWord, 'agent_name' | 'job_title' | 'company'>;

export interface MockDbState {
  version: 1;
  users: StoredUser[];
  profiles: Record<string, Profile>;
  ai: Record<string, StoredAi>;
  applications: Owned<Application>[];
  notes: Owned<Note>[];
  stories: Owned<CareerStory>[];
  realInterviews: Owned<RealInterview>[];
  mockInterviews: StoredMockInterview[];
  /** Conversations avec Hublot (absentes d'un état enregistré plus ancien). */
  assistantConversations?: Owned<AssistantConversation>[];
  assistantMessages?: Owned<AssistantMessage>[];
  /** Sprint P9 (absents d'un état enregistré plus ancien). */
  trackedSkills?: Owned<StoredSkill>[];
  certifications?: Owned<UserCertification>[];
  /** Ce qui a servi aux derniers conseils de certifications, par personne. */
  certificationAdvice?: Record<string, { basis: string; at: string }>;
  savedFilters?: Owned<SavedFilter>[];
  messages?: Owned<ApplicationMessage>[];
  comparisons?: Owned<StoredComparison>[];
  /** Recherches d'offres et ce qu'elles donnent (absentes d'un état plus ancien). */
  savedSearches?: Owned<StoredJobSearch>[];
  jobOffers?: Owned<StoredJobOffer>[];
  notifications?: Owned<Notification>[];
  /** Où recevoir ses alertes : l'e-mail par personne, et les téléphones. */
  emailAlerts?: Record<string, StoredEmailAlerts>;
  pushDevices?: Owned<StoredDevice>[];
  /** Agents que la personne a laissés entrer (absents d'un état plus ancien). */
  agents?: Owned<Agent>[];
  agentWords?: StoredAgentWord[];
  searchProposals?: Omit<SearchProposal, 'agent_name'>[];
  /** Jeton de session → identifiant utilisateur. */
  sessions: Record<string, string>;
  /**
   * Cookie de session tel que le « navigateur » simulé le conserverait. Sert
   * de repli quand l'environnement ne transmet pas les cookies (Node, Vitest).
   */
  cookieJar: string | null;
  settings: MockSettings;
}

const STORAGE_KEY = 'hublot.mock-db.v1';

export const DEMO_ACCOUNT = {
  email: 'alex@example.com',
  password: 'hublot-demo',
  displayName: 'Alex Martin',
} as const;

export const DEFAULT_SETTINGS: MockSettings = {
  linkedinEnabled: false,
  mockMode: true,
};

let state: MockDbState | null = null;

function storage(): Storage | null {
  try {
    return typeof sessionStorage === 'undefined' ? null : sessionStorage;
  } catch {
    return null;
  }
}

/** Clé de `sessionStorage` qui active le LinkedIn simulé (désactivé par défaut, comme un serveur sans configuration). */
export const MOCK_LINKEDIN_FLAG = 'hublot.mock-linkedin';

function initialSettings(): MockSettings {
  let linkedinEnabled = DEFAULT_SETTINGS.linkedinEnabled;
  try {
    linkedinEnabled = storage()?.getItem(MOCK_LINKEDIN_FLAG) === 'true' || linkedinEnabled;
  } catch {
    // Stockage indisponible : réglage par défaut.
  }
  return { ...DEFAULT_SETTINGS, linkedinEnabled };
}

function emptyState(): MockDbState {
  return {
    version: 1,
    users: [],
    profiles: {},
    ai: {},
    applications: [],
    notes: [],
    stories: [],
    realInterviews: [],
    mockInterviews: [],
    assistantConversations: [],
    assistantMessages: [],
    sessions: {},
    cookieJar: null,
    settings: initialSettings(),
  };
}

function load(): MockDbState {
  const raw = storage()?.getItem(STORAGE_KEY);
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as MockDbState;
      if (parsed.version === 1) return parsed;
    } catch {
      // État corrompu : on repart d'une base neuve.
    }
  }
  const fresh = emptyState();
  seedDemo(fresh);
  return fresh;
}

/** Renvoie l'état courant (chargé paresseusement). */
export function db(): MockDbState {
  state ??= load();
  return state;
}

/** Persiste l'état courant dans `sessionStorage`. */
export function commit(): void {
  if (!state) return;
  try {
    storage()?.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Quota de stockage atteint : la base reste utilisable en mémoire.
  }
}

/** Réinitialise la base (tests). `seed: false` donne une base vide. */
export function resetDb(options: { seed?: boolean; settings?: Partial<MockSettings> } = {}): void {
  const fresh = emptyState();
  fresh.settings = { ...DEFAULT_SETTINGS, ...options.settings };
  if (options.seed ?? true) seedDemo(fresh);
  state = fresh;
  commit();
}

/** Identifiant UUID v4. */
export function uuid(): string {
  return crypto.randomUUID();
}

/** Profil vide créé à l'inscription (valeurs par défaut du contrat). */
export function defaultProfile(): Profile {
  return {
    situation: 'job_seeking',
    contract_types: [],
    target_role: null,
    experience_level: null,
    location: null,
    skills: [],
    experiences: [],
    education: [],
    summary: null,
    current_job: null,
    interview_language: 'fr',
    updated_at: nowIso(),
  };
}

export function defaultAi(): StoredAi {
  return { provider: 'own_key', api_key: null };
}

// ---------------------------------------------------------------------------
// Données de démonstration
// ---------------------------------------------------------------------------

function seedDemo(s: MockDbState): void {
  const userId = uuid();
  const created = addDays(nowIso(), -45);
  s.users.push({
    id: userId,
    email: DEMO_ACCOUNT.email,
    display_name: DEMO_ACCOUNT.displayName,
    avatar_url: null,
    has_password: true,
    linkedin_connected: false,
    onboarding_completed: true,
    created_at: created,
    password: DEMO_ACCOUNT.password,
  });
  s.profiles[userId] = {
    situation: 'job_seeking',
    contract_types: ['cdi', 'apprenticeship'],
    target_role: 'Développeur backend',
    experience_level: 'junior',
    location: 'Lyon',
    skills: ['Rust', 'PostgreSQL', 'Docker', 'API REST', 'Git'],
    experiences: [
      {
        title: 'Développeur stagiaire',
        company: 'Acme',
        start_date: '2025-03',
        end_date: '2025-08',
        description: 'API REST en Rust, migration PostgreSQL',
      },
    ],
    education: [
      {
        degree: 'Master 2 Informatique',
        school: 'Université Lumière Lyon 2',
        start_year: 2024,
        year: 2026,
      },
    ],
    summary: 'Passionné par les systèmes fiables et les API bien conçues.',
    current_job: null,
    interview_language: 'fr',
    updated_at: created,
  };
  s.ai[userId] = defaultAi();

  const today = todayIso();
  const app = (
    partial: Partial<Application> & Pick<Application, 'company' | 'job_title'>,
    daysAgo: number,
  ): Owned<Application> => {
    const at = addDays(nowIso(), -daysAgo);
    return {
      id: uuid(),
      user_id: userId,
      contract_type: 'cdi',
      source: 'linkedin',
      offer_url: null,
      offer_text: null,
      location: 'Lyon',
      remote_policy: 'hybrid',
      salary: null,
      status: 'wishlist',
      applied_at: null,
      follow_up_at: null,
      notes: null,
      match_analysis: null,
      analysis_todo: Boolean(partial.offer_text),
      created_at: at,
      updated_at: at,
      ...partial,
    };
  };

  const ocean = app(
    {
      company: 'Océane Logistique',
      job_title: 'Développeur backend Rust',
      status: 'interview',
      applied_at: addDays(today, -12),
      salary: '38-42 k€',
      offer_text:
        'Nous recherchons un développeur backend Rust pour concevoir nos API de suivi de flotte. ' +
        'Stack : Rust, PostgreSQL, Docker, Kubernetes. Anglais technique apprécié.',
    },
    14,
  );
  s.applications.push(
    ocean,
    app(
      {
        company: 'Brume Studio',
        job_title: 'Développeur API',
        status: 'applied',
        applied_at: addDays(today, -9),
        follow_up_at: addDays(today, -1),
        source: 'welcome_to_the_jungle',
      },
      9,
    ),
    app(
      {
        company: 'Phare Énergie',
        job_title: 'Ingénieur logiciel junior',
        status: 'applied',
        applied_at: addDays(today, -6),
        follow_up_at: addDays(today, 2),
        remote_policy: 'onsite',
      },
      6,
    ),
    app(
      {
        company: 'Cartographe',
        job_title: 'Alternance développeur backend',
        status: 'wishlist',
        contract_type: 'apprenticeship',
        source: 'company_site',
      },
      3,
    ),
    app(
      {
        company: 'Marée Haute',
        job_title: 'Développeur Go',
        status: 'rejected',
        applied_at: addDays(today, -30),
        remote_policy: 'remote',
      },
      31,
    ),
    app({ company: 'Atelier Boréal', job_title: 'Développeur full stack', status: 'wishlist' }, 2),
  );

  const note = (partial: Partial<Note> & Pick<Note, 'title' | 'content'>, daysAgo: number) => {
    const at = addDays(nowIso(), -daysAgo);
    const value: Owned<Note> = {
      id: uuid(),
      user_id: userId,
      kind: 'general',
      application_id: null,
      is_private: false,
      tags: [],
      stories_extracted_at: null,
      created_at: at,
      updated_at: at,
      ...partial,
    };
    return value;
  };
  s.notes.push(
    note(
      {
        title: 'Préparer le 2ᵉ tour chez Océane',
        content:
          "Revoir la gestion d'erreurs en Rust (thiserror, anyhow) et préparer un exemple de " +
          "migration de base sans interruption de service. Questions à poser : taille de l'équipe, rythme des mises en production.",
        kind: 'interview_prep',
        application_id: ocean.id,
        tags: ['rust', 'postgres'],
      },
      2,
    ),
    note(
      {
        title: "Projet de fin d'études : API de réservation",
        content:
          "Lors de mon stage chez Acme, l'API de réservation répondait en plus de 2 secondes aux heures de pointe. " +
          "J'étais chargé de diagnostiquer le problème. J'ai profilé les requêtes, ajouté des index PostgreSQL " +
          'et mis en cache les disponibilités. Le temps de réponse est passé sous 200 ms et les plaintes ont disparu.',
        kind: 'work_journal',
        tags: ['postgres', 'performance'],
      },
      20,
    ),
    note(
      {
        title: 'Salaire visé (privé)',
        content: 'Fourchette acceptable : 38 à 42 k€. Ne pas descendre sous 36 k€.',
        is_private: true,
        tags: ['salaire'],
      },
      5,
    ),
  );

  const story = (
    partial: Pick<CareerStory, 'title' | 'situation' | 'task' | 'action' | 'result' | 'skills'>,
  ) => {
    const at = addDays(nowIso(), -18);
    const value: Owned<CareerStory> = {
      id: uuid(),
      user_id: userId,
      source_note_id: null,
      created_at: at,
      updated_at: at,
      ...partial,
    };
    return value;
  };
  s.stories.push(
    story({
      title: "Diviser par dix le temps de réponse d'une API",
      situation: "L'API de réservation d'Acme dépassait 2 secondes aux heures de pointe.",
      task: "Diagnostiquer la lenteur et proposer une correction sans changer le contrat de l'API.",
      action:
        'Profilage des requêtes, ajout de trois index PostgreSQL et mise en cache des disponibilités.',
      result: 'Temps de réponse sous 200 ms ; plus aucune plainte du support en un mois.',
      skills: ['PostgreSQL', 'Performance', 'Rust'],
    }),
    story({
      title: 'Automatiser le déploiement du projet étudiant',
      situation: 'Notre équipe de cinq déployait le projet à la main, avec des erreurs fréquentes.',
      task: 'Mettre en place une intégration continue fiable avant la soutenance.',
      action:
        "Écriture d'un pipeline GitHub Actions : tests, image Docker, déploiement automatique.",
      result: "Déploiement en 6 minutes au lieu d'une heure, zéro erreur de mise en production.",
      skills: ['CI/CD', 'Docker'],
    }),
  );

  const real = (
    partial: Partial<RealInterview> & Pick<RealInterview, 'date' | 'company' | 'kind'>,
  ) => {
    const at = nowIso();
    const value: Owned<RealInterview> = {
      id: uuid(),
      user_id: userId,
      application_id: null,
      round_number: 1,
      questions_asked: null,
      went_well: null,
      went_badly: null,
      feeling: null,
      outcome: 'pending',
      created_at: at,
      updated_at: at,
      ...partial,
    };
    return value;
  };
  s.realInterviews.push(
    real({
      application_id: ocean.id,
      company: ocean.company,
      date: addDays(today, -4),
      round_number: 1,
      kind: 'hr',
      questions_asked:
        'Pourquoi Rust ? Parlez-moi de votre stage. Où vous voyez-vous dans trois ans ?',
      went_well: 'Bonne présentation du stage.',
      went_badly: 'Réponse floue sur mes prétentions salariales.',
      feeling: 4,
      outcome: 'next_round',
    }),
    real({
      application_id: ocean.id,
      company: ocean.company,
      date: addDays(today, 3),
      round_number: 2,
      kind: 'technical',
    }),
  );

  // Quatre simulations terminées pour que la courbe de progression ait un sens.
  const scores = [54, 61, 66, 72];
  scores.forEach((score, i) => {
    const started = addDays(nowIso(), -(28 - i * 7));
    s.mockInterviews.push({
      user_id: userId,
      interview: {
        id: uuid(),
        application_id: i === 3 ? ocean.id : null,
        kind: i % 2 === 0 ? 'hr' : 'technical',
        difficulty: 'standard',
        question_count: 3,
        language: 'fr',
        target_round: i === 3 ? 2 : 1,
        interviewer:
          i % 2 === 0
            ? { name: 'Claire', role: 'Chargée de recrutement' }
            : { name: 'Thomas', role: 'Lead développeur' },
        status: 'completed',
        current_index: 3,
        overall_score: score,
        focus_skills: [],
        started_at: started,
        ended_at: addMinutes(started, 18),
      },
      turns: [],
      evaluation: {
        overall_score: score,
        verdict:
          score >= 70 ? 'Prêt, avec quelques ajustements' : 'Des bases solides, à consolider',
        criteria: [
          {
            key: 'structure',
            label: 'Structure (méthode STAR)',
            score: score - 6,
            comment: 'Structure perfectible.',
          },
          {
            key: 'relevance',
            label: 'Pertinence',
            score: score + 4,
            comment: 'Réponses en lien avec le poste.',
          },
          {
            key: 'concrete_examples',
            label: 'Exemples concrets',
            score: score - 2,
            comment: 'Ajoutez des chiffres.',
          },
          { key: 'clarity', label: 'Clarté', score: score + 6, comment: 'Discours clair.' },
          i % 2 === 0
            ? {
                key: 'motivation_fit',
                label: 'Motivation et adéquation',
                score: score - 2,
                comment: 'Motivation sincère.',
              }
            : {
                key: 'technical_depth',
                label: 'Profondeur technique',
                score: score - 2,
                comment: 'Bonnes bases.',
              },
        ],
        per_question: [],
        strengths: ['Discours clair'],
        improvements: ['Chiffrer vos résultats'],
        next_steps: ['Préparer trois histoires STAR'],
        skills: [],
      },
    });
  });
}

function addMinutes(iso: string, minutes: number): string {
  return new Date(new Date(iso).getTime() + minutes * 60_000)
    .toISOString()
    .replace(/\.\d{3}Z$/, 'Z');
}
