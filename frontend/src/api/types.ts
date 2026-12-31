/**
 * Types TypeScript recopiés fidèlement du contrat d'API v1
 * (`docs/API_CONTRACT.md`). Ce fichier ne contient aucune logique : il est la
 * traduction du contrat. Toute divergence avec le contrat est un bug.
 */

// ---------------------------------------------------------------------------
// Énumérations (contrat, section 2)
// ---------------------------------------------------------------------------

export type Situation = 'student' | 'job_seeking' | 'employed' | 'career_change';
export type ContractType = 'cdi' | 'cdd' | 'internship' | 'apprenticeship' | 'freelance' | 'other';
export type ExperienceLevel = 'none' | 'junior' | 'intermediate' | 'senior';
export type ApplicationStatus =
  'wishlist' | 'applied' | 'interview' | 'offer' | 'rejected' | 'accepted';
export type ApplicationSource =
  'linkedin' | 'indeed' | 'welcome_to_the_jungle' | 'company_site' | 'referral' | 'other';
export type RemotePolicy = 'onsite' | 'hybrid' | 'remote';
/** Tri de `GET /api/applications` (contrat, section 4.5). */
export type ApplicationSort =
  'updated_desc' | 'created_desc' | 'applied_desc' | 'follow_up_asc' | 'score_desc' | 'company_asc';
/** Filtre sur la relance : à faire, prévue, ou aucune date. */
export type FollowUpFilter = 'due' | 'planned' | 'none';
export type NoteKind = 'work_journal' | 'interview_prep' | 'application' | 'general';
export type RealInterviewKind = 'hr' | 'technical' | 'manager' | 'case_study' | 'other';
export type RealInterviewOutcome = 'pending' | 'next_round' | 'rejected' | 'offer';
export type MockKind = 'hr' | 'technical' | 'mixed' | 'annual_review' | 'salary_negotiation';
export type MockDifficulty = 'easy' | 'standard' | 'hard';
export type MockStatus = 'in_progress' | 'completed' | 'abandoned';
export type AiProvider = 'own_key' | 'local';
export type Language = 'fr' | 'en';
export type CriterionKey =
  | 'structure'
  | 'relevance'
  | 'concrete_examples'
  | 'clarity'
  | 'technical_depth'
  | 'motivation_fit'
  | 'negotiation';
export type AnswerMode = 'voice' | 'text';
export type SkillStatus = 'to_learn' | 'learning' | 'acquired' | 'ignored';
export type SkillImportance = 'required' | 'nice_to_have';
export type CertificationSource = 'france_competences' | 'hublot';
export type CertificationStatus = 'suggested' | 'planned' | 'passed' | 'dismissed';
export type MessageKind = 'cover_letter' | 'follow_up' | 'thank_you';
export type PriorityKind =
  'follow_up' | 'interview_prep' | 'thank_you' | 'skill' | 'apply' | 'offers' | 'profile';
/** Recherche d'offres : ouverte à ce compte, réservée à un autre, ou coupée. */
export type JobSearchAccess = 'open' | 'reserved' | 'off';

/** Codes d'erreur du contrat (section 1.2). */
export type ErrorCode =
  | 'VALIDATION_ERROR'
  | 'UNAUTHENTICATED'
  | 'NOT_FOUND'
  | 'CONFLICT'
  | 'NOTE_PRIVATE'
  | 'INTERVIEW_FINISHED'
  | 'LINKEDIN_DISABLED'
  | 'LINKEDIN_ALREADY_LINKED'
  | 'CANNOT_UNLINK_ONLY_LOGIN'
  | 'LOCAL_AI_DESKTOP_ONLY'
  | 'AI_NOT_CONFIGURED'
  | 'AI_KEY_INVALID'
  | 'AI_PROVIDER_ERROR'
  | 'JOB_SEARCH_RESERVED'
  | 'JOB_SEARCH_UNAVAILABLE'
  | 'MAIL_UNAVAILABLE'
  | 'PAYLOAD_TOO_LARGE'
  | 'UNSUPPORTED_MEDIA'
  | 'RATE_LIMITED'
  | 'INTERNAL';

