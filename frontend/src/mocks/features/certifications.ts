/**
 * Certifications du backend simulé (contrat, section 4.14), avec une douzaine
 * de vraies fiches. Les règles sont celles du backend (`hublot-core`,
 * `ai/certifications.rs` et `repo/certifications.rs`) ; la présélection est plus
 * simple : tous les mots d'une compétence doivent s'y trouver.
 */
import { http, type HttpHandler } from 'msw';
import type {
  Certification,
  CertificationsOverview,
  CertificationStatus,
  Skill,
  UserCertification,
} from '../../api/types';
import { db, type Owned } from '../db';
import { addDays, nowIso } from '../time';
import {
  authed,
  consumeAi,
  errors,
  json,
  latency,
  noContent,
  param,
  readJson,
  strip,
} from '../toolkit';
import { searchable, Validator } from '../validation';
import { skillsOf } from './skills';

const CATALOGUE_DATE = '2026-12-23';
const MAX_DEMO_ADVICE = 4;
const MAX_ACQUIRED = 6;
const ADVICE_DAYS = 30;
const SEARCH_LIMIT = 20;
const CHOICES = ['planned', 'passed', 'dismissed'] as const;

/** Fiche du Répertoire spécifique. */
const registry = (
  number: number,
  title: string,
  issuer: string,
  valid_until: string,
  topics: string[],
  active = true,
): Certification => ({
  id: `RS${number}`,
  source: 'france_competences',
  title,
  issuer,
  url: `https://www.francecompetences.fr/recherche/rs/${number}/`,
  topics,
  valid_until,
  active,
});

/** Certification mondiale, de la liste de Hublot. */
const world = (
  id: string,
  title: string,
  issuer: string,
  url: string,
  topics: string[],
): Certification => ({
  id,
  source: 'hublot',
  title,
  issuer,
  url,
  topics,
  valid_until: null,
  active: true,
});

/** De la plus répandue à la moins répandue, comme les résultats de l'API. */
const CATALOGUE: readonly Certification[] = [
  registry(
    6869,
    "Certificat d'aptitude à conduire en sécurité (CACES) - recommandation 489 catégorie 3 – chariots élévateurs frontaux en porte-à-faux",
    'Institut National Recherche Sécurité',
    '2029-10-31',
    ['Chariot automoteur', 'Sécurité manutention', 'CACES R489'],
  ),
  registry(
    7229,
    'Certification TOEIC 4 compétences (écouter, parler, lire et écrire)',
    'Educational Testing Service Global B V',
    '2030-07-18',
    ['Anglais'],
  ),
  registry(
    7256,
    "Exploiter les fonctionnalités de Microsoft Excel pour la gestion et l'analyse des données (Tosa)",
    'Isograd',
    '2028-09-24',
    ['Bureautique', 'Logiciel Excel'],
  ),
  registry(
    7667,
    'CLOE Anglais - Communiquer dans un contexte professionnel',
    'CCI France',
    '2031-06-26',
    ['Anglais'],
  ),
  registry(6894, 'Certificat Pix', "Groupement d'Intérêt Public PIX", '2029-11-28', [
    'Informatique - Systèmes d’information et numérique',
    'Accompagnement vers emploi',
  ]),
  world(
    'cka',
    'Certified Kubernetes Administrator (CKA)',
    'The Linux Foundation',
    'https://training.linuxfoundation.org/certification/certified-kubernetes-administrator-cka/',
    ['Kubernetes', 'Conteneurs', 'DevOps', 'Administration système'],
  ),
  world(
    'ckad',
    'Certified Kubernetes Application Developer (CKAD)',
    'The Linux Foundation',
    'https://training.linuxfoundation.org/certification/certified-kubernetes-application-developer-ckad/',
    ['Kubernetes', 'Conteneurs', 'Docker', 'Développement informatique'],
  ),
  world(
    'github-actions',
    'GitHub Actions',
    'GitHub',
    'https://learn.microsoft.com/en-us/credentials/certifications/github-actions/',
    ['CI/CD', 'GitHub Actions', 'Intégration continue', 'DevOps'],
  ),
  world(
    'terraform-associate',
    'HashiCorp Certified: Terraform Associate',
    'HashiCorp',
    'https://developer.hashicorp.com/certifications',
    ['Terraform', 'Infrastructure as code', 'DevOps', 'Cloud Computing'],
  ),
  world(
    'aws-cloud-practitioner',
    'AWS Certified Cloud Practitioner',
    'Amazon Web Services',
    'https://aws.amazon.com/certification/certified-cloud-practitioner/',
    ['Cloud Computing', 'AWS'],
  ),
  world(
    'psm-1',
    'Professional Scrum Master I (PSM I)',
    'Scrum.org',
    'https://www.scrum.org/assessments/professional-scrum-master-i-certification',
    ['Scrum', 'Méthode Agile', 'Conduite projet'],
  ),
  registry(
    7384,
    'Mener une négociation commerciale (Certificat de Compétences en Entreprise - CCE)',
    'CCI France',
    '2028-11-27',
    ['Force vente', 'Vente à distance', 'Négociation commerciale'],
  ),
  // Sortie du registre : encore trouvée, pour qui l'a obtenue.
  registry(
    6151,
    'Test TOEIC (Test of English for International Communication)',
    'Educational Testing Service Global B V',
    '2025-10-24',
    ['Anglais'],
    false,
  ),
];

/** Une espace devant chaque mot : « pi » trouve « Pix », pas « copie ». */
const wordsOf = (text: string) => searchable(text).match(/[\p{L}\p{N}]+/gu) ?? [];
const searchText = ({ id, title, issuer, topics }: Certification) =>
  ` ${wordsOf([title, issuer, ...topics, id].join(' ')).join(' ')}`;
