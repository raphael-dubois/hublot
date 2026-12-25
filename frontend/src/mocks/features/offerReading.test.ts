/**
 * Le backend simulé suit les règles du vrai : mêmes exemples que les tests de
 * `hublot-core` (`ai/offer_reading/demo.rs` et `domain/similar.rs`).
 */
import { describe, expect, it } from 'vitest';
import { looksLikeSameOffer, readOffer } from './offerReading';

const offer = (company: string, job_title: string, offer_url: string | null = null) => ({
  company,
  job_title,
  offer_url,
});

describe('readOffer', () => {
  it('reads a labelled offer field by field', () => {
    expect(
      readOffer(
        'Développeur backend Rust (H/F)\n\nEntreprise : Océane Logistique\nLieu : Lyon 7e\n' +
          'Contrat : CDI\nSalaire : 38 à 42 k€ brut annuel\n\nDeux jours de télétravail par semaine.',
      ),
    ).toEqual({
      company: 'Océane Logistique',
      job_title: 'Développeur backend Rust',
      contract_type: 'cdi',
      location: 'Lyon 7e',
      remote_policy: 'hybrid',
      salary: '38 à 42 k€',
    });
  });

  it('reads plain sentences', () => {
    expect(
      readOffer(
        'Océane Logistique recrute un développeur backend Rust en CDI à Lyon, sans télétravail. 45 000 €.',
      ),
    ).toEqual({
      company: 'Océane Logistique',
      job_title: 'Développeur backend Rust',
      contract_type: 'cdi',
      location: 'Lyon',
      remote_policy: 'onsite',
      salary: '45 000 €',
    });
    expect(
      readOffer(
        'Nous cherchons une alternante. Chez Brume Studio, en alternance, formation à React.\nFull remote.',
      ),
    ).toEqual({
      company: 'Brume Studio',
      job_title: 'Alternante',
      contract_type: 'apprenticeship',
      location: null,
      remote_policy: 'remote',
      salary: null,
    });
  });

  it('leaves empty what the offer does not say', () => {
    expect(readOffer('Nous recherchons une personne motivée. Tickets restaurant de 9 €.')).toEqual({
      company: null,
      job_title: 'Personne motivée',
      contract_type: null,
      location: null,
      remote_policy: null,
      salary: null,
    });
  });
});

describe('looksLikeSameOffer', () => {
  it.each([
    ['Développeur backend Rust', 'Développeur·se Backend Rust (H/F)'],
    ['Développeur backend', 'Développeuse back-end'],
    ['Développeur full stack', 'DEVELOPPEUR FULLSTACK F/H'],
    ['Développeur backend', 'Développeur backend Rust - Lyon'],
    ['Alternance développeur backend', 'Développeur backend en alternance'],
    ['Chargé de communication', 'Chargé(e) de communication, CDI'],
    ['Chef de projet digital', 'Cheffe de projets digital'],
    ['Technicien support', 'Technicien·ne support'],
    ['Directeur artistique', 'Directrice artistique'],
    ['Assistant administratif', 'Assistante administrative'],
    ['Comptable', 'Comptable (H/F)'],
  ])('recognises "%s" and "%s"', (a, b) => {
    expect(looksLikeSameOffer(offer('Acme', a), offer('Acme SAS', b))).toBe(true);
    expect(looksLikeSameOffer(offer('ACME', b), offer('Groupe Acme', a))).toBe(true);
  });

  it.each([
    ['Développeur backend', 'Développeur mobile'],
    ['Développeur backend Rust', 'Développeur backend Go'],
    ['Développeur backend junior', 'Développeur backend senior'],
    ['Développeur C', 'Développeur C++'],
    ['Data analyst', 'Data engineer'],
    ['Chef de projet digital', 'Chef de projet marketing'],
    ['Stage développeur web', 'Alternance développeur web'],
    ['Développeur', 'Développeur mobile'],
    ['(H/F)', '(H/F)'],
    ['', ''],
  ])('keeps "%s" and "%s" apart', (a, b) => {
    expect(looksLikeSameOffer(offer('Acme', a), offer('Acme', b))).toBe(false);
  });

  it('compares addresses without tracking, and ignores home pages', () => {
    const same = (a: string, b: string) => looksLikeSameOffer(offer('', '', a), offer('B', 'C', b));
    expect(same('https://acme.fr/jobs/42', 'http://www.ACME.fr/jobs/42/#apply')).toBe(true);
    expect(same('https://acme.fr/jobs?id=42', 'https://acme.fr/jobs?utm_source=x&id=42')).toBe(
      true,
    );
    expect(same('https://acme.fr/jobs?id=42', 'https://acme.fr/jobs?id=43')).toBe(false);
    expect(same('https://www.linkedin.com', 'https://www.linkedin.com/')).toBe(false);
  });
});
