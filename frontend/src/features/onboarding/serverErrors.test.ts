/**
 * Erreurs du serveur dans le formulaire du profil : un champ affiche la
 * sienne, une liste ou un objet (`education`, `experiences`, `current_job`)
 * rejoint l'alerte avec le nom de sa section, et rien ne se perd.
 */
import { describe, expect, it, vi } from 'vitest';
import { placeProfileErrors, profileErrorSummary } from './serverErrors';

describe('placeProfileErrors', () => {
  it('puts list errors in the alert, prefixed with the section name', () => {
    const setError = vi.fn();
    const { leftovers, firstKey } = placeProfileErrors(
      {
        education: "L'année doit être comprise entre 1950 et 2100.",
        experiences: 'Ce texte est trop long.',
        current_job: 'Ce champ est obligatoire.',
      },
      setError,
    );
    expect(setError).not.toHaveBeenCalled();
    expect(leftovers).toEqual([
      "Formations : l'année doit être comprise entre 1950 et 2100.",
      'Expériences : ce texte est trop long.',
      'Emploi actuel : ce champ est obligatoire.',
    ]);
    expect(firstKey).toBe('education');
  });

  it('shows field errors under their field, nested paths included', () => {
    const setError = vi.fn();
    const { leftovers } = placeProfileErrors(
      {
        skills: 'Ce texte est trop long.',
        target_role: 'Ce texte est trop long.',
        'education.0.year': 'Année invalide.',
        'education.0.start_year': 'Année invalide.',
      },
      setError,
    );
    expect(leftovers).toEqual([]);
    expect(setError).toHaveBeenCalledWith('skills', {
      type: 'server',
      message: 'Ce texte est trop long.',
    });
    expect(setError).toHaveBeenCalledWith('education.0.year', {
      type: 'server',
      message: 'Année invalide.',
    });
  });

  it('keeps the message of an unknown key', () => {
    const { leftovers } = placeProfileErrors({ body: 'JSON attendu.' }, vi.fn());
    expect(leftovers).toEqual(['JSON attendu.']);
  });
});

describe('profileErrorSummary', () => {
  it('appends the remaining messages to the introduction', () => {
    expect(profileErrorSummary('À corriger.', [])).toBe('À corriger.');
    expect(profileErrorSummary('À corriger.', ['Formations : x.', 'Expériences : y.'])).toBe(
      'À corriger. Formations : x. Expériences : y.',
    );
  });
});