const matches = (certification: Certification, words: string[]) =>
  words.length > 0 && words.every((word) => searchText(certification).includes(` ${word}`));

function certificationsOf(userId: string): Owned<UserCertification>[] {
  return (db().certifications ??= []).filter((item) => item.user_id === userId);
}

const isToLearn = ({ status }: Skill) => status === 'to_learn' || status === 'learning';

/** Ce qui a servi aux conseils : le poste visé et les compétences à développer. */
function basisOf(userId: string): string {
  const role = db().profiles[userId]?.target_role ?? '';
  const keys = skillsOf(userId)
    .filter(isToLearn)
    .map((skill) => skill.key);
  return JSON.stringify([wordsOf(role), keys.sort()]);
}

function overviewOf(userId: string): CertificationsOverview {
  const advice = db().certificationAdvice?.[userId];
  const order: CertificationStatus[] = ['suggested', 'planned', 'passed', 'dismissed'];
  const items = order.flatMap((status) => {
    const group = certificationsOf(userId).filter((item) => item.status === status);
    // Les conseils gardent leur ordre, du plus utile au moins utile.
    return status === 'suggested'
      ? group
      : group.sort((a, b) => b.updated_at.localeCompare(a.updated_at));
  });
  return {
    items: items.map(strip),
    total: items.length,
    outdated:
      !advice || advice.basis !== basisOf(userId) || addDays(advice.at, ADVICE_DAYS) < nowIso(),
    catalogue_updated_at: CATALOGUE_DATE,
  };
}

/** La raison du mode démo, bâtie avec les vraies données de la personne. */
function reasonFor(skill: Skill): string {
  const { total } = skill.offers;
  let why = isToLearn(skill) ? 'que vous voulez développer' : 'de votre profil';
  if (total === 1) why = 'demandée par une de vos annonces';
  if (total > 1) why = `demandée par ${total} de vos annonces`;
  return `Elle prouve « ${skill.name} », une compétence ${why}.`;
}

/** Remplace les conseils : une certification pour chacun des premiers besoins. */
function recommend(userId: string): void {
  const s = db();
  const basis = basisOf(userId);
  const now = nowIso();
  s.certifications = (s.certifications ?? []).filter(
    (item) => item.user_id !== userId || item.status !== 'suggested',
  );
  const skills = skillsOf(userId).filter((skill) => skill.status !== 'ignored');
  const needs = [
    ...skills.filter(isToLearn),
    ...skills.filter((skill) => !isToLearn(skill)).slice(0, MAX_ACQUIRED),
  ];
  let advised = 0;
  for (const skill of needs) {
    const known = certificationsOf(userId).map((item) => item.certification.id);
    const found = CATALOGUE.find(
      (entry) => entry.active && !known.includes(entry.id) && matches(entry, wordsOf(skill.name)),
    );
    if (!found || advised === MAX_DEMO_ADVICE) continue;
    advised += 1;
    s.certifications.push({
      user_id: userId,
      certification: found,
      status: 'suggested',
      reason: reasonFor(skill),
      skills: [skill.name],
      updated_at: now,
    });
  }
  // Ni poste ni compétence : rien n'a été étudié, ce sera donc à refaire.
  const studied = needs.length > 0 || Boolean(s.profiles[userId]?.target_role);
  if (studied) (s.certificationAdvice ??= {})[userId] = { basis, at: now };
  else delete s.certificationAdvice?.[userId];
}

export const certificationHandlers: HttpHandler[] = [
  http.get(
    '/api/certifications',
    authed(({ user }) => json(overviewOf(user.id))),
  ),

  http.post(
    '/api/certifications/recommend',
    authed(async ({ user }) => {
      const refused = consumeAi(user.id);
      if (refused) return refused;
      await latency(1800);
      recommend(user.id);
      return json(overviewOf(user.id));
    }),
  ),

  http.get(
    '/api/certifications/search',
    authed(({ request }) => {
      const q = new URL(request.url).searchParams.get('q')?.trim() ?? '';
      if (!q) return errors.validation({ q: 'Ce champ est obligatoire.' });
      if (q.length < 2) return errors.validation({ q: 'Tapez au moins deux caractères.' });
      const found = CATALOGUE.filter((entry) => matches(entry, wordsOf(q)));
      return json({ items: found.slice(0, SEARCH_LIMIT), total: found.length });
    }),
  ),

  http.put(
    '/api/certifications/:id',
    authed(async ({ request, params, user }) => {
      const body = await readJson(request);
      if (!body) return errors.badBody();
      const v = new Validator(body);
      const status = v.enumValue('status', CHOICES, { required: true });
      if (!v.ok || !status) return errors.validation(v.details);
      const certification = CATALOGUE.find((entry) => entry.id === param(params, 'id'));
      if (!certification) return errors.notFound('Cette certification');
      let mine = certificationsOf(user.id).find(
        (item) => item.certification.id === certification.id,
      );
      if (!mine) {
        // Ajoutée par la personne : ni raison, ni compétence devinée.
        mine = {
          user_id: user.id,
          certification,
          status,
          reason: null,
          skills: [],
          updated_at: '',
        };
        db().certifications?.push(mine);
      }
      Object.assign(mine, { status, updated_at: nowIso() });
      return json(strip(mine));
    }),
  ),

  http.delete(
    '/api/certifications/:id',
    authed(({ params, user }) => {
      const s = db();
      const mine = certificationsOf(user.id).find(
        (item) => item.certification.id === param(params, 'id'),
      );
      if (!mine) return errors.notFound('Cette certification');
      s.certifications = s.certifications?.filter((item) => item !== mine);
      return noContent();
    }),
  ),
];
