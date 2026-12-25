/**
 * Messages prêts à envoyer du backend simulé (contrat, section 4.5). Le texte
 * suit le mode démo du backend (`hublot-core`, `ai/message_writing/demo.rs`) :
 * de vraies données de la personne, dans la langue de l'annonce.
 */
import { http, type HttpHandler } from 'msw';
import type { Application, ApplicationMessage, MessageKind } from '../../api/types';
import { MESSAGE_KINDS } from '../../lib/enums';
import { db, defaultProfile, type Owned, type StoredUser, uuid } from '../db';
import { nowIso, todayIso } from '../time';
import {
  authed,
  consumeAi,
  errors,
  json,
  latency,
  noContent,
  ownedApplication,
  paginate,
  param,
  readJson,
  strip,
} from '../toolkit';
import { searchable, Validator } from '../validation';

const REQUIRED = 'Ce champ est obligatoire.';

/** Messages de la personne, du plus récent au plus ancien. */
function messagesOf(userId: string): Owned<ApplicationMessage>[] {
  return (db().messages ??= []).filter((message) => message.user_id === userId);
}

export const messageHandlers: HttpHandler[] = [
  http.get(
    '/api/applications/:id/messages',
    authed(({ request, params, user }) => {
      const id = param(params, 'id');
      if (!ownedApplication(user.id, id)) return errors.notFound('Cette candidature');
      const mine = messagesOf(user.id).filter((message) => message.application_id === id);
      const { items, total } = paginate(mine, new URL(request.url));
      return json({ items: items.map(strip), total });
    }),
  ),

  http.post(
    '/api/applications/:id/messages',
    authed(async ({ request, params, user }) => {
      const body = await readJson(request);
      if (!body) return errors.badBody();
      const application = ownedApplication(user.id, param(params, 'id'));
      if (!application) return errors.notFound('Cette candidature');
      const v = new Validator(body);
      const kind = v.enumValue('kind', MESSAGE_KINDS, { required: true });
      const instructions = v.optionalString('instructions', 500);
      if (!v.ok || !kind) return errors.validation(v.details);
      const refused = consumeAi(user.id);
      if (refused) return refused;

      const written = messagesOf(user.id).some(
        (message) => message.application_id === application.id && message.kind === kind,
      );
      const text = demoMessage(kind, application, user, written || Boolean(instructions));
      await latency(1800);
      const now = nowIso();
      const message = {
        id: uuid(),
        user_id: user.id,
        application_id: application.id,
        kind,
        ...text,
        created_at: now,
        updated_at: now,
      };
      (db().messages ??= []).unshift(message);
      return json(strip(message), 201);
    }),
  ),

  http.patch(
    '/api/messages/:id',
    authed(async ({ request, params, user }) => {
      const body = await readJson(request);
      if (!body) return errors.badBody();
      const message = messagesOf(user.id).find((item) => item.id === param(params, 'id'));
      if (!message) return errors.notFound('Ce message');
      const v = new Validator(body);
      const subject = v.optionalString('subject', 200);
      const text = v.has('body') ? v.requiredString('body', REQUIRED, 5000) : message.body;
      if (!v.ok) return errors.validation(v.details);
      if (subject !== undefined) message.subject = subject;
      Object.assign(message, { body: text, updated_at: nowIso() });
      return json(strip(message));
    }),
  ),

  http.delete(
    '/api/messages/:id',
    authed(({ params, user }) => {
      const id = param(params, 'id');
      const s = db();
      if (!messagesOf(user.id).some((message) => message.id === id))
        return errors.notFound('Ce message');
      s.messages = (s.messages ?? []).filter((message) => message.id !== id);
      return noContent();
    }),
  ),
];

