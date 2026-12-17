/**
 * Handlers MSW implémentant **l'intégralité** du contrat d'API v1 :
 * routes, codes d'erreur, cookie de session simulé, isolation des données par
 * utilisateur et « mode démo IA » déterministe (`question_audio: null`).
 *
 * Ils servent à la fois en développement (`VITE_USE_MOCKS=true`), dans les
 * tests Vitest (`src/mocks/node.ts`) et dans les tests Playwright.
 */
import { delay, http, HttpResponse, type HttpResponseResolver, type PathParams } from 'msw';
import type {
  AiSettings,
  Application,
  AssistantConversation,
  AssistantMessage,
  AssistantPage,
  ApplicationStatus,
  CareerStory,
  Dashboard,
  Education,
  Experience,
  Language,
  MockInterview,
  Note,
  Profile,
  ProgressStats,
  RealInterview,
  Turn,
  User,
} from '../api/types';
import {
  APPLICATION_SOURCES,
  APPLICATION_STATUSES,
  CONTRACT_TYPES,
  EXPERIENCE_LEVELS,
  LANGUAGES,
  MOCK_DIFFICULTIES,
  MOCK_KINDS,
  NOTE_KINDS,
  REAL_INTERVIEW_KINDS,
  REAL_INTERVIEW_OUTCOMES,
  REMOTE_POLICIES,
  SITUATIONS,
  isOneOf,
} from '../lib/enums';
import { criterionLabels } from '../lib/labels';
import {
  commit,
  db,
  defaultAi,
  defaultProfile,
  type Owned,
  type StoredAi,
  type StoredMockInterview,
  type StoredUser,
  uuid,
} from './db';
import {
  analyzeOffer,
  demoTranscript,
  evaluate,
  extractStories,
  firstName,
  interviewerFor,
  isFollowUp,
  nextQuestion,
  questionFor,
} from './demoAi';
import { nowIso, todayIso } from './time';
import { isEmail, isMonth, searchable, Validator } from './validation';

const SESSION_COOKIE = 'hublot_session';
const SESSION_MAX_AGE = 60 * 60 * 24 * 30;
const MAX_ANSWER_SECONDS = 180;
const MAX_AUDIO_BYTES = 10 * 1024 * 1024;
const MIN_QUESTIONS = 3;
const MAX_QUESTIONS = 12;

// ---------------------------------------------------------------------------
// Réponses
// ---------------------------------------------------------------------------

type Details = Record<string, string>;

function json(body: unknown, status = 200, headers?: HeadersInit) {
  return HttpResponse.json(body as never, { status, headers });
}

function noContent(headers?: HeadersInit) {
  return new HttpResponse(null, { status: 204, headers });
}

function apiError(status: number, code: string, message: string, details: Details | null = null) {
  return HttpResponse.json({ error: { code, message, details } }, { status });
}

const errors = {
  unauthenticated: () =>
    apiError(401, 'UNAUTHENTICATED', 'Votre session a expiré. Reconnectez-vous pour continuer.'),
  notFound: (subject: string) => apiError(404, 'NOT_FOUND', `${subject} est introuvable.`),
  validation: (details: Details) =>
    apiError(
      422,
      'VALIDATION_ERROR',
      'Certains champs sont invalides. Corrigez-les puis réessayez.',
      details,
    ),
  badBody: () =>
    apiError(422, 'VALIDATION_ERROR', 'Le corps de la requête est illisible.', {
      body: 'JSON attendu.',
    }),
};

/** Latence simulée, désactivée dans les tests unitaires pour qu'ils restent rapides. */
async function latency(ms: number): Promise<void> {
  if (import.meta.env.MODE !== 'test') await delay(ms);
}