/** Corps d'erreur unique de l'API. */
export interface ApiErrorBody {
  error: {
    code: ErrorCode;
    message: string;
    details: Record<string, string> | null;
  };
}

/** Enveloppe des listes. */
export interface Paginated<T> {
  items: T[];
  total: number;
}

// ---------------------------------------------------------------------------
// Objets (contrat, section 3)
// ---------------------------------------------------------------------------

export interface User {
  id: string;
  email: string;
  display_name: string;
  avatar_url: string | null;
  has_password: boolean;
  linkedin_connected: boolean;
  onboarding_completed: boolean;
  created_at: string;
}

/**
 * Sous-objets du profil. Seuls `title` (expérience, emploi actuel) et
 * `degree` (formation) sont obligatoires : les autres champs peuvent valoir
 * `null` (contrat, objet `Profile`).
 */
export interface Experience {
  title: string;
  company: string | null;
  /** Mois seul, format `YYYY-MM`. */
  start_date: string | null;
  /** Mois seul, format `YYYY-MM`, ou `null` pour un poste en cours. */
  end_date: string | null;
  description: string | null;
}

export interface Education {
  degree: string;
  school: string | null;
  /** Année de début, entre 1950 et 2100. Sans `year`, les études sont en cours. */
  start_year: number | null;
  /** Année de fin ou d'obtention, même prévue, entre 1950 et 2100. */
  year: number | null;
}

export interface CurrentJob {
  title: string;
  company: string | null;
  /** Mois seul, format `YYYY-MM`. */
  since: string | null;
}

export interface Profile {
  situation: Situation;
  contract_types: ContractType[];
  target_role: string | null;
  experience_level: ExperienceLevel | null;
  location: string | null;
  skills: string[];
  experiences: Experience[];
  education: Education[];
  summary: string | null;
  current_job: CurrentJob | null;
  interview_language: Language;
  updated_at: string;
}

/** Corps de `PUT /api/profile` : le profil complet sans `updated_at`. */
export type ProfileInput = Omit<Profile, 'updated_at'>;

/** Profil proposé d'après un CV (`POST /api/profile/import`), jamais enregistré tel quel. */
export type ProfileDraft = Pick<
  Profile,
  | 'target_role'
  | 'experience_level'
  | 'location'
  | 'skills'
  | 'experiences'
  | 'education'
  | 'summary'
  | 'current_job'
>;

export interface AiSettings {
  provider: AiProvider;
  has_own_key: boolean;
  key_last4: string | null;
  local_available: boolean;
  /** Mode démo (développement) : réponses simulées tant qu'aucune clé n'est enregistrée. */
  mock_mode: boolean;
  /** Hublot lance l'IA sans clic : analyse des annonces, comparaisons… */
  auto_analysis: boolean;
}

export type AiSettingsInput = { provider: 'own_key'; api_key?: string };

export interface MatchAnalysis {
  score: number;
  summary: string;
  strengths: string[];
  gaps: string[];
  likely_questions: string[];
  advice: string[];
  /** Compétences demandées par l'annonce, les plus importantes d'abord. */
  skills: OfferSkill[];
  analyzed_at: string;
}

export interface OfferSkill {
  /** Clé commune à tout Hublot (`Skill.key`). */
  key: string;
  name: string;
  importance: SkillImportance;
  /** Couverte par le profil au moment de l'analyse. */
  covered: boolean;
}

export interface Application {
  id: string;
  company: string;
  job_title: string;
  contract_type: ContractType | null;
  source: ApplicationSource | null;
  offer_url: string | null;
  offer_text: string | null;
  location: string | null;
  remote_policy: RemotePolicy | null;
  salary: string | null;
  status: ApplicationStatus;
  /** Date seule, format `YYYY-MM-DD`. */
  applied_at: string | null;
  /** Date seule, format `YYYY-MM-DD`. */
  follow_up_at: string | null;
  notes: string | null;
  match_analysis: MatchAnalysis | null;
  /** L'annonce a été ajoutée ou modifiée depuis sa dernière analyse. */
  analysis_todo: boolean;
  created_at: string;
  updated_at: string;
}

/** Candidature sans ses textes longs, pour les listes (`view=summary`). */
export type ApplicationSummary = Omit<
  Application,
  'offer_url' | 'offer_text' | 'notes' | 'match_analysis'
