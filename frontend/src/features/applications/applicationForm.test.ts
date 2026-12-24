/**
 * Règles du formulaire de candidature qui ne demandent pas d'IA : source d'après
 * le site, texte collé ou tapé.
 */
import { describe, expect, it } from 'vitest';
import { arrivedAtOnce, isLink, sourceFromUrl } from './applicationForm';

describe('sourceFromUrl', () => {
  it.each([
    ['https://www.linkedin.com/jobs/view/42', 'linkedin'],
    ['https://fr.indeed.com/viewjob?jk=42', 'indeed'],
    ['https://WWW.welcometothejungle.com/fr/companies/acme/jobs/x', 'welcome_to_the_jungle'],
    ['https://acme.example/jobs?from=linkedin.com', ''],
    ['https://notlinkedin.com/jobs/42', ''],
    ['linkedin.com', ''],
    ['', ''],
  ])('%s gives "%s"', (url, source) => {
    expect(sourceFromUrl(url)).toBe(source);
  });
});

describe('arrivedAtOnce', () => {
  it('tells typing from pasting, even over a selection', () => {
    expect(arrivedAtOnce('', 'a')).toBe(1);
    expect(arrivedAtOnce('annonc', 'annonce')).toBe(1);
    expect(arrivedAtOnce('annonce', 'annoce')).toBe(0);
    expect(arrivedAtOnce('', 'x'.repeat(200))).toBe(200);
    expect(arrivedAtOnce('début fin', 'début collé fin')).toBe(6);
    expect(arrivedAtOnce('a'.repeat(300), 'b'.repeat(200))).toBe(200);
  });
});

describe('isLink', () => {
  it('accepts a link alone', () => {
    expect(isLink(' https://acme.example/jobs/42\n')).toBe(true);
    expect(isLink('Voir https://acme.example/jobs/42')).toBe(false);
    expect(isLink('acme.example/jobs/42')).toBe(false);
  });
});
