import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { JobCriteria, JobOffer } from '../../api/types';
import {
  advertBlocks,
  answerText,
  citedText,
  criteriaText,
  factsText,
  highlighted,
  inOrder,
  seenText,
  siteLinks,
  sitesText,
  whereText,
} from './offerText';

function offer(change: Partial<JobOffer> = {}): JobOffer {
  return {
    id: '1',
    title: 'Développeuse backend',
    company: 'Acme',
    location: 'Lyon',
    distance_km: null,
    contract_type: 'cdi',
    remote_policy: 'hybrid',
    salary: '42 000 à 50 000 € par an',
    site: 'LinkedIn',
    site_key: 'linkedin',
    url: 'https://example.com',
    posted_on: '2026-12-25',
    exact: true,
    is_new: false,
    hidden: false,
    skills: [],
    application_id: null,
    ...change,
  };
}

describe('answerText', () => {
  it.each([
    [12, 26, "12 offres répondent à votre recherche, 26 s'en approchent."],
    [1, 1, "Une offre répond à votre recherche, 1 s'en approche."],
    [3, 0, '3 offres répondent à votre recherche.'],
    [0, 8, "Aucune offre exacte, mais 8 s'en approchent."],
  ])('counts %i exact and %i close offers', (exact, close, text) => {
    expect(answerText(exact, close)).toBe(text);
  });

  it('does not pretend to show everything', () => {
    expect(answerText(96, 0, true)).toBe('Voici les 96 offres les plus récentes.');
  });
});

describe('the lines of an offer', () => {
  beforeEach(() => void vi.useFakeTimers({ now: new Date(2026, 11, 26, 10) }));
  afterEach(() => void vi.useRealTimers());

  it('only says what the advert says', () => {
    expect(factsText(offer())).toBe('CDI, hybride, 42 000 à 50 000 € par an');
    expect(factsText(offer({ contract_type: null, remote_policy: null }))).toBe(
      '42 000 à 50 000 € par an',
    );
    expect(factsText(offer({ contract_type: 'other', remote_policy: null, salary: null }))).toBe(
      'Intérim',
    );
    expect(factsText(offer({ salary: "Jusqu'à 45 000 € par an" }))).toBe(
      "CDI, hybride, jusqu'à 45 000 € par an",
    );
  });

  it('says how far the job is', () => {
    expect(whereText(offer({ location: 'Voiron', distance_km: 22 }))).toBe('Acme, Voiron, à 22 km');
    // Dans la commune cherchée, la distance n'apprend rien.
    expect(whereText(offer({ distance_km: 0 }))).toBe('Acme, Lyon');
    expect(whereText(offer({ location: null }))).toBe('Acme');
  });

  it('says when and where it was seen', () => {
    expect(seenText(offer())).toBe('Hier sur LinkedIn');
    expect(seenText(offer({ posted_on: '2026-12-27' }))).toBe('Aujourd’hui sur LinkedIn');
    expect(seenText(offer({ posted_on: null, site: "Site de l'employeur" }))).toBe(
      "Vue sur le site de l'employeur",
    );
  });

  it('keeps the cited skills short', () => {
    expect(citedText(['Rust'])).toBe('Cite Rust');
    expect(citedText(['Rust', 'SQL', 'Git'])).toBe('Cite Rust, SQL et Git');
    expect(citedText(['Rust', 'SQL', 'Git', 'Docker'])).toBe('Cite Rust, SQL et 2 autres');
  });
});

describe('criteriaText', () => {
  const criteria = {
    query: 'Comptable',
    place: 'Rennes',
    town_code: '35238',
    radius_km: 20,
    contract_type: 'cdi' as const,
    posted_within_days: 7,
    sites: [],
  };

  it('says in one line what the name does not', () => {
    const read = (name: string, change: Partial<JobCriteria> = {}) =>
      criteriaText({ name, criteria: { ...criteria, ...change } });
    expect(read('Comptable')).toBe('CDI, Rennes, 20 km, depuis 7 jours');
    expect(read('Mon cap', { radius_km: 0 })).toBe('Comptable, CDI, Rennes, depuis 7 jours');
    const anywhere = { place: null, town_code: null, radius_km: null, contract_type: null };
    expect(read('Comptable', { ...anywhere, posted_within_days: 30 })).toBe('Toute la France');
    expect(read('Comptable', { ...anywhere, posted_within_days: 1, sites: ['linkedin'] })).toBe(
      'Toute la France, depuis hier, LinkedIn',
    );
  });

  it('names one site, and counts several', () => {
    expect(sitesText([])).toBe('Tous les sites');
    expect(sitesText(['company_site'])).toBe('Sites des employeurs');
    expect(sitesText(['linkedin', 'hellowork'])).toBe('2 sites');
  });
});