> & {
  score: number | null;
  has_offer_text: boolean;
};

/** Champs modifiables d'une candidature (création et `PATCH`). */
export type ApplicationFields = Omit<
  Application,
  'id' | 'match_analysis' | 'analysis_todo' | 'created_at' | 'updated_at'
>;

/** Création : `company` et `job_title` obligatoires, le reste facultatif. */
export type ApplicationCreate = Pick<ApplicationFields, 'company' | 'job_title'> &
  Partial<Omit<ApplicationFields, 'company' | 'job_title'>>;

export type ApplicationPatch = Partial<ApplicationFields>;

/** Nombre de candidatures derrière chaque choix de filtre. */
export interface ApplicationFacets {
  status: Record<ApplicationStatus, number>;
  contract_type: Record<ContractType | 'none', number>;
  source: Record<ApplicationSource | 'none', number>;
  remote_policy: Record<RemotePolicy | 'none', number>;
  skills: { key: string; name: string; count: number }[];
}

export interface SavedFilter {
  id: string;
  name: string;
  /** Filtres et tri de `GET /api/applications`, écrits comme une adresse. */
  query: string;
  created_at: string;
  updated_at: string;
}

/** Annonce lue par l'IA : un champ absent de l'annonce vaut `null`. */
export type ExtractedOffer = Pick<
  Application,
  'contract_type' | 'location' | 'remote_policy' | 'salary'
> & { company: string | null; job_title: string | null };

export interface OfferComparison {
  first_id: string;
  second_id: string;
  /** L'une des deux candidatures, ou `null` si aucune ne se détache. */
  preferred_id: string | null;
  summary: string;
  points: { topic: string; preferred_id: string | null; comment: string }[];
  questions: string[];
  /** Une des candidatures a changé depuis. */
  outdated: boolean;
  compared_at: string;
}

export interface ApplicationMessage {
  id: string;
  application_id: string;
  kind: MessageKind;
  subject: string | null;
  body: string;
  created_at: string;
  updated_at: string;
}

export interface Note {
  id: string;
  title: string;
  content: string;
  kind: NoteKind;
  application_id: string | null;
  is_private: boolean;
  tags: string[];
  stories_extracted_at: string | null;
  created_at: string;
  updated_at: string;
}

export type NoteFields = Pick<
  Note,
  'title' | 'content' | 'kind' | 'application_id' | 'is_private' | 'tags'
>;

/** Création : `title` et `content` obligatoires. */
export type NoteCreate = Pick<NoteFields, 'title' | 'content'> &
  Partial<Omit<NoteFields, 'title' | 'content'>>;

export type NotePatch = Partial<NoteFields>;

export interface CareerStory {
  id: string;
  title: string;
  situation: string;
  task: string;
  action: string;
  result: string;
  skills: string[];
  source_note_id: string | null;
  created_at: string;
  updated_at: string;
}

export type StoryFields = Pick<
  CareerStory,
  'title' | 'situation' | 'task' | 'action' | 'result' | 'skills'
>;
export type StoryCreate = Pick<StoryFields, 'title' | 'situation' | 'task' | 'action' | 'result'> &
  Partial<Pick<StoryFields, 'skills'>>;
export type StoryPatch = Partial<StoryFields>;

export interface RealInterview {
  id: string;
  application_id: string | null;
  company: string;
  /** Date seule, format `YYYY-MM-DD`. */
  date: string;
  round_number: number;
  kind: RealInterviewKind;
  questions_asked: string | null;
  went_well: string | null;
  went_badly: string | null;
  /** De 1 à 5. */
  feeling: number | null;
  outcome: RealInterviewOutcome;
  created_at: string;
  updated_at: string;
}

export type RealInterviewFields = Omit<RealInterview, 'id' | 'created_at' | 'updated_at'>;

/** Création : `date` et `kind` obligatoires ; `company` obligatoire sans candidature liée. */
export type RealInterviewCreate = Pick<RealInterviewFields, 'date' | 'kind'> &
  Partial<Omit<RealInterviewFields, 'date' | 'kind'>>;

export type RealInterviewPatch = Partial<RealInterviewFields>;

