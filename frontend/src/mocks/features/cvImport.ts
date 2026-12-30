/**
 * Import d'un CV du backend simulé (contrat, section 4.3). Comme le backend
 * (`hublot-core`, `ai/cv_reading.rs`), il vérifie le contenu du fichier, pas
 * son nom, et n'enregistre rien. Personne ne lit le fichier : la réponse est
 * le CV de démonstration du backend.
 */
import { http, type HttpHandler } from 'msw';
import type { ProfileDraft } from '../../api/types';
import { apiError, authed, consumeAi, errors, json, latency } from '../toolkit';

const MAX_CV_BYTES = 5 * 1024 * 1024;

export const DEMO_CV: ProfileDraft = {
  target_role: 'Développeur backend',
  experience_level: 'junior',
  location: 'Lyon',
  skills: [
    'Rust',
    'PostgreSQL',
    'Docker',
    'API REST',
    'Git',
    'Linux',
    'Intégration continue',
    'Anglais',
  ],
  experiences: [
    {
      title: 'Développeur backend en alternance',
      company: 'Nordlys',
      start_date: '2025-09',
      end_date: null,
      description:
        'API de réservation en Rust, utilisée par 40 agences.\nTemps de réponse divisé par deux grâce à un cache.',
    },
    {
      title: 'Développeur stagiaire',
      company: 'Acme',
      start_date: '2025-03',
      end_date: '2025-08',
      description: 'API REST en Rust, migration PostgreSQL.',
    },
    {
      title: 'Assistance informatique',
      company: 'Médiathèque de Bron',
      start_date: '2023-07',
      end_date: '2023-08',
      description: 'Accueil du public et dépannage des postes.',
    },
  ],
  education: [
    {
      degree: 'Master 2 Informatique',
      school: 'Université Lumière Lyon 2',
      start_year: 2024,
      year: 2026,
    },
    {
      degree: 'Licence Informatique',
      school: 'Université Lumière Lyon 2',
      start_year: 2021,
      year: 2024,
    },
  ],
  summary: "J'aime les systèmes fiables et les API bien conçues.",
  current_job: {
    title: 'Développeur backend en alternance',
    company: 'Nordlys',
    since: '2025-09',
  },
};

export const cvImportHandlers: HttpHandler[] = [
  http.post(
    '/api/profile/import',
    authed(async ({ request, user }) => {
      const form = await request.formData().catch(() => null);
      const file = form?.get('file');
      if (!file || typeof file === 'string' || file.size === 0)
        return errors.validation({ file: 'Choisissez votre CV au format PDF.' });
      if (file.size > MAX_CV_BYTES)
        return apiError(413, 'PAYLOAD_TOO_LARGE', 'Le fichier envoyé est trop volumineux.');
      const start = await file.slice(0, 1024).text();
      if (!start.includes('%PDF-'))
        return errors.validation({
          file: "Ce fichier n'est pas un PDF. Exportez votre CV en PDF, puis réessayez.",
        });
      const blocked = consumeAi(user.id);
      if (blocked) return blocked;
      await latency(2500);
      return json(DEMO_CV);
    }),
  ),
];
