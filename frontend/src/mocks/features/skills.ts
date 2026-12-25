/**
 * Suivi des compétences du backend simulé (contrat, section 4.13). Les règles
 * sont celles du backend (`hublot-core`, `domain/skill.rs`).
 */
import { http, HttpResponse, type HttpHandler } from 'msw';
import type { Application, PlanStep, Skill, SkillStatus, SkillsOverview } from '../../api/types';
import { isOneOf, OPEN_STATUSES, SKILL_STATUSES } from '../../lib/enums';
import { db, defaultProfile, type StoredSkill } from '../db';
import { skillKey } from '../skillKey';
import { nowIso } from '../time';
import { authed, consumeAi, errors, json, latency, noContent, param, readJson } from '../toolkit';
import { Validator } from '../validation';

const PROFILE_MAX_SKILLS = 50;

function openApplications(userId: string): Application[] {
  return db().applications.filter((a) => a.user_id === userId && isOneOf(OPEN_STATUSES, a.status));
}

function trackedOf(userId: string) {
  const s = db();
  return (s.trackedSkills ??= []).filter((skill) => skill.user_id === userId);
}

/** Résumé des simulations terminées qui travaillaient chaque compétence. */
function practiceOf(userId: string): Map<string, Skill['practice']> {
  const practice = new Map<string, Skill['practice']>();
  const finished = db()
    .mockInterviews.filter((m) => m.user_id === userId && m.interview.ended_at !== null)
    .sort((a, b) => (a.interview.ended_at ?? '').localeCompare(b.interview.ended_at ?? ''));
  for (const { interview, evaluation } of finished)
    for (const { name, score } of evaluation?.skills ?? []) {
      const known = practice.get(skillKey(name));
      practice.set(skillKey(name), {
        count: (known?.count ?? 0) + 1,
        last_score: score,
        best_score: Math.max(known?.best_score ?? 0, score),
        last_at: interview.ended_at ?? '',
      });
    }
  return practice;
}

/** Rassemble le profil, les réalisations, les annonces et les choix de la personne. */
export function skillsOf(userId: string): Skill[] {
  const s = db();
  const found = new Map<string, Skill & { covered: number }>();
  const entry = (key: string, name: string) => {
    const known = found.get(key);
    if (known) return known;
    const created = {
      key,
      name,
      status: 'to_learn' as SkillStatus,
      tracked: false,
      in_profile: false,
      offers: { total: 0, required: 0 },
      stories: 0,
      practice: null,
      plan: null,
      updated_at: null,
      covered: 0,
    };
    found.set(key, created);
    return created;
  };
  const tracked = trackedOf(userId);
  for (const skill of tracked) entry(skill.key, skill.name);
  for (const name of (s.profiles[userId] ?? defaultProfile()).skills)
    entry(skillKey(name), name).in_profile = true;
  for (const story of s.stories.filter((item) => item.user_id === userId))
    for (const [key, name] of new Map(story.skills.map((name) => [skillKey(name), name])))
      entry(key, name).stories += 1;
  for (const application of openApplications(userId))
    for (const asked of application.match_analysis?.skills ?? []) {
      const skill = entry(asked.key, asked.name);
      skill.offers.total += 1;
      if (asked.importance === 'required') skill.offers.required += 1;
      if (asked.covered) skill.covered += 1;
    }

  const practice = practiceOf(userId);
  const weight = (skill: Skill) => skill.offers.total + skill.offers.required;
  return [...found.values()]
    .map(({ covered, ...skill }): Skill => {
      const choice = tracked.find((item) => item.key === skill.key);
      const acquired = skill.in_profile || skill.stories > 0 || covered * 2 > skill.offers.total;
      return {
        ...skill,
        status: choice?.status ?? (acquired ? 'acquired' : 'to_learn'),
        tracked: Boolean(choice),
        practice: practice.get(skill.key) ?? null,
        plan: choice?.plan ?? null,
        updated_at: choice?.updated_at ?? null,
      };
    })
    .sort(
      (a, b) =>
        weight(b) - weight(a) || b.offers.total - a.offers.total || a.key.localeCompare(b.key),
    );
}

/** Enregistre le choix de la personne ; une compétence acquise rejoint le profil. */
export function saveSkill(
  userId: string,
  name: string,
  change: Pick<StoredSkill, 'status' | 'plan'>,
): Skill {
  const s = db();
  const key = skillKey(name);
  const now = nowIso();
  const list = (s.trackedSkills ??= []);
  const known = list.find((item) => item.user_id === userId && item.key === key);
  if (known) Object.assign(known, change, { name, updated_at: now });
  else list.push({ user_id: userId, key, name, ...change, created_at: now, updated_at: now });
  if (change.status === 'acquired') {
    const profile = (s.profiles[userId] ??= defaultProfile());
    const missing = !profile.skills.some((skill) => skillKey(skill) === key);
    if (missing && profile.skills.length < PROFILE_MAX_SKILLS) profile.skills.push(name);
  }
  return skillsOf(userId).find((skill) => skill.key === key) as Skill;
}