export interface Interviewer {
  name: string;
  role: string;
}

export interface MockInterview {
  id: string;
  application_id: string | null;
  kind: MockKind;
  difficulty: MockDifficulty;
  question_count: number;
  language: Language;
  target_round: number;
  interviewer: Interviewer;
  status: MockStatus;
  current_index: number;
  overall_score: number | null;
  /** Compétences travaillées pendant la simulation (0 à 3). */
  focus_skills: string[];
  started_at: string;
  ended_at: string | null;
}

export interface QuestionAudio {
  mime_type: string;
  base64: string;
}

export interface Turn {
  index: number;
  question_text: string;
  question_audio: QuestionAudio | null;
  answer_transcript: string | null;
  answer_mode: AnswerMode | null;
  answer_duration_ms: number | null;
}

export interface EvaluationCriterion {
  key: CriterionKey;
  label: string;
  score: number;
  comment: string;
}

export interface EvaluationQuestion {
  index: number;
  question: string;
  answer_summary: string;
  score: number;
  feedback: string;
  better_answer: string;
}

export interface Evaluation {
  overall_score: number;
  verdict: string;
  criteria: EvaluationCriterion[];
  per_question: EvaluationQuestion[];
  strengths: string[];
  improvements: string[];
  next_steps: string[];
  /** Note de chaque compétence visée (liste vide sans compétence visée). */
  skills: { name: string; score: number; comment: string }[];
}

/** Réponse de `GET /api/mock-interviews/{id}`. */
export type MockInterviewDetail = MockInterview & {
  turns: Turn[];
  evaluation: Evaluation | null;
};

export interface MockInterviewCreate {
  kind: MockKind;
  difficulty: MockDifficulty;
  question_count: number;
  application_id: string | null;
  language: Language;
  focus_skills?: string[];
}

export interface MockInterviewStart {
  interview: MockInterview;
  turn: Turn;
}

export interface AnswerResult {
  answered_turn: Turn;
  next_turn: Turn | null;
  is_last: boolean;
}

export interface FinishResult {
  interview: MockInterview;
  evaluation: Evaluation | null;
}

// ---------------------------------------------------------------------------
// Système, tableau de bord, progression (contrat, sections 4.1 et 4.10)
// ---------------------------------------------------------------------------

export interface HealthStatus {
  status: string;
  database: 'ok' | 'down';
}

export interface AppConfig {
  app_name: string;
  version: string;
  linkedin_enabled: boolean;
  ai: {
    mock_mode: boolean;
  };
  interview: {
    max_answer_seconds: number;
    max_audio_bytes: number;
    min_questions: number;
    max_questions: number;
  };
}

export interface Dashboard {
  applications_by_status: Record<ApplicationStatus, number>;
  follow_ups_due: Application[];
  upcoming_real_interviews: RealInterview[];
  last_mock_interview: MockInterview | null;
  stories_count: number;
  notes_this_week: number;
}

export interface ProgressInterview {
  id: string;
  kind: MockKind;
  overall_score: number;
  ended_at: string;
}

export interface CriterionAverage {
  key: CriterionKey;
  label: string;
  average: number;
}

export interface ProgressStats {
  interviews: ProgressInterview[];
  criteria_averages: CriterionAverage[];
  trend: number | null;
}

/** Taux d'entretien d'un groupe de candidatures (`null` sous 3 envois). */
export interface SearchGroup<K extends string> {
  key: K;
  sent: number;
  interviews: number;
  rate: number | null;
}

export interface SearchReview {
  sent: number;
  waiting: number;
  interviews: number;
  offers: number;
  rejected: number;
  interview_rate: number | null;
  by_source: SearchGroup<ApplicationSource | 'none'>[];
  by_contract_type: SearchGroup<ContractType | 'none'>[];
  by_score: SearchGroup<'high' | 'medium' | 'low' | 'none'>[];
  best: { dimension: 'source' | 'contract_type' | 'score'; key: string } | null;
}

