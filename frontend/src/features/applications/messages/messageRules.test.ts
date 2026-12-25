/** Quel message a du sens maintenant, et ce qui passe dans un lien `mailto:`. */
import { describe, expect, it } from 'vitest';
import type { ApplicationMessage, ApplicationStatus } from '../../../api/types';
import { mailtoLink, nextMessage } from './messageRules';

const NOW = new Date(2026, 11, 24, 10);

type Written = Pick<ApplicationMessage, 'kind' | 'created_at'>;

function next(
  status: ApplicationStatus,
  { followUp = null as string | null, interviews = [] as string[], written = [] as Written[] } = {},
) {
  const dates = interviews.map((date) => ({ date }));
  return nextMessage({ status, follow_up_at: followUp }, dates, written, NOW);
}

describe('the message that makes sense now', () => {
  it('is the letter until the application is sent', () => {
    expect(next('wishlist')?.kind).toBe('cover_letter');
    const letter: Written = { kind: 'cover_letter', created_at: '2026-12-01T10:00:00Z' };
    expect(next('wishlist', { written: [letter] })).toBeNull();
    expect(next('applied')).toBeNull();
  });

  it('is the follow-up once it is due, until it is written', () => {
    expect(next('applied', { followUp: '2026-12-25' })).toBeNull();
    expect(next('applied', { followUp: '2026-12-23' })).toEqual({
      kind: 'follow_up',
      reason: "Relance prévue hier : c'est le moment d'écrire.",
    });
    expect(next('interview', { followUp: '2026-12-23' })).toBeNull();

    // Celle de la semaine passée ne compte plus ; celle de la veille, si.
    const written = (created_at: string): Written[] => [{ kind: 'follow_up', created_at }];
    const due = { followUp: '2026-12-23' };
    expect(next('applied', { ...due, written: written('2026-12-16T09:00:00Z') })).not.toBeNull();
    expect(next('applied', { ...due, written: written('2026-12-22T09:00:00Z') })).toBeNull();
  });

  it('is the thank-you note in the week after the last interview', () => {
    const interviews = ['2026-12-28', '2026-12-20', '2026-12-02'];
    expect(next('interview', { interviews })?.reason).toBe(
      'Entretien il y a 4 jours : pensez à remercier.',
    );
    expect(next('applied', { interviews, followUp: '2026-12-23' })?.kind).toBe('thank_you');
    expect(next('interview', { interviews: ['2026-12-28', '2026-12-02'] })).toBeNull();
    expect(next('rejected', { interviews })).toBeNull();
    const note: Written = { kind: 'thank_you', created_at: '2026-12-20T18:00:00Z' };
    expect(next('interview', { interviews, written: [note] })).toBeNull();
  });
});

describe('the link to the mail app', () => {
  it('keeps spaces, accents and line breaks', () => {
    const { href, complete } = mailtoLink({ subject: 'Ma candidature', body: 'Été & co\nAlex' });
    expect(complete).toBe(true);
    expect(href).toBe('mailto:?subject=Ma%20candidature&body=%C3%89t%C3%A9%20%26%20co%0D%0AAlex');
  });

  it('carries only the subject when browsers would refuse the whole text', () => {
    const letter = mailtoLink({ subject: 'Lettre', body: 'é'.repeat(400) });
    expect(letter).toEqual({ href: 'mailto:?subject=Lettre', complete: false });
    expect(mailtoLink({ subject: 'Lettre', body: 'e'.repeat(400) }).complete).toBe(true);
  });
});