describe('advertBlocks', () => {
  it('finds the titles, the paragraphs and the lists of an advert', () => {
    const text = [
      'Acme recrute à Lyon.',
      '',
      'Vos missions',
      '- Concevoir.',
      '- Tester.',
      '',
      'Profil recherché :',
      'Vous aimez le travail bien fait.',
      '',
      'Type de contrat : CDI',
      '',
      'Autonome',
      'Curieuse ou curieux',
    ].join('\n');
    expect(advertBlocks(text)).toEqual([
      { kind: 'paragraph', lines: ['Acme recrute à Lyon.'] },
      { kind: 'title', text: 'Vos missions' },
      { kind: 'list', items: ['Concevoir.', 'Tester.'] },
      { kind: 'title', text: 'Profil recherché' },
      { kind: 'paragraph', lines: ['Vous aimez le travail bien fait.'] },
      { kind: 'paragraph', lines: ['Type de contrat : CDI'] },
      { kind: 'paragraph', lines: ['Autonome', 'Curieuse ou curieux'] },
    ]);
  });
});

describe('inOrder', () => {
  it('puts the offers that cite the most skills first, the most recent among equals', () => {
    const offers = [
      offer({ id: 'a' }),
      offer({ id: 'b', skills: ['Rust'] }),
      offer({ id: 'c', skills: ['Rust', 'SQL'] }),
      offer({ id: 'd', skills: ['SQL'] }),
    ];
    const ids = (order: 'recent' | 'match') => inOrder(offers, order).map(({ id }) => id);
    expect(ids('recent')).toEqual(['a', 'b', 'c', 'd']);
    expect(ids('match')).toEqual(['c', 'b', 'd', 'a']);
  });

  it('puts the nearest offers first, and those of unknown distance last', () => {
    const offers = [
      offer({ id: 'unknown' }),
      offer({ id: 'far', distance_km: 40 }),
      offer({ id: 'here', distance_km: 0 }),
      offer({ id: 'near', distance_km: 8 }),
    ];
    expect(inOrder(offers, 'near').map(({ id }) => id)).toEqual(['here', 'near', 'far', 'unknown']);
  });
});

describe('highlighted', () => {
  const marks = (text: string, skills: string[]) =>
    highlighted(text, skills)
      .filter((piece) => piece.skill)
      .map((piece) => piece.text);

  it('marks whole words, whatever their case and accents', () => {
    expect(
      marks('RUST, Développement web et javascript.', ['rust', 'developpement', 'Java']),
    ).toEqual(['RUST', 'Développement']);
    expect(
      marks('C++/C#, Node.js et gestion-de projet', ['C++', 'C#', 'Node.js', 'Gestion de projet']),
    ).toEqual(['C++', 'C#', 'Node.js', 'gestion-de projet']);
  });

  it('never changes the text', () => {
    const text = '🚀 Œuvrez en Rust, à Évry.\n\n- SQL ;\n- Rust.';
    const pieces = highlighted(text, ['Rust', 'SQL', '(', ' ']);
    expect(pieces.map((piece) => piece.text).join('')).toBe(text);
    expect(pieces.filter((piece) => piece.skill)).toHaveLength(3);
    expect(highlighted(text, [])).toEqual([{ text, skill: false }]);
  });
});

describe('siteLinks', () => {
  it('opens the same search elsewhere', () => {
    const [linkedin, indeed, , , franceTravail] = siteLinks('Chargé de projet', 'Aix-en-Provence');
    expect(linkedin?.url).toBe(
      'https://www.linkedin.com/jobs/search/?keywords=Charg%C3%A9+de+projet&location=Aix-en-Provence',
    );
    expect(indeed?.url).toContain('l=Aix-en-Provence');
    expect(franceTravail?.url).toContain('motsCles=Charg%C3%A9+de+projet+Aix-en-Provence');
  });

  it('searches the whole country for remote work', () => {
    const [linkedin] = siteLinks('Comptable', 'Télétravail');
    expect(linkedin?.url).toContain('keywords=Comptable+t%C3%A9l%C3%A9travail&location=France');
  });
});