/** Action utile du jour. Un objet non concerné par `kind` vaut `null`. */
export interface Priority {
  kind: PriorityKind;
  application: Pick<Application, 'id' | 'company' | 'job_title'> | null;
  real_interview: Pick<RealInterview, 'id' | 'company' | 'kind' | 'round_number'> | null;
  skill: { key: string; name: string; status: SkillStatus; offers: number } | null;
  /** Date seule, format `YYYY-MM-DD`. */
  date: string | null;
  /** Offres d'emploi arrivées depuis la dernière visite. */
  new_offers: number | null;
}

// ---------------------------------------------------------------------------
// Recherche d'offres (contrat, section 4.15)
// ---------------------------------------------------------------------------

/** Sites d'emploi que l'on peut choisir. */
export type JobSite =
  | 'linkedin'
  | 'hellowork'
  | 'welcome_to_the_jungle'
  | 'cadremploi'
  | 'jobteaser'
  | 'free_work'
  | 'public_service'
  | 'eures'
  | 'la_bonne_alternance'
  | 'company_site'
  | 'other';

/** Commune, ou arrondissement de Paris, Lyon ou Marseille. */
export interface Town {
  /** Code INSEE. */
  code: string;
  name: string;
  postal_codes: string[];
  department: string;
  department_code: string;
}

export interface JobCriteria {
  query: string;
  /**
   * Lieu tel qu'il s'affiche ; `null` : toute la France. Sans `town_code`, un
   * texte libre : une région, plusieurs villes, « télétravail ».
   */
  place: string | null;
  /** Code INSEE de la commune autour de laquelle chercher. */
  town_code: string | null;
  /** Distance autour d'elle ; `null` sans commune. */
  radius_km: number | null;
  contract_type: ContractType | null;
  posted_within_days: number;
  /** Aucun : tous les sites. */
  sites: JobSite[];
}

export interface JobOffer {
  id: string;
  title: string;
  company: string;
  location: string | null;
  /** Distance de la commune cherchée, quand l'annonce dit où est le poste. */
  distance_km: number | null;
  contract_type: ContractType | null;
  remote_policy: RemotePolicy | null;
  salary: string | null;
  /** Site où l'annonce a été vue, prêt à afficher. */
  site: string;
  /** Le même site, parmi ceux que l'on peut choisir. */
  site_key: JobSite;
  url: string;
  /** Date seule, format `YYYY-MM-DD`. */
  posted_on: string | null;
  /** Faux pour une offre proche de la recherche. */
  exact: boolean;
  is_new: boolean;
  hidden: boolean;
  /** Compétences du profil citées par l'annonce. */
  skills: string[];
  /** Candidature qui la suit déjà. */
  application_id: string | null;
}

export interface JobOfferDetail extends JobOffer {
  text: string;
}

/** Recherche enregistrée. */
export interface JobSearch {
  id: string;
  /** Nom choisi par la personne, sinon les mots cherchés. */
  name: string;
  criteria: JobCriteria;
  /**
   * Domaine reconnu dans les mots cherchés (« compta » : la comptabilité). Toutes ses
   * offres répondent alors à la recherche, quel que soit leur intitulé.
   */
  domain: string | null;
  /** Hublot la relance deux fois par jour et prévient des nouvelles offres. */
  alerts: boolean;
  /** Offres exactes arrivées depuis la dernière visite. */
  new_offers: number;
  /** `null` : le service n'a pas encore répondu à ces critères. */
  searched_at: string | null;
  /** Il est temps de chercher de nouveau. */
  refresh_due: boolean;
  /** Il existe d'autres offres, plus anciennes, que Hublot ne garde pas. */
  truncated: boolean;
  created_at: string;
}

export interface JobSearchDetail extends JobSearch {
  /** Les exactes d'abord, puis les plus récentes. */
  offers: JobOffer[];
}

/** Réponse de `GET /api/job-searches`, de la plus ancienne à la plus récente. */
export interface JobSearchesOverview extends Paginated<JobSearch> {
  access: JobSearchAccess;
  /** Le serveur interroge aussi La bonne alternance. */
  la_bonne_alternance: boolean;
}

/** Corps de `POST /api/job-searches`. */
export interface JobSearchCreate extends JobCriteria {
  name?: string | null;
  alerts?: boolean;
}

/** Corps de `PATCH /api/job-searches/{id}` : seulement ce qui change. */
export type JobSearchPatch = Partial<JobSearchCreate>;