/** Plan de démonstration, le même que celui du backend (`ai/skill_plan.rs`). */
function demoPlan({ name, offers }: Skill, targetRole: string | null): PlanStep[] {
  const expected =
    offers.total === 0
      ? 'ce que vous voulez savoir faire'
      : offers.total === 1
        ? 'ce que votre annonce en attend'
        : `ce que vos ${offers.total} annonces en attendent`;
  const role = targetRole ? `du poste de ${targetRole}` : 'du poste que vous visez';
  const steps: [string, string][] = [
    [
      `Faire le point sur ${name}`,
      `Écrivez ce que vous savez déjà, puis ${expected}. L'écart entre les deux listes est votre programme.`,
    ],
    [
      'Apprendre les bases',
      "Suivez un cours d'introduction ou la documentation officielle, une heure à la fois. C'est acquis quand vous pouvez l'expliquer sans vos notes.",
    ],
    [
      'Pratiquer sur un petit cas',
      `Choisissez une situation proche ${role} et traitez-la du début à la fin.`,
    ],
    [
      'Faire relire votre travail',
      `Demandez l'avis d'une personne qui utilise ${name} au quotidien, puis corrigez.`,
    ],
    [
      'En garder une preuve',
      "Racontez ce cas au format STAR dans votre Mémoire de carrière : il sera prêt pour l'entretien.",
    ],
  ];
  return steps.map(([title, detail]) => ({ title, detail, done: false }));
}

export const skillHandlers: HttpHandler[] = [
  http.get(
    '/api/skills',
    authed(({ user }) => {
      const items = skillsOf(user.id);
      const offers = openApplications(user.id);
      const overview: SkillsOverview = {
        items,
        total: items.length,
        offers_analyzed: offers.filter((a) => a.match_analysis && !a.analysis_todo).length,
        offers_todo: offers.filter((a) => a.analysis_todo).length,
      };
      return json(overview);
    }),
  ),

  // Seul le vrai backend sait écrire un fichier Excel : ici, on n'en a que le nom.
  http.get(
    '/api/skills/export',
    authed(
      () =>
        new HttpResponse('Fichier Excel simulé', {
          headers: {
            'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            'Content-Disposition': 'attachment; filename="hublot-competences.xlsx"',
          },
        }),
    ),
  ),

  http.post(
    '/api/skills',
    authed(async ({ request, user }) => {
      const body = await readJson(request);
      if (!body) return errors.badBody();
      const v = new Validator(body);
      const name = v.requiredString('name', 'Ce champ est obligatoire.', 80);
      const status = v.enumValue('status', SKILL_STATUSES) ?? 'to_learn';
      if (!v.ok) return errors.validation(v.details);
      const plan = trackedOf(user.id).find((item) => item.key === skillKey(name))?.plan ?? null;
      return json(saveSkill(user.id, name, { status, plan }), 201);
    }),
  ),

  http.patch(
    '/api/skills/:key',
    authed(async ({ request, params, user }) => {
      const key = param(params, 'key');
      const current = skillsOf(user.id).find((skill) => skill.key === key);
      if (!current) return errors.notFound('Cette compétence');
      const body = await readJson(request);
      if (!body) return errors.badBody();
      const v = new Validator(body);
      const status = v.enumValue('status', SKILL_STATUSES) ?? current.status;
      let plan = current.plan;
      if (v.has('steps_done')) {
        const done = v.raw('steps_done');
        const matches =
          Array.isArray(done) &&
          done.every((step) => typeof step === 'boolean') &&
          done.length > 0 &&
          done.length === plan?.steps.length;
        if (!plan || !matches) v.fail('steps_done', 'Valeur invalide.');
        else
          plan = {
            ...plan,
            steps: plan.steps.map((step, i) => ({ ...step, done: done[i] as boolean })),
          };
      }
      if (!v.ok) return errors.validation(v.details);
      return json(saveSkill(user.id, current.name, { status, plan }));
    }),
  ),

  http.delete(
    '/api/skills/:key',
    authed(({ params, user }) => {
      const s = db();
      const key = param(params, 'key');
      if (!trackedOf(user.id).some((skill) => skill.key === key))
        return errors.notFound('Cette compétence');
      s.trackedSkills = (s.trackedSkills ?? []).filter(
        (skill) => skill.user_id !== user.id || skill.key !== key,
      );
      return noContent();
    }),
  ),

  http.post(
    '/api/skills/:key/plan',
    authed(async ({ params, user }) => {
      const key = param(params, 'key');
      const find = () => skillsOf(user.id).find((skill) => skill.key === key);
      const skill = find();
      if (!skill) return errors.notFound('Cette compétence');
      const blocked = consumeAi(user.id);
      if (blocked) return blocked;
      await latency(1500);
      // Le statut choisi pendant l'écriture l'emporte, comme dans le backend.
      const now = find();
      if (!now) return errors.notFound('Cette compétence');
      const status = now.status === skill.status ? 'learning' : now.status;
      const role = db().profiles[user.id]?.target_role ?? null;
      const plan = { steps: demoPlan(skill, role), generated_at: nowIso() };
      return json(saveSkill(user.id, skill.name, { status, plan }));
    }),
  ),
];