async function readJson(request: Request): Promise<Record<string, unknown> | null> {
  try {
    const body: unknown = await request.json();
    return typeof body === 'object' && body !== null && !Array.isArray(body)
      ? (body as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

function paginate<T>(items: T[], url: URL): { items: T[]; total: number } {
  const limit = Math.min(200, Math.max(1, Number(url.searchParams.get('limit')) || 50));
  const offset = Math.max(0, Number(url.searchParams.get('offset')) || 0);
  return { items: items.slice(offset, offset + limit), total: items.length };
}

function strip<T extends { user_id: string }>(value: T): Omit<T, 'user_id'> {
  const { user_id: _ignored, ...rest } = value;
  return rest;
}

// ---------------------------------------------------------------------------
// Session
// ---------------------------------------------------------------------------

function publicUser(user: StoredUser): User {
  const { password: _ignored, ...rest } = user;
  return rest;
}

function currentUser(cookies: Record<string, string>): StoredUser | null {
  const s = db();
  const candidates = [cookies[SESSION_COOKIE], s.cookieJar];
  for (const token of candidates) {
    if (!token) continue;
    const userId = s.sessions[token];
    const user = userId ? s.users.find((u) => u.id === userId) : undefined;
    if (user) return user;
  }
  return null;
}

function openSession(userId: string): HeadersInit {
  const token = uuid();
  const s = db();
  s.sessions[token] = userId;
  s.cookieJar = token;
  return {
    'Set-Cookie': `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_MAX_AGE}`,
  };
}

function closeSession(cookies: Record<string, string>): HeadersInit {
  const s = db();
  for (const token of [cookies[SESSION_COOKIE], s.cookieJar]) if (token) delete s.sessions[token];
  s.cookieJar = null;
  return { 'Set-Cookie': `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0` };
}

interface AuthedInfo {
  request: Request;
  params: PathParams;
  cookies: Record<string, string>;
  user: StoredUser;
}

/** Enveloppe un handler pour exiger une session valide (sinon 401). */
function authed(
  resolver: (info: AuthedInfo) => Response | Promise<Response>,
): HttpResponseResolver {
  return async ({ request, params, cookies }) => {
    const user = currentUser(cookies);
    if (!user) return errors.unauthenticated();
    const response = await resolver({ request, params, cookies, user });
    commit();
    return response;
  };
}

function param(params: PathParams, key: string): string {
  const value = params[key];
  return Array.isArray(value) ? String(value[0]) : String(value ?? '');
}

// ---------------------------------------------------------------------------
// IA : réglages (Hublot n'héberge pas d'IA : chacun utilise sa clé Gemini)
// ---------------------------------------------------------------------------

function aiOf(userId: string): StoredAi {
  const s = db();
  const ai = (s.ai[userId] ??= defaultAi());
  // Données simulées enregistrées avant la suppression de l'IA Hublot.
  if ((ai.provider as string) === 'hublot') ai.provider = 'own_key';
  return ai;
}

function aiView(userId: string): AiSettings {
  const s = db();
  const ai = aiOf(userId);
  return {
    provider: ai.provider,
    has_own_key: ai.api_key !== null,
    key_last4: ai.api_key ? ai.api_key.slice(-4) : null,
    local_available: false,
    // Comme le backend : en mode démo, seule une personne sans clé est simulée.
    mock_mode: s.settings.mockMode && ai.api_key === null,
  };
}

/** Vérifie qu'une route 🤖 peut appeler l'IA ; renvoie l'erreur sinon. */
function consumeAi(userId: string): Response | null {
  const s = db();
  const ai = aiOf(userId);
  if (ai.api_key || s.settings.mockMode) return null;
  return apiError(
    409,
    'AI_NOT_CONFIGURED',
    "Ajoutez votre clé Gemini dans les paramètres pour utiliser l'IA. Elle se crée gratuitement dans Google AI Studio.",
  );
}

const GEMINI_KEY = /^AIza[0-9A-Za-z_-]{35}$/;

// ---------------------------------------------------------------------------
// Validation métier
// ---------------------------------------------------------------------------

function ownedApplication(userId: string, id: string): Owned<Application> | undefined {
  return db().applications.find((a) => a.id === id && a.user_id === userId);
}

function validateApplicationId(v: Validator, userId: string): string | null | undefined {
  if (!v.has('application_id')) return undefined;
  const value = v.raw('application_id');
  if (value === null) return null;
  if (typeof value !== 'string' || !ownedApplication(userId, value)) {
    v.fail('application_id', 'Candidature introuvable.');
    return undefined;
  }
  return value;
}

function applicationFields(v: Validator, creating: boolean): Partial<Application> {
  const out: Partial<Application> = {};
  if (creating || v.has('company'))
    out.company = v.requiredString('company', "Le nom de l'entreprise est obligatoire.");
  if (creating || v.has('job_title'))
    out.job_title = v.requiredString('job_title', "L'intitulé du poste est obligatoire.");
  const contract = v.enumValue('contract_type', CONTRACT_TYPES, { nullable: true });
  if (contract !== undefined) out.contract_type = contract;
  const source = v.enumValue('source', APPLICATION_SOURCES, { nullable: true });
  if (source !== undefined) out.source = source;
  const url = v.optionalUrl('offer_url');
  if (url !== undefined) out.offer_url = url;
  const text = v.optionalString('offer_text', 20000);
  if (text !== undefined) out.offer_text = text;
  const location = v.optionalString('location', 120);
  if (location !== undefined) out.location = location;
  const remote = v.enumValue('remote_policy', REMOTE_POLICIES, { nullable: true });
  if (remote !== undefined) out.remote_policy = remote;
  const salary = v.optionalString('salary', 60);
  if (salary !== undefined) out.salary = salary;
  const status = v.enumValue('status', APPLICATION_STATUSES);
  if (status) out.status = status;
  const applied = v.optionalDate('applied_at');
  if (applied !== undefined) out.applied_at = applied;
  const followUp = v.optionalDate('follow_up_at');
  if (followUp !== undefined) out.follow_up_at = followUp;
  const notes = v.optionalString('notes', 5000);
  if (notes !== undefined) out.notes = notes;
  return out;
}

function noteFields(v: Validator, userId: string, creating: boolean): Partial<Note> {
  const out: Partial<Note> = {};
  if (creating || v.has('title'))
    out.title = v.requiredString('title', 'Le titre est obligatoire.');
  if (creating || v.has('content'))
    out.content = v.requiredString('content', 'Le contenu est obligatoire.', 50000);
  const kind = v.enumValue('kind', NOTE_KINDS);
  if (kind) out.kind = kind;
  const appId = validateApplicationId(v, userId);
  if (appId !== undefined) out.application_id = appId;
  const isPrivate = v.optionalBoolean('is_private');
  if (isPrivate !== undefined) out.is_private = isPrivate;
  const tags = v.optionalStringList('tags', 20, 40);
  if (tags !== undefined) out.tags = tags;
  return out;
}

function storyFields(v: Validator, creating: boolean): Partial<CareerStory> {
  const out: Partial<CareerStory> = {};
  const required = [
    ['title', 'Le titre est obligatoire.', 200],
    ['situation', 'Décrivez la situation.', 4000],
    ['task', 'Décrivez la tâche.', 4000],
    ['action', 'Décrivez les actions.', 4000],
    ['result', 'Décrivez le résultat.', 4000],
  ] as const;
  for (const [key, message, max] of required) {
    if (creating || v.has(key)) out[key] = v.requiredString(key, message, max);
  }
  const skills = v.optionalStringList('skills', 20, 40);
  if (skills !== undefined) out.skills = skills;
  return out;
}

function realInterviewFields(
  v: Validator,
  userId: string,
  creating: boolean,
): Partial<RealInterview> {
  const out: Partial<RealInterview> = {};
  const appId = validateApplicationId(v, userId);
  if (appId !== undefined) out.application_id = appId;
  const company = v.optionalString('company', 200);
  if (company !== undefined && company !== null) out.company = company;
  const date = v.optionalDate('date', { required: creating });
  if (date) out.date = date;
  const round = v.optionalInt('round_number', 1, 20);
  if (typeof round === 'number') out.round_number = round;
  const kind = v.enumValue('kind', REAL_INTERVIEW_KINDS, { required: creating });
  if (kind) out.kind = kind;
  for (const key of ['questions_asked', 'went_well', 'went_badly'] as const) {
    const value = v.optionalString(key, 5000);
    if (value !== undefined) out[key] = value;
  }
  const feeling = v.optionalInt('feeling', 1, 5, { nullable: true });
  if (feeling !== undefined) out.feeling = feeling;
  const outcome = v.enumValue('outcome', REAL_INTERVIEW_OUTCOMES);
  if (outcome) out.outcome = outcome;
  return out;
}

/**
 * Messages et limites du profil, identiques au backend (`hublot-core`,
 * `domain/profile.rs`) : le backend simulé doit refuser exactement ce que
 * refuse le vrai, avec les mêmes clés d'erreur.
 */
const PROFILE_MESSAGES = {
  required: 'Ce champ est obligatoire.',
  tooLong: 'Ce texte est trop long.',
  tooMany: "Cette liste contient trop d'éléments.",
  month: 'Format attendu : AAAA-MM.',
  year: "L'année doit être comprise entre 1950 et 2100.",
} as const;
const PROFILE_MAX_ITEMS = 50;

/**
 * `PUT /api/profile`. Comme le backend, une erreur dans une expérience, une
 * formation ou l'emploi actuel est rattachée au champ de premier niveau
 * (`education`, et non `education.2.year`), et un sous-champ facultatif vide
 * devient `null`.
 */
function validateProfile(body: Record<string, unknown>): { profile?: Profile; details: Details } {
  const v = new Validator(body);
  const situation = v.enumValue('situation', SITUATIONS) ?? 'job_seeking';
  const rawContracts = v.raw('contract_types') ?? [];
  if (!Array.isArray(rawContracts) || !rawContracts.every((c) => isOneOf(CONTRACT_TYPES, c))) {
    v.fail('contract_types', 'Valeur non reconnue.');
  }
  const level = v.enumValue('experience_level', EXPERIENCE_LEVELS, { nullable: true });
  const language = v.enumValue('interview_language', LANGUAGES) ?? 'fr';

  /** Texte nettoyé, `null` s'il est vide (ou obligatoire et absent : erreur). */
  const text = (key: string, value: unknown, max: number, required = false): string | null => {
    const trimmed = typeof value === 'string' ? value.trim() : '';
    if (!trimmed) {
      if (required) v.fail(key, PROFILE_MESSAGES.required);
      return null;
    }
    if ([...trimmed].length > max) v.fail(key, PROFILE_MESSAGES.tooLong);
    return trimmed;
  };
  const month = (key: string, value: unknown): string | null => {
    const cleaned = text(key, value, 7);
    if (cleaned !== null && !isMonth(cleaned)) v.fail(key, PROFILE_MESSAGES.month);
    return cleaned;
  };
  const items = (key: string): Record<string, unknown>[] => {
    const raw = v.raw(key) ?? [];
    if (!Array.isArray(raw)) {
      v.fail(key, 'Liste attendue.');
      return [];
    }
    if (raw.length > PROFILE_MAX_ITEMS) v.fail(key, PROFILE_MESSAGES.tooMany);
    return raw.map((item: unknown) => (item ?? {}) as Record<string, unknown>);
  };

  const targetRole = text('target_role', v.raw('target_role'), 200);
  const location = text('location', v.raw('location'), 200);
  const summary = text('summary', v.raw('summary'), 5000);

  const skills: string[] = [];
  const rawSkills = v.raw('skills') ?? [];
  if (!Array.isArray(rawSkills) || rawSkills.some((skill) => typeof skill !== 'string')) {
    v.fail('skills', 'Liste de textes attendue.');
  } else {
    for (const raw of rawSkills as string[]) {
      const skill = raw.trim();
      if (!skill) continue;
      if ([...skill].length > 80) {
        v.fail('skills', PROFILE_MESSAGES.tooLong);
        continue;
      }
      if (!skills.some((known) => known.toLowerCase() === skill.toLowerCase())) skills.push(skill);
    }
    if (skills.length > PROFILE_MAX_ITEMS) v.fail('skills', PROFILE_MESSAGES.tooMany);
  }

  const experiences: Experience[] = items('experiences').map((e) => ({
    title: text('experiences', e.title, 200, true) ?? '',
    company: text('experiences', e.company, 200),
    start_date: month('experiences', e.start_date),
    end_date: month('experiences', e.end_date),
    description: text('experiences', e.description, 5000),
  }));

  const education: Education[] = items('education').map((e) => {
    const year = e.year === null || e.year === undefined ? null : Number(e.year);
    if (year !== null && !(Number.isInteger(year) && year >= 1950 && year <= 2100)) {
      v.fail('education', PROFILE_MESSAGES.year);
    }
    return {
      degree: text('education', e.degree, 200, true) ?? '',
      school: text('education', e.school, 200),
      year,
    };
  });

  let currentJob: Profile['current_job'] = null;
  const rawJob = v.raw('current_job');
  if (rawJob !== null && rawJob !== undefined) {
    const job = rawJob as Record<string, unknown>;
    currentJob = {
      title: text('current_job', job.title, 200, true) ?? '',
      company: text('current_job', job.company, 200),
      since: month('current_job', job.since),
    };
  }

  if (!v.ok) return { details: v.details };
  return {
    details: {},
    profile: {
      situation,
      contract_types: Array.from(new Set(rawContracts as Profile['contract_types'])),
      target_role: targetRole,
      experience_level: level ?? null,
      location,
      skills,
      experiences,
      education,
      summary,
      current_job: currentJob,
      interview_language: language,
      updated_at: nowIso(),
    },
  };
}

// ---------------------------------------------------------------------------
// Simulations d'entretien
// ---------------------------------------------------------------------------

function ownedMock(userId: string, id: string): StoredMockInterview | undefined {
  return db().mockInterviews.find((m) => m.interview.id === id && m.user_id === userId);
}

function questionContext(user: StoredUser, mock: MockInterview) {
  const profile = db().profiles[user.id];
  const application = mock.application_id
    ? ownedApplication(user.id, mock.application_id)
    : undefined;
  return {
    name: firstName(user.display_name),
    role: profile?.target_role ?? (mock.language === 'en' ? 'professional' : 'professionnel'),
    company: application?.company ?? null,
    round: mock.target_round,
  };
}

/** Le contrat ne renvoie l'audio des questions que sur deux routes ; ailleurs, `null`. */
function withoutAudio(turn: Turn): Turn {
  return { ...turn, question_audio: null };
}

interface WavInfo {
  channels: number;
  sampleRate: number;
  bitsPerSample: number;
  format: number;
}

async function readWavHeader(file: Blob): Promise<WavInfo | null> {
  const header = new DataView(await file.slice(0, 44).arrayBuffer());
  if (header.byteLength < 44) return null;
  const text = (offset: number) =>
    String.fromCharCode(
      header.getUint8(offset),
      header.getUint8(offset + 1),
      header.getUint8(offset + 2),
      header.getUint8(offset + 3),
    );
  if (text(0) !== 'RIFF' || text(8) !== 'WAVE' || text(12) !== 'fmt ') return null;
  return {
    format: header.getUint16(20, true),
    channels: header.getUint16(22, true),
    sampleRate: header.getUint32(24, true),
    bitsPerSample: header.getUint16(34, true),
  };
}

// ---------------------------------------------------------------------------
// Handlers
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Assistant (Hublot dans la colonne de droite)
// ---------------------------------------------------------------------------

const ASSISTANT_TEXT_MAX = 4000;
const ASSISTANT_TITLE_MAX = 80;
const ASSISTANT_PAGES: readonly AssistantPage[] = [
  'dashboard',
  'applications',
  'application',
  'journal',
  'memory',
  'interviews',
  'interview_results',
  'settings',
  'other',
];

function assistantStore() {
  const s = db();
  s.assistantConversations ??= [];
  s.assistantMessages ??= [];
  return { conversations: s.assistantConversations, messages: s.assistantMessages };
}

/** Titre d'une conversation : sa première ligne, coupée sur un mot. */
function conversationTitle(text: string): string {
  const line =
    text
      .split('\n')
      .find((l) => l.trim() !== '')
      ?.trim() ?? '';
  if (line.length <= ASSISTANT_TITLE_MAX) return line;
  const cut = line.slice(0, ASSISTANT_TITLE_MAX - 1);
  const space = cut.lastIndexOf(' ');
  return `${(space > 20 ? cut.slice(0, space) : cut).trimEnd()}…`;
}

/** Réponse de démonstration, la même que celle du backend en mode démo. */
function demoAssistantAnswer(page: AssistantPage, displayName: string): string {
  const name = firstName(displayName);
  const greeting = name ? `Bonjour ${name}.` : 'Bonjour.';
  const advice: Record<AssistantPage, string> = {
    dashboard:
      "Commencez par les relances dues : un message court, qui rappelle le poste et une réalisation précise, suffit souvent.\n\n- Relancez les candidatures envoyées il y a plus d'une semaine.\n- Notez la date de relance dans chaque candidature.",
    applications:
      "Commencez par les relances dues : un message court, qui rappelle le poste et une réalisation précise, suffit souvent.\n\n- Relancez les candidatures envoyées il y a plus d'une semaine.\n- Notez la date de relance dans chaque candidature.",
    application:
      "Pour cette candidature, relisez l'offre et choisissez deux réalisations de votre mémoire de carrière qui y répondent. Vous pourrez ensuite lancer une simulation d'entretien sur ce poste.",
    journal:
      'Une note utile raconte une situation, ce que vous avez fait et le résultat obtenu. Hublot peut ensuite en tirer une réalisation au format STAR, sauf si la note est privée.',
    memory:
      'Une bonne réalisation tient en quatre temps : la situation, votre mission, vos actions et un résultat chiffré si possible. Gardez celles qui reviennent souvent dans les offres.',
    interviews:
      "Avant une simulation, choisissez le type d'entretien et la candidature visée. Après, reprenez la question la moins bien notée et préparez une meilleure réponse.",
    interview_results:
      "Avant une simulation, choisissez le type d'entretien et la candidature visée. Après, reprenez la question la moins bien notée et préparez une meilleure réponse.",
    settings:
      'Je peux vous aider à préparer une candidature, une relance ou un entretien à partir de vos données dans Hublot.',
    other:
      'Je peux vous aider à préparer une candidature, une relance ou un entretien à partir de vos données dans Hublot.',
  };
  return `${greeting} ${advice[page]}\n\nCeci est une réponse de démonstration : ajoutez votre clé Gemini dans les paramètres pour que je réponde vraiment.`;
}

function sse(event: string, data: unknown): string {
  return `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
}

export const handlers = [
  // --- Système -------------------------------------------------------------
  http.get('/api/health', () => json({ status: 'ok', database: 'ok' })),

  http.get('/api/config', () => {
    const { settings } = db();
    return json({
      app_name: 'Hublot',
      version: '0.1.0',
      linkedin_enabled: settings.linkedinEnabled,
      ai: {
        mock_mode: settings.mockMode,
      },
      interview: {
        max_answer_seconds: MAX_ANSWER_SECONDS,
        max_audio_bytes: MAX_AUDIO_BYTES,
        min_questions: MIN_QUESTIONS,
        max_questions: MAX_QUESTIONS,
      },
    });
  }),

  // --- Authentification ----------------------------------------------------
  http.post('/api/auth/register', async ({ request }) => {
    await latency(300);
    const body = await readJson(request);
    if (!body) return errors.badBody();
    const v = new Validator(body);
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    if (!isEmail(email)) v.fail('email', 'Adresse e-mail invalide.');
    const password = typeof body.password === 'string' ? body.password : '';
    if (password.length < 10)
      v.fail('password', 'Le mot de passe doit contenir au moins 10 caractères.');
    const displayName = typeof body.display_name === 'string' ? body.display_name.trim() : '';
    if (displayName.length < 1 || displayName.length > 80)
      v.fail('display_name', 'Indiquez un nom de 1 à 80 caractères.');
    if (!v.ok) return errors.validation(v.details);

    const s = db();
    if (s.users.some((u) => u.email === email)) {
      return apiError(409, 'CONFLICT', 'Un compte existe déjà avec cette adresse e-mail.');
    }
    const user: StoredUser = {
      id: uuid(),
      email,
      display_name: displayName,
      avatar_url: null,
      has_password: true,
      linkedin_connected: false,
      onboarding_completed: false,
      created_at: nowIso(),
      password,
    };
    s.users.push(user);
    s.profiles[user.id] = defaultProfile();
    s.ai[user.id] = defaultAi();
    const headers = openSession(user.id);
    commit();
    return json(publicUser(user), 201, headers);
  }),

  http.post('/api/auth/login', async ({ request }) => {
    await latency(300);
    const body = await readJson(request);
    if (!body) return errors.badBody();
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    const password = typeof body.password === 'string' ? body.password : '';
    const user = db().users.find((u) => u.email === email);
    if (!user || user.password === null || user.password !== password) {
      return apiError(401, 'UNAUTHENTICATED', 'Adresse e-mail ou mot de passe incorrect.');
    }
    const headers = openSession(user.id);
    commit();
    return json(publicUser(user), 200, headers);
  }),

  http.post(
    '/api/auth/logout',
    authed(({ cookies }) => noContent(closeSession(cookies))),
  ),

  http.get(
    '/api/auth/me',
    authed(({ user }) => json(publicUser(user))),
  ),

  http.post(
    '/api/auth/password',
    authed(async ({ request, user }) => {
      const body = await readJson(request);
      if (!body) return errors.badBody();
      const v = new Validator(body);
      const next = typeof body.new_password === 'string' ? body.new_password : '';
      if (next.length < 10)
        v.fail('new_password', 'Le mot de passe doit contenir au moins 10 caractères.');
      if (user.has_password) {
        const current = body.current_password;
        if (typeof current !== 'string' || current.length === 0) {
          v.fail('current_password', 'Saisissez votre mot de passe actuel.');
        } else if (current !== user.password) {
          v.fail('current_password', 'Le mot de passe actuel est incorrect.');
        }
      }
      if (!v.ok) return errors.validation(v.details);
      user.password = next;
      user.has_password = true;
      return noContent();
    }),
  ),

  http.get('/api/auth/linkedin/start', ({ request, cookies }) => {
    const s = db();
    if (!s.settings.linkedinEnabled) {
      return apiError(
        404,
        'LINKEDIN_DISABLED',
        "La connexion avec LinkedIn n'est pas configurée sur ce serveur.",
      );
    }
    const mode = new URL(request.url).searchParams.get('mode') === 'link' ? 'link' : 'login';
    const redirect = (query: string, headers: Record<string, string> = {}) =>
      new HttpResponse(null, {
        status: 302,
        headers: { Location: `/auth/linkedin/done?${query}`, ...headers },
      });

    if (mode === 'link') {
      const user = currentUser(cookies);
      if (!user) return errors.unauthenticated();
      user.linkedin_connected = true;
      commit();
      return redirect('status=success&new_user=false&mode=link');
    }
    // Connexion simulée : un compte LinkedIn de démonstration, sans mot de passe.
    const email = 'camille.leroy@example.com';
    let user = s.users.find((u) => u.email === email);
    const isNew = !user;
    if (!user) {
      user = {
        id: uuid(),
        email,
        display_name: 'Camille Leroy',
        avatar_url: null,
        has_password: false,
        linkedin_connected: true,
        onboarding_completed: false,
        created_at: nowIso(),
        password: null,
      };
      s.users.push(user);
      s.profiles[user.id] = defaultProfile();
      s.ai[user.id] = defaultAi();
    }
    const headers = openSession(user.id) as Record<string, string>;
    commit();
    return redirect(`status=success&new_user=${String(isNew)}&mode=login`, headers);
  }),

  http.get(
    '/api/auth/linkedin/callback',
    () =>
      new HttpResponse(null, {
        status: 302,
        headers: { Location: '/auth/linkedin/done?status=error&code=LINKEDIN_DISABLED' },
      }),
  ),

  http.delete(
    '/api/auth/linkedin',
    authed(({ user }) => {
      if (!user.has_password) {
        return apiError(
          409,
          'CANNOT_UNLINK_ONLY_LOGIN',
          "Définissez d'abord un mot de passe : LinkedIn est aujourd'hui votre seul moyen de connexion.",
        );
      }
      user.linkedin_connected = false;
      return noContent();
    }),
  ),

  // --- Profil et onboarding ------------------------------------------------
  http.get(
    '/api/profile',
    authed(({ user }) => json(db().profiles[user.id] ?? defaultProfile())),
  ),

  http.put(
    '/api/profile',
    authed(async ({ request, user }) => {
      const body = await readJson(request);
      if (!body) return errors.badBody();
      const { profile, details } = validateProfile(body);
      if (!profile) return errors.validation(details);
      db().profiles[user.id] = profile;
      return json(profile);
    }),
  ),

  http.patch(
    '/api/account',
    authed(async ({ request, user }) => {
      const body = await readJson(request);
      if (!body) return errors.badBody();
      if ('display_name' in body) {
        const name = typeof body.display_name === 'string' ? body.display_name.trim() : '';
        if (name.length < 1 || name.length > 80) {
          return errors.validation({ display_name: 'Indiquez un nom de 1 à 80 caractères.' });
        }
        user.display_name = name;
      }
      return json(publicUser(user));
    }),
  ),

  http.post(
    '/api/onboarding/complete',
    authed(({ user }) => {
      user.onboarding_completed = true;
      return json(publicUser(user));
    }),
  ),

  // --- Réglages IA ---------------------------------------------------------
  http.get(
    '/api/ai/settings',
    authed(({ user }) => json(aiView(user.id))),
  ),

  http.put(
    '/api/ai/settings',
    authed(async ({ request, user }) => {
      const body = await readJson(request);
      if (!body) return errors.badBody();
      const ai = aiOf(user.id);
      if (body.provider === 'local') {
        return apiError(
          400,
          'LOCAL_AI_DESKTOP_ONLY',
          "L'IA locale n'est disponible que dans l'application Windows et macOS.",
        );
      }
      if (body.provider === 'own_key') {
        const key = typeof body.api_key === 'string' ? body.api_key.trim() : '';
        if (!key && !ai.api_key)
          return errors.validation({ api_key: 'Saisissez votre clé Gemini.' });
        if (key) {
          await latency(700); // Test de la clé « auprès de Google ».
          if (!GEMINI_KEY.test(key)) {
            return apiError(
              400,
              'AI_KEY_INVALID',
              'Google a refusé cette clé. Vérifiez-la dans Google AI Studio, puis réessayez.',
            );
          }
          ai.api_key = key;
        }
        ai.provider = 'own_key';
        return json(aiView(user.id));
      }
      return errors.validation({ provider: 'Valeur non reconnue.' });
    }),
  ),

  http.delete(
    '/api/ai/settings/key',
    authed(({ user }) => {
      const ai = aiOf(user.id);
      ai.api_key = null;
      ai.provider = 'own_key';
      return json(aiView(user.id));
    }),
  ),

  // --- Candidatures --------------------------------------------------------
  http.get(
    '/api/applications',
    authed(({ request, user }) => {
      const url = new URL(request.url);
      const status = url.searchParams.get('status');
      const contract = url.searchParams.get('contract_type');
      const q = searchable(url.searchParams.get('q'));
      const sort = url.searchParams.get('sort') ?? 'updated_desc';
      let items = db().applications.filter((a) => a.user_id === user.id);
      if (status) items = items.filter((a) => a.status === status);
      if (contract) items = items.filter((a) => a.contract_type === contract);
      if (q) {
        items = items.filter((a) =>
          [a.company, a.job_title, a.location, a.notes, a.offer_text].some((f) =>
            searchable(f).includes(q),
          ),
        );
      }
      items = [...items].sort((a, b) => {
        if (sort === 'created_desc') return b.created_at.localeCompare(a.created_at);
        if (sort === 'follow_up_asc') {
          if (a.follow_up_at === b.follow_up_at) return 0;
          if (a.follow_up_at === null) return 1;
          if (b.follow_up_at === null) return -1;
          return a.follow_up_at.localeCompare(b.follow_up_at);
        }
        return b.updated_at.localeCompare(a.updated_at);
      });
      return json(paginate(items.map(strip), url));
    }),
  ),

  http.post(
    '/api/applications',
    authed(async ({ request, user }) => {
      await latency(250);
      const body = await readJson(request);
      if (!body) return errors.badBody();
      const v = new Validator(body);
      const fields = applicationFields(v, true);
      if (!v.ok) return errors.validation(v.details);
      const now = nowIso();
      const application: Owned<Application> = {
        id: uuid(),
        user_id: user.id,
        company: '',
        job_title: '',
        contract_type: null,
        source: null,
        offer_url: null,
        offer_text: null,
        location: null,
        remote_policy: null,
        salary: null,
        status: 'wishlist',
        applied_at: null,
        follow_up_at: null,
        notes: null,
        match_analysis: null,
        created_at: now,
        updated_at: now,
        ...fields,
      };
      db().applications.push(application);
      return json(strip(application), 201);
    }),
  ),

  http.get(
    '/api/applications/:id',
    authed(({ params, user }) => {
      const application = ownedApplication(user.id, param(params, 'id'));
      return application ? json(strip(application)) : errors.notFound('Cette candidature');
    }),
  ),

  http.patch(
    '/api/applications/:id',
    authed(async ({ request, params, user }) => {
      const application = ownedApplication(user.id, param(params, 'id'));
      if (!application) return errors.notFound('Cette candidature');
      const body = await readJson(request);
      if (!body) return errors.badBody();
      const v = new Validator(body);
      const fields = applicationFields(v, false);
      if (!v.ok) return errors.validation(v.details);
      Object.assign(application, fields, { updated_at: nowIso() });
      return json(strip(application));
    }),
  ),

  http.delete(
    '/api/applications/:id',
    authed(({ params, user }) => {
      const id = param(params, 'id');
      const s = db();
      if (!ownedApplication(user.id, id)) return errors.notFound('Cette candidature');
      s.applications = s.applications.filter((a) => a.id !== id);
      for (const note of s.notes) if (note.application_id === id) note.application_id = null;
      for (const ri of s.realInterviews) if (ri.application_id === id) ri.application_id = null;
      for (const mock of s.mockInterviews)
        if (mock.interview.application_id === id) mock.interview.application_id = null;
      return noContent();
    }),
  ),

  http.post(
    '/api/applications/:id/analyze',
    authed(async ({ params, user }) => {
      const application = ownedApplication(user.id, param(params, 'id'));
      if (!application) return errors.notFound('Cette candidature');
      if (!application.offer_text && !application.job_title) {
        return errors.validation({
          offer_text: "Ajoutez le texte de l'offre ou l'intitulé du poste.",
        });
      }
      const blocked = consumeAi(user.id);
      if (blocked) return blocked;
      await latency(1200);
      application.match_analysis = analyzeOffer(
        db().profiles[user.id] ?? defaultProfile(),
        application,
      );
      application.updated_at = nowIso();
      return json(strip(application));
    }),
  ),

  // --- Journal de bord -----------------------------------------------------
  http.get(
    '/api/notes',
    authed(({ request, user }) => {
      const url = new URL(request.url);
      const kind = url.searchParams.get('kind');
      const appId = url.searchParams.get('application_id');
      const q = searchable(url.searchParams.get('q'));
      let items = db().notes.filter((n) => n.user_id === user.id);
      if (kind) items = items.filter((n) => n.kind === kind);
      if (appId) items = items.filter((n) => n.application_id === appId);
      if (q)
        items = items.filter((n) =>
          [n.title, n.content, n.tags.join(' ')].some((f) => searchable(f).includes(q)),
        );
      items = [...items].sort((a, b) => b.updated_at.localeCompare(a.updated_at));
      return json(paginate(items.map(strip), url));
    }),
  ),

  http.post(
    '/api/notes',
    authed(async ({ request, user }) => {
      const body = await readJson(request);
      if (!body) return errors.badBody();
      const v = new Validator(body);
      const fields = noteFields(v, user.id, true);
      if (!v.ok) return errors.validation(v.details);
      const now = nowIso();
      const note: Owned<Note> = {
        id: uuid(),
        user_id: user.id,
        title: '',
        content: '',
        kind: 'general',
        application_id: null,
        is_private: false,
        tags: [],
        stories_extracted_at: null,
        created_at: now,
        updated_at: now,
        ...fields,
      };
      db().notes.push(note);
      return json(strip(note), 201);
    }),
  ),

  http.get(
    '/api/notes/:id',
    authed(({ params, user }) => {
      const note = db().notes.find((n) => n.id === param(params, 'id') && n.user_id === user.id);
      return note ? json(strip(note)) : errors.notFound('Cette note');
    }),
  ),

  http.patch(
    '/api/notes/:id',
    authed(async ({ request, params, user }) => {
      const note = db().notes.find((n) => n.id === param(params, 'id') && n.user_id === user.id);
      if (!note) return errors.notFound('Cette note');
      const body = await readJson(request);
      if (!body) return errors.badBody();
      const v = new Validator(body);
      const fields = noteFields(v, user.id, false);
      if (!v.ok) return errors.validation(v.details);
      Object.assign(note, fields, { updated_at: nowIso() });
      return json(strip(note));
    }),
  ),

  http.delete(
    '/api/notes/:id',
    authed(({ params, user }) => {
      const s = db();
      const id = param(params, 'id');
      if (!s.notes.some((n) => n.id === id && n.user_id === user.id))
        return errors.notFound('Cette note');
      s.notes = s.notes.filter((n) => n.id !== id);
      return noContent();
    }),
  ),

  http.post(
    '/api/notes/:id/extract-stories',
    authed(async ({ params, user }) => {
      const s = db();
      const note = s.notes.find((n) => n.id === param(params, 'id') && n.user_id === user.id);
      if (!note) return errors.notFound('Cette note');
      if (note.is_private) {
        return apiError(
          403,
          'NOTE_PRIVATE',
          "Cette note est privée : elle n'est jamais envoyée à l'IA.",
        );
      }
      const blocked = consumeAi(user.id);
      if (blocked) return blocked;
      await latency(1200);
      const now = nowIso();
      const created = extractStories(note).map((story) => ({
        ...story,
        id: uuid(),
        user_id: user.id,
        created_at: now,
        updated_at: now,
      }));
      s.stories.push(...created);
      note.stories_extracted_at = now;
      return json({ items: created.map(strip) }, 201);
    }),
  ),

  // --- Mémoire de carrière -------------------------------------------------
  http.get(
    '/api/stories',
    authed(({ request, user }) => {
      const url = new URL(request.url);
      const q = searchable(url.searchParams.get('q'));
      let items = db().stories.filter((st) => st.user_id === user.id);
      if (q) {
        items = items.filter((st) =>
          [st.title, st.situation, st.task, st.action, st.result, st.skills.join(' ')].some((f) =>
            searchable(f).includes(q),
          ),
        );
      }
      items = [...items].sort((a, b) => b.updated_at.localeCompare(a.updated_at));
      return json(paginate(items.map(strip), url));
    }),
  ),

  http.post(
    '/api/stories',
    authed(async ({ request, user }) => {
      const body = await readJson(request);
      if (!body) return errors.badBody();
      const v = new Validator(body);
      const fields = storyFields(v, true);
      if (!v.ok) return errors.validation(v.details);
      const now = nowIso();
      const story: Owned<CareerStory> = {
        id: uuid(),
        user_id: user.id,
        title: '',
        situation: '',
        task: '',
        action: '',
        result: '',
        skills: [],
        source_note_id: null,
        created_at: now,
        updated_at: now,
        ...fields,
      };
      db().stories.push(story);
      return json(strip(story), 201);
    }),
  ),

  http.get(
    '/api/stories/:id',
    authed(({ params, user }) => {
      const story = db().stories.find(
        (st) => st.id === param(params, 'id') && st.user_id === user.id,
      );
      return story ? json(strip(story)) : errors.notFound('Cette réalisation');
    }),
  ),

  http.patch(
    '/api/stories/:id',
    authed(async ({ request, params, user }) => {
      const story = db().stories.find(
        (st) => st.id === param(params, 'id') && st.user_id === user.id,
      );
      if (!story) return errors.notFound('Cette réalisation');
      const body = await readJson(request);
      if (!body) return errors.badBody();
      const v = new Validator(body);
      const fields = storyFields(v, false);
      if (!v.ok) return errors.validation(v.details);
      Object.assign(story, fields, { updated_at: nowIso() });
      return json(strip(story));
    }),
  ),

  http.delete(
    '/api/stories/:id',
    authed(({ params, user }) => {
      const s = db();
      const id = param(params, 'id');
      if (!s.stories.some((st) => st.id === id && st.user_id === user.id))
        return errors.notFound('Cette réalisation');
      s.stories = s.stories.filter((st) => st.id !== id);
      return noContent();
    }),
  ),

  // --- Entretiens réels ----------------------------------------------------
  http.get(
    '/api/real-interviews',
    authed(({ request, user }) => {
      const url = new URL(request.url);
      const appId = url.searchParams.get('application_id');
      let items = db().realInterviews.filter((ri) => ri.user_id === user.id);
      if (appId) items = items.filter((ri) => ri.application_id === appId);
      items = [...items].sort((a, b) => b.date.localeCompare(a.date));
      return json(paginate(items.map(strip), url));
    }),
  ),

  http.post(
    '/api/real-interviews',
    authed(async ({ request, user }) => {
      const body = await readJson(request);
      if (!body) return errors.badBody();
      const v = new Validator(body);
      const fields = realInterviewFields(v, user.id, true);
      const application = fields.application_id
        ? ownedApplication(user.id, fields.application_id)
        : undefined;
      const company = fields.company ?? application?.company;
      if (!company) v.fail('company', "L'entreprise est obligatoire sans candidature liée.");
      if (!v.ok) return errors.validation(v.details);
      const now = nowIso();
      const interview: Owned<RealInterview> = {
        id: uuid(),
        user_id: user.id,
        application_id: null,
        company: company ?? '',
        date: todayIso(),
        round_number: 1,
        kind: 'other',
        questions_asked: null,
        went_well: null,
        went_badly: null,
        feeling: null,
        outcome: 'pending',
        created_at: now,
        updated_at: now,
        ...fields,
      };
      interview.company = company ?? '';
      db().realInterviews.push(interview);
      return json(strip(interview), 201);
    }),
  ),

  http.get(
    '/api/real-interviews/:id',
    authed(({ params, user }) => {
      const ri = db().realInterviews.find(
        (r) => r.id === param(params, 'id') && r.user_id === user.id,
      );
      return ri ? json(strip(ri)) : errors.notFound('Cet entretien');
    }),
  ),

  http.patch(
    '/api/real-interviews/:id',
    authed(async ({ request, params, user }) => {
      const ri = db().realInterviews.find(
        (r) => r.id === param(params, 'id') && r.user_id === user.id,
      );
      if (!ri) return errors.notFound('Cet entretien');
      const body = await readJson(request);
      if (!body) return errors.badBody();
      const v = new Validator(body);
      const fields = realInterviewFields(v, user.id, false);
      if (!v.ok) return errors.validation(v.details);
      Object.assign(ri, fields, { updated_at: nowIso() });
      return json(strip(ri));
    }),
  ),

  http.delete(
    '/api/real-interviews/:id',
    authed(({ params, user }) => {
      const s = db();
      const id = param(params, 'id');
      if (!s.realInterviews.some((r) => r.id === id && r.user_id === user.id))
        return errors.notFound('Cet entretien');
      s.realInterviews = s.realInterviews.filter((r) => r.id !== id);
      return noContent();
    }),
  ),

  // --- Simulations d'entretien ---------------------------------------------
  http.get(
    '/api/mock-interviews',
    authed(({ request, user }) => {
      const url = new URL(request.url);
      const status = url.searchParams.get('status');
      let items = db()
        .mockInterviews.filter((m) => m.user_id === user.id)
        .map((m) => m.interview);
      if (status) items = items.filter((m) => m.status === status);
      items = [...items].sort((a, b) => b.started_at.localeCompare(a.started_at));
      return json(paginate(items, url));
    }),
  ),

  http.post(
    '/api/mock-interviews',
    authed(async ({ request, user }) => {
      const body = await readJson(request);
      if (!body) return errors.badBody();
      const v = new Validator(body);
      const kind = v.enumValue('kind', MOCK_KINDS, { required: true });
      const difficulty = v.enumValue('difficulty', MOCK_DIFFICULTIES) ?? 'standard';
      const count = v.optionalInt('question_count', MIN_QUESTIONS, MAX_QUESTIONS) ?? 6;
      const appId = validateApplicationId(v, user.id) ?? null;
      const language: Language =
        v.enumValue('language', LANGUAGES) ?? db().profiles[user.id]?.interview_language ?? 'fr';
      if (!v.ok || !kind) return errors.validation(v.details);

      const blocked = consumeAi(user.id);
      if (blocked) return blocked;
      await latency(600);

      const linkedRounds = appId
        ? db()
            .realInterviews.filter((r) => r.user_id === user.id && r.application_id === appId)
            .map((r) => r.round_number)
        : [];
      const interview: MockInterview = {
        id: uuid(),
        application_id: appId,
        kind,
        difficulty,
        question_count: count,
        language,
        target_round: linkedRounds.length > 0 ? Math.max(...linkedRounds) + 1 : 1,
        interviewer: interviewerFor(kind, language),
        status: 'in_progress',
        current_index: 0,
        overall_score: null,
        started_at: nowIso(),
        ended_at: null,
      };
      const turn: Turn = {
        index: 0,
        question_text: questionFor(kind, language, 0, questionContext(user, interview)),
        question_audio: null,
        answer_transcript: null,
        answer_mode: null,
        answer_duration_ms: null,
      };
      db().mockInterviews.push({ user_id: user.id, interview, turns: [turn], evaluation: null });
      return json({ interview, turn }, 201);
    }),
  ),

  http.get(
    '/api/mock-interviews/:id',
    authed(({ params, user }) => {
      const stored = ownedMock(user.id, param(params, 'id'));
      if (!stored) return errors.notFound('Cet entretien');
      return json({
        ...stored.interview,
        turns: stored.turns.map(withoutAudio),
        evaluation: stored.evaluation,
      });
    }),
  ),

  http.post(
    '/api/mock-interviews/:id/answer',
    authed(async ({ request, params, user }) => {
      const stored = ownedMock(user.id, param(params, 'id'));
      if (!stored) return errors.notFound('Cet entretien');
      const { interview } = stored;
      if (interview.status !== 'in_progress') {
        return apiError(
          409,
          'INTERVIEW_FINISHED',
          "Cet entretien est terminé : la réponse n'a pas été enregistrée.",
        );
      }
      let form: FormData;
      try {
        form = await request.formData();
      } catch {
        return errors.validation({ index: 'Requête multipart/form-data attendue.' });
      }
      const rawIndex = form.get('index');
      const index = typeof rawIndex === 'string' ? Number(rawIndex) : Number.NaN;
      if (!Number.isInteger(index))
        return errors.validation({ index: "L'index de la question est obligatoire." });
      if (index !== interview.current_index) {
        return errors.validation({ index: "Cette question n'est plus la question en cours." });
      }
      const rawDuration = form.get('duration_ms');
      const duration =
        typeof rawDuration === 'string' && rawDuration !== ''
          ? Math.round(Number(rawDuration))
          : null;

      const audio = form.get('audio');
      const text = form.get('text');
      let transcript: string;
      let mode: Turn['answer_mode'];
      if (audio !== null && typeof audio !== 'string') {
        if (audio.size > MAX_AUDIO_BYTES) {
          return apiError(
            413,
            'PAYLOAD_TOO_LARGE',
            'Votre réponse audio est trop longue pour être envoyée.',
          );
        }
        const wav = await readWavHeader(audio);
        if (
          !wav ||
          wav.format !== 1 ||
          wav.channels !== 1 ||
          wav.sampleRate !== 16000 ||
          wav.bitsPerSample !== 16
        ) {
          return apiError(
            415,
            'UNSUPPORTED_MEDIA',
            'Format audio non pris en charge : WAV mono 16 kHz 16 bits attendu.',
          );
        }
        transcript = demoTranscript(
          Number.isFinite(duration) ? duration : null,
          interview.language,
        );
        mode = 'voice';
      } else if (typeof text === 'string' && text.trim().length > 0) {
        transcript = text.trim();
        mode = 'text';
      } else {
        return errors.validation({ text: 'Répondez à voix haute ou par écrit.' });
      }

      const blocked = consumeAi(user.id);
      if (blocked) return blocked;
      await latency(700);

      const current = stored.turns[index];
      if (!current) return errors.notFound('Cette question');
      current.answer_transcript = transcript;
      current.answer_mode = mode;
      current.answer_duration_ms = duration !== null && Number.isFinite(duration) ? duration : null;
      interview.current_index = index + 1;

      let next: Turn | null = null;
      if (interview.current_index < interview.question_count) {
        next = {
          index: interview.current_index,
          question_text: nextQuestion(
            interview.kind,
            interview.language,
            interview.difficulty,
            interview.current_index,
            transcript,
            isFollowUp(current.question_text),
            questionContext(user, interview),
          ),
          question_audio: null,
          answer_transcript: null,
          answer_mode: null,
          answer_duration_ms: null,
        };
        stored.turns.push(next);
      }
      return json({ answered_turn: current, next_turn: next, is_last: next === null });
    }),
  ),

  http.post(
    '/api/mock-interviews/:id/finish',
    authed(async ({ params, user }) => {
      const stored = ownedMock(user.id, param(params, 'id'));
      if (!stored) return errors.notFound('Cet entretien');
      const { interview } = stored;
      if (interview.status !== 'in_progress')
        return json({ interview, evaluation: stored.evaluation });

      const answered = stored.turns.filter((t) => t.answer_transcript !== null);
      if (answered.length === 0) {
        interview.status = 'abandoned';
        interview.ended_at = nowIso();
        stored.turns = [];
        return json({ interview, evaluation: null });
      }
      const blocked = consumeAi(user.id);
      if (blocked) return blocked;
      await latency(2500); // Délibération.
      const evaluation = evaluate(interview.kind, stored.turns);
      stored.turns = stored.turns.filter((t) => t.answer_transcript !== null);
      stored.evaluation = evaluation;
      interview.status = 'completed';
      interview.overall_score = evaluation.overall_score;
      interview.ended_at = nowIso();
      return json({ interview, evaluation });
    }),
  ),

  http.delete(
    '/api/mock-interviews/:id',
    authed(({ params, user }) => {
      const s = db();
      const id = param(params, 'id');
      if (!ownedMock(user.id, id)) return errors.notFound('Cet entretien');
      s.mockInterviews = s.mockInterviews.filter((m) => m.interview.id !== id);
      return noContent();
    }),
  ),

  // --- Tableau de bord et progression --------------------------------------
  http.get(
    '/api/dashboard',
    authed(({ user }) => {
      const s = db();
      const today = todayIso();
      const apps = s.applications.filter((a) => a.user_id === user.id);
      const byStatus = Object.fromEntries(APPLICATION_STATUSES.map((st) => [st, 0])) as Record<
        ApplicationStatus,
        number
      >;
      for (const a of apps) byStatus[a.status] += 1;
      // Comme le backend : la simulation la plus récente, quel que soit son statut.
      const mocks = s.mockInterviews
        .filter((m) => m.user_id === user.id)
        .map((m) => m.interview)
        .sort((a, b) => b.started_at.localeCompare(a.started_at));
      const weekAgo = Date.now() - 7 * 24 * 3600 * 1000;
      const dashboard: Dashboard = {
        applications_by_status: byStatus,
        follow_ups_due: apps
          .filter(
            (a) => a.status === 'applied' && a.follow_up_at !== null && a.follow_up_at <= today,
          )
          .sort((a, b) => (a.follow_up_at ?? '').localeCompare(b.follow_up_at ?? ''))
          .map(strip),
        upcoming_real_interviews: s.realInterviews
          .filter((r) => r.user_id === user.id && r.date >= today)
          .sort((a, b) => a.date.localeCompare(b.date))
          .slice(0, 5)
          .map(strip),
        last_mock_interview: mocks[0] ?? null,
        stories_count: s.stories.filter((st) => st.user_id === user.id).length,
        notes_this_week: s.notes.filter(
          (n) => n.user_id === user.id && Date.parse(n.created_at) >= weekAgo,
        ).length,
      };
      return json(dashboard);
    }),
  ),

  http.get(
    '/api/stats/progress',
    authed(({ user }) => {
      const completed = db()
        .mockInterviews.filter(
          (m) => m.user_id === user.id && m.interview.status === 'completed' && m.evaluation,
        )
        .sort((a, b) => (a.interview.ended_at ?? '').localeCompare(b.interview.ended_at ?? ''));
      const sums = new Map<string, { label: string; total: number; count: number }>();
      for (const m of completed) {
        for (const c of m.evaluation?.criteria ?? []) {
          const entry = sums.get(c.key) ?? {
            label: c.label || criterionLabels[c.key],
            total: 0,
            count: 0,
          };
          entry.total += c.score;
          entry.count += 1;
          sums.set(c.key, entry);
        }
      }
      const scores = completed.map((m) => m.interview.overall_score ?? 0);
      const mean = (values: number[]) => values.reduce((a, b) => a + b, 0) / values.length;
      const last3 = scores.slice(-3);
      const previous3 = scores.slice(-6, -3);
      const stats: ProgressStats = {
        interviews: completed.map((m) => ({
          id: m.interview.id,
          kind: m.interview.kind,
          overall_score: m.interview.overall_score ?? 0,
          ended_at: m.interview.ended_at ?? m.interview.started_at,
        })),
        criteria_averages: Array.from(sums.entries()).map(([key, e]) => ({
          key: key as ProgressStats['criteria_averages'][number]['key'],
          label: e.label,
          average: Math.round(e.total / e.count),
        })),
        trend: scores.length >= 4 ? Math.round(mean(last3) - mean(previous3)) : null,
      };
      return json(stats);
    }),
  ),

  // --- Assistant -------------------------------------------------------------
  http.get(
    '/api/assistant/conversations',
    authed(({ request, user }) => {
      const { conversations } = assistantStore();
      const mine = conversations
        .filter((c) => c.user_id === user.id)
        .sort((a, b) => b.updated_at.localeCompare(a.updated_at))
        .map(strip);
      return json(paginate(mine, new URL(request.url)));
    }),
  ),

  http.get(
    '/api/assistant/conversations/:id',
    authed(({ params, user }) => {
      const { conversations, messages } = assistantStore();
      const id = param(params, 'id');
      const conversation = conversations.find((c) => c.id === id && c.user_id === user.id);
      if (!conversation) return errors.notFound('Cette conversation');
      return json({
        ...strip(conversation),
        messages: messages.filter((m) => m.conversation_id === id).map(strip),
      });
    }),
  ),

  http.delete(
    '/api/assistant/conversations/:id',
    authed(({ params, user }) => {
      const s = db();
      const { conversations } = assistantStore();
      const id = param(params, 'id');
      if (!conversations.some((c) => c.id === id && c.user_id === user.id)) {
        return errors.notFound('Cette conversation');
      }
      s.assistantConversations = conversations.filter((c) => c.id !== id);
      s.assistantMessages = (s.assistantMessages ?? []).filter((m) => m.conversation_id !== id);
      return noContent();
    }),
  ),

  http.post(
    '/api/assistant/messages',
    authed(async ({ request, user }) => {
      const body = await readJson(request);
      if (!body) return errors.badBody();
      const details: Details = {};
      const text = typeof body.text === 'string' ? body.text.trim() : '';
      if (!text) details.text = 'Ce champ est obligatoire.';
      else if (text.length > ASSISTANT_TEXT_MAX)
        details.text = `${ASSISTANT_TEXT_MAX} caractères au maximum.`;
      const pageRef = body.page as { kind?: unknown } | null | undefined;
      let kind: AssistantPage = 'other';
      if (pageRef) {
        if (isOneOf(ASSISTANT_PAGES, pageRef.kind)) kind = pageRef.kind;
        else details.page = 'Page inconnue.';
      }
      if (Object.keys(details).length) return errors.validation(details);

      const { conversations, messages } = assistantStore();
      const requested = typeof body.conversation_id === 'string' ? body.conversation_id : null;
      let conversation = requested
        ? conversations.find((c) => c.id === requested && c.user_id === user.id)
        : undefined;
      if (requested && !conversation) return errors.notFound('Cette conversation');
      const noAi = consumeAi(user.id);
      if (noAi) return noAi;

      const now = nowIso();
      if (!conversation) {
        conversation = {
          id: uuid(),
          user_id: user.id,
          title: conversationTitle(text),
          created_at: now,
          updated_at: now,
        };
        conversations.push(conversation);
      }
      const question: AssistantMessage & { user_id: string } = {
        id: uuid(),
        user_id: user.id,
        conversation_id: conversation.id,
        role: 'user',
        content: text,
        page: kind,
        created_at: now,
      };
      messages.push(question);
      conversation.updated_at = now;
      commit();

      const answerText = demoAssistantAnswer(kind, user.display_name);
      const pieces = answerText.split(/(?<= )/);
      const owner = conversation;
      const encoder = new TextEncoder();
      const stream = new ReadableStream<Uint8Array>({
        async start(controller) {
          const conversationView: AssistantConversation = strip(owner);
          controller.enqueue(
            encoder.encode(
              sse('start', { conversation: conversationView, message: strip(question) }),
            ),
          );
          await latency(400);
          for (const piece of pieces) {
            controller.enqueue(encoder.encode(sse('delta', { text: piece })));
            await latency(25);
          }
          const answer: AssistantMessage & { user_id: string } = {
            id: uuid(),
            user_id: user.id,
            conversation_id: owner.id,
            role: 'assistant',
            content: answerText,
            page: null,
            created_at: nowIso(),
          };
          assistantStore().messages.push(answer);
          owner.updated_at = answer.created_at;
          commit();
          controller.enqueue(encoder.encode(sse('done', { message: strip(answer) })));
          controller.close();
        },
      });
      return new HttpResponse(stream, {
        status: 200,
        headers: { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' },
      });
    }),
  ),

  // --- Données personnelles (RGPD) -----------------------------------------
  http.get(
    '/api/account/export',
    authed(({ user }) => {
      const s = db();
      const mine = <T extends { user_id: string }>(list: T[]) =>
        list.filter((x) => x.user_id === user.id).map(strip);
      const ai = aiOf(user.id);
      const payload = {
        exported_at: nowIso(),
        user: publicUser(user),
        profile: s.profiles[user.id] ?? null,
        ai_settings: { provider: ai.provider, has_own_key: ai.api_key !== null },
        applications: mine(s.applications),
        notes: mine(s.notes),
        stories: mine(s.stories),
        real_interviews: mine(s.realInterviews),
        mock_interviews: s.mockInterviews
          .filter((m) => m.user_id === user.id)
          .map((m) => ({
            ...m.interview,
            turns: m.turns.map(withoutAudio),
            evaluation: m.evaluation,
          })),
        assistant_conversations: assistantStore()
          .conversations.filter((c) => c.user_id === user.id)
          .map((c) => ({
            ...strip(c),
            messages: assistantStore()
              .messages.filter((m) => m.conversation_id === c.id)
              .map(strip),
          })),
      };
      return new HttpResponse(JSON.stringify(payload, null, 2), {
        status: 200,
        headers: {
          'Content-Type': 'application/json',
          'Content-Disposition': 'attachment; filename="hublot-export.json"',
        },
      });
    }),
  ),

  http.delete(
    '/api/account',
    authed(async ({ request, cookies, user }) => {
      const body = await readJson(request);
      if (!body || body.confirm !== 'SUPPRIMER') {
        return errors.validation({ confirm: 'Saisissez SUPPRIMER pour confirmer la suppression.' });
      }
      const s = db();
      const headers = closeSession(cookies);
      s.users = s.users.filter((u) => u.id !== user.id);
      delete s.profiles[user.id];
      delete s.ai[user.id];
      s.applications = s.applications.filter((x) => x.user_id !== user.id);
      s.notes = s.notes.filter((x) => x.user_id !== user.id);
      s.stories = s.stories.filter((x) => x.user_id !== user.id);
      s.realInterviews = s.realInterviews.filter((x) => x.user_id !== user.id);
      s.mockInterviews = s.mockInterviews.filter((x) => x.user_id !== user.id);
      s.assistantConversations = assistantStore().conversations.filter(
        (x) => x.user_id !== user.id,
      );
      s.assistantMessages = assistantStore().messages.filter((x) => x.user_id !== user.id);
      for (const [token, userId] of Object.entries(s.sessions))
        if (userId === user.id) delete s.sessions[token];
      return noContent(headers);
    }),
  ),
];