// ---------------------------------------------------------------------------
// Notifications (contrat, section 4.16)
// ---------------------------------------------------------------------------

export type NotificationKind = 'new_offers';

/** Écrite par le serveur, prête à afficher. */
export interface Notification {
  id: string;
  kind: NotificationKind;
  title: string;
  body: string;
  /** Page à ouvrir dans Hublot, qui commence par `/app/`. */
  link: string;
  created_at: string;
  read_at: string | null;
}

/** Les trente dernières, et le nombre total de non lues. */
export interface NotificationsOverview {
  items: Notification[];
  unread: number;
}

// ---------------------------------------------------------------------------
// Recevoir ses alertes ailleurs (contrat, section 4.17)
// ---------------------------------------------------------------------------

export interface AlertSettings {
  email: {
    /** Faux quand ce serveur n'envoie pas d'e-mails. */
    available: boolean;
    /** `pending` : un code vient de partir à cette adresse. */
    status: 'off' | 'pending' | 'on';
    address: string;
  };
  push: {
    /** Clé du serveur, à donner au navigateur qui s'inscrit. */
    public_key: string;
    devices: AlertDevice[];
  };
}

export interface AlertDevice {
  id: string;
  label: string;
  created_at: string;
}

/** Ce que donne le navigateur d'un téléphone inscrit. */
export interface PhoneSubscription {
  endpoint: string;
  keys: { p256dh: string; auth: string };
}

// ---------------------------------------------------------------------------
// Compétences et certifications (contrat, sections 4.13 et 4.14)
// ---------------------------------------------------------------------------

export interface PlanStep {
  title: string;
  detail: string;
  done: boolean;
}

export interface Skill {
  key: string;
  name: string;
  status: SkillStatus;
  /** Statut choisi par la personne, sinon déduit par Hublot. */
  tracked: boolean;
  in_profile: boolean;
  /** Candidatures en cours dont l'annonce la demande. */
  offers: { total: number; required: number };
  /** Réalisations qui la citent. */
  stories: number;
  practice: { count: number; last_score: number; best_score: number; last_at: string } | null;
  plan: { steps: PlanStep[]; generated_at: string } | null;
  updated_at: string | null;
}

export interface SkillsOverview extends Paginated<Skill> {
  offers_analyzed: number;
  offers_todo: number;
}

export interface SkillCreate {
  name: string;
  status?: SkillStatus;
}

export interface SkillPatch {
  status?: SkillStatus;
  steps_done?: boolean[];
}

export interface Certification {
  id: string;
  source: CertificationSource;
  title: string;
  issuer: string | null;
  url: string;
  topics: string[];
  /** Date seule, format `YYYY-MM-DD`. */
  valid_until: string | null;
  active: boolean;
}

export interface UserCertification {
  certification: Certification;
  status: CertificationStatus;
  /** Pourquoi Hublot la recommande ; `null` si la personne l'a ajoutée. */
  reason: string | null;
  skills: string[];
  updated_at: string;
}

export interface CertificationsOverview extends Paginated<UserCertification> {
  /** Les recommandations sont à refaire. */
  outdated: boolean;
  /** Date seule, format `YYYY-MM-DD`. */
  catalogue_updated_at: string;
}

// ---------------------------------------------------------------------------
// Corps de requêtes divers
// ---------------------------------------------------------------------------

export interface RegisterInput {
  email: string;
  password: string;
  display_name: string;
}

export interface LoginInput {
  email: string;
  password: string;
}

export interface PasswordChangeInput {
  current_password: string | null;
  new_password: string;
}

export interface AccountPatch {
  display_name?: string;
}

// ---------------------------------------------------------------------------
// Assistant (Hublot dans la colonne de droite)
// ---------------------------------------------------------------------------

/** Page ouverte quand la question est posée : Hublot la lit pour répondre. */
export type AssistantPage =
  | 'dashboard'
  | 'offers'
  | 'applications'
  | 'application'
  | 'comparison'
  | 'journal'
  | 'memory'
  | 'skills'
  | 'interviews'
  | 'interview_results'
  | 'settings'
  | 'other';