/** Texte simulé. `again` : une nouvelle version cite un exemple de moins. */
function demoMessage(
  kind: MessageKind,
  application: Application,
  user: StoredUser,
  again: boolean,
): Pick<ApplicationMessage, 'subject' | 'body'> {
  const { company, job_title: job } = application;
  const offer = application.offer_text ?? '';
  const french = !readsEnglish(offer);
  const t = (fr: string, en: string) => (french ? fr : en);
  const ofJob = /^[aeiouéè]/i.test(job) ? `d'${job}` : `de ${job}`;
  const day = (date: string) =>
    new Date(`${date}T12:00:00`)
      .toLocaleDateString(french ? 'fr-FR' : 'en-GB', { day: 'numeric', month: 'long' })
      .replace(/^1 (?=\D)/, french ? '1er ' : '1 ');

  const profile = db().profiles[user.id] ?? defaultProfile();
  const detailed = kind === 'cover_letter';
  const intro = t('Un exemple de ce que je peux apporter.', 'One example of what I can bring.');
  const examples = examplesOf(user.id, `${job} ${offer}`, detailed)
    .slice(0, (detailed ? 2 : 1) - (again ? 1 : 0))
    .map((example) => (detailed ? example : `${intro} ${example}`));

  let subject: string;
  let opening: string;
  let closing: string;
  if (kind === 'cover_letter') {
    const asked = profile.skills
      .filter((skill) => searchable(offer).includes(searchable(skill)))
      .slice(0, 3);
    const list = new Intl.ListFormat(french ? 'fr' : 'en-GB').format(asked);
    subject = t(`Candidature au poste ${ofJob}`, `Application for the ${job} position`);
    opening =
      asked.length > 0
        ? t(
            `Votre annonce pour le poste ${ofJob} demande ${list}. Je m'en sers déjà.`,
            `Your ${job} role calls for ${list}. I already use them.`,
          )
        : t(
            `Le poste ${ofJob} chez ${company} prolonge ce que je fais déjà.`,
            `The ${job} role at ${company} extends what I already do.`,
          );
    closing = t(
      "J'aimerais comprendre vos priorités pour les premiers mois sur ce poste, et vous raconter ce travail plus en détail. Êtes-vous disponible pour un échange ?",
      'I would like to understand your priorities for the first months, and to tell you more about this work. Would you be available for a call?',
    );
  } else if (kind === 'follow_up') {
    const sent = application.applied_at;
    subject = t(`Ma candidature au poste ${ofJob}`, `My application for the ${job} position`);
    opening = sent
      ? t(
          `Je vous ai envoyé ma candidature au poste ${ofJob} le ${day(sent)}. Ce poste m'intéresse toujours.`,
          `I applied for the ${job} position on ${day(sent)}. I am still interested.`,
        )
      : t(
          `Je vous ai envoyé ma candidature au poste ${ofJob}, qui m'intéresse toujours.`,
          `I applied for the ${job} position and I am still interested.`,
        );
    closing = t(
      'Je suis disponible pour en parler quand cela vous arrange. Où en est votre recrutement ?',
      'I am available to talk whenever it suits you. Where are you in the process?',
    );
  } else {
    // Le dernier entretien passé, s'il y en a un.
    const met = db()
      .realInterviews.filter((i) => i.application_id === application.id && i.date <= todayIso())
      .sort((a, b) => b.date.localeCompare(a.date))[0];
    const question = /[^.!?\n]+\?/.exec(met?.questions_asked ?? '')?.[0].trim();
    subject = t(`Merci pour notre échange, ${job}`, `Thank you for our conversation, ${job}`);
    opening = met
      ? t(
          `Merci pour notre échange du ${day(met.date)} au sujet du poste ${ofJob}.`,
          `Thank you for our conversation on ${day(met.date)} about the ${job} position.`,
        )
      : t(
          `Merci pour notre échange au sujet du poste ${ofJob}.`,
          `Thank you for our conversation about the ${job} position.`,
        );
    if (question)
      opening += t(
        ` J'ai repensé à votre question : « ${question} »`,
        ` I kept thinking about your question: “${question}”`,
      );
    closing = t(
      `Cet échange a confirmé mon envie de rejoindre ${company}. Je reste disponible pour la suite.`,
      `It confirmed my wish to join ${company}. I remain available for the next steps.`,
    );
  }
  return {
    subject,
    body: [
      t('Bonjour,', 'Hello,'),
      opening,
      ...examples,
      closing,
      `${t('Cordialement,', 'Kind regards,')}\n${user.display_name}`,
    ].join('\n\n'),
  };
}

/** Les réalisations les plus proches de l'annonce, sinon les expériences. */
function examplesOf(userId: string, target: string, detailed: boolean): string[] {
  const s = db();
  // Comme pour toute demande à l'IA : rien de ce qui vient d'une note privée.
  const isPrivate = (noteId: string | null) => s.notes.some((n) => n.id === noteId && n.is_private);
  const wanted = searchable(target);
  const score = (skills: string[]) =>
    skills.filter((skill) => wanted.includes(searchable(skill))).length;
  const stories = s.stories
    .filter((story) => story.user_id === userId && !isPrivate(story.source_note_id))
    .sort((a, b) => score(b.skills) - score(a.skills));
  if (stories.length > 0)
    return stories.map(({ situation, task, action, result }) =>
      sentences(detailed ? [situation, task, action, result] : [situation, result]),
    );
  return (s.profiles[userId]?.experiences ?? []).flatMap(({ title, company, description }) =>
    title && description
      ? [sentences([company ? `${title}, ${company}` : title, description])]
      : [],
  );
}

/** Met bout à bout des textes courts, chacun fini par un point. */
function sentences(parts: string[]): string {
  return parts
    .map((part) => part.trim())
    .map((part) => (/[.!?…]$/.test(part) ? part : `${part}.`))
    .join(' ');
}

/** Vrai si l'annonce contient plus de petits mots anglais que français. */
function readsEnglish(offer: string): boolean {
  const count = (words: RegExp) => offer.match(words)?.length ?? 0;
  return (
    count(/\b(the|and|you|with|for|our|we)\b/gi) >
    count(/\b(le|la|les|et|vous|avec|pour|nos|nous)\b/gi)
  );
}