export type AssistantRole = 'user' | 'assistant';

export interface AssistantConversation {
  id: string;
  title: string;
  created_at: string;
  updated_at: string;
}

export interface AssistantMessage {
  id: string;
  conversation_id: string;
  role: AssistantRole;
  content: string;
  page: AssistantPage | null;
  created_at: string;
}

export interface AssistantConversationDetail extends AssistantConversation {
  messages: AssistantMessage[];
}

export interface AssistantPageRef {
  kind: AssistantPage;
  /** Une candidature, les résultats d'un entretien, ou la première annonce comparée. */
  id?: string;
  /** Seconde annonce comparée. */
  second_id?: string;
}

export interface AssistantMessageInput {
  /** Absent : une nouvelle conversation commence. */
  conversation_id?: string;
  text: string;
  page: AssistantPageRef;
}

// ---------------------------------------------------------------------------
// Agents (contrat, section 4.18)
// ---------------------------------------------------------------------------

/** Une IA d'ailleurs que la personne laisse entrer : ChatGPT, Claude, Muse… */
export interface Agent {
  id: string;
  name: string;
  /**
   * Site où Hublot a envoyé son accord, `localhost` pour un programme de l'ordinateur
   * de la personne, `null` pour un agent qui entre avec une clé d'accès.
   */
  host: string | null;
  /** Il peut laisser des mots. */
  can_write: boolean;
  /** Il peut lire le profil et les candidatures. */
  can_read_profile: boolean;
  /** Il peut proposer des recherches, que la personne accepte ou refuse. */
  can_propose_searches: boolean;
  /** Dernier accord. */
  created_at: string;
  /** Accès coupé. */
  revoked_at: string | null;
  /** Ses dernières visites, la plus récente d'abord. */
  visits: AgentVisit[];
  words: number;
}

export interface AgentVisit {
  started_at: string;
  ended_at: string;
  /** Offres différentes lues. */
  offers: number;
  words: number;
}

/** Un mot laissé par un agent, sur une offre ou sur une candidature. */
export interface AgentWord {
  id: string;
  agent_id: string;
  agent_name: string;
  /** Texte simple, de 280 caractères au plus : jamais du HTML ni du Markdown. */
  text: string;
  created_at: string;
  /** `null` tant que la personne ne l'a pas lu. */
  seen_at: string | null;
  /** L'un ou l'autre : ce dont il parle. */
  offer_id: string | null;
  application_id: string | null;
  job_title: string;
  company: string;
}

/**
 * Une recherche qu'un agent propose de créer ou de changer. Rien ne change tant que la
 * personne n'a pas accepté.
 */
export interface SearchProposal {
  id: string;
  agent_id: string;
  agent_name: string;
  /** La recherche à changer, ou celle qui a été créée ; `null` si elle n'existe pas (plus). */
  search_id: string | null;
  /** Critères au moment de la proposition ; `null` pour une nouvelle recherche. */
  before: JobCriteria | null;
  after: JobCriteria;
  /** Pourquoi, d'après l'agent. Texte simple, comme ses mots. */
  reason: string;
  state: 'waiting' | 'accepted';
  proposed_at: string;
  answered_at: string | null;
}

/** Réponse à une proposition acceptée : la recherche, déjà enregistrée. */
export interface AcceptedProposal {
  search: JobSearchDetail;
  /** Faux si le service d'offres n'a pas répondu : Hublot relancera la recherche. */
  searched: boolean;
}

export interface AgentList extends Paginated<Agent> {
  /** Adresse à donner à un agent. */
  server_url: string;
}

export interface AgentInput {
  name?: string;
  can_write?: boolean;
  can_read_profile?: boolean;
  can_propose_searches?: boolean;
}

/** Un agent qui entre avec une clé, montrée cette seule fois. */
export interface IssuedKey {
  agent: Agent;
  key: string;
}

/** Ce que montre la page d'accord. */
export interface AgentRequest {
  /** Nom que l'agent se donne : à lui seul, il ne prouve rien. */
  name: string;
  /** Où part la réponse. */
  host: string;
  can_write: boolean;
  can_read_profile: boolean;
  /** L'agent, s'il a déjà été accepté. */
  known: Agent | null;
}
