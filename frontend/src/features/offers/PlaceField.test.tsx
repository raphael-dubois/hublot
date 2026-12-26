/**
 * Où chercher : les communes proposées, la distance qui les suit, et ce que devient un
 * texte que personne n'a choisi dans la liste.
 */
import { screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { loginAsDemo, renderWithProviders } from '../../test/utils';
import { ApprenticeshipNote } from './ApprenticeshipNote';
import { DomainNote } from './DomainNote';
import { PlaceField, type SearchPlace } from './PlaceField';

const NOWHERE: SearchPlace = { place: null, town_code: null, radius_km: null };

/** Le champ dans un formulaire, comme sur la page. */
function open(start: Partial<SearchPlace> = {}) {
  const onSubmit = vi.fn();
  let current: SearchPlace = { ...NOWHERE, ...start };
  function Form() {
    const [value, setValue] = useState(current);
    current = value;
    return (
      <form
        onSubmit={(event) => {
          event.preventDefault();
          onSubmit();
        }}
      >
        <PlaceField value={value} error={undefined} onChange={setValue} />
        <button type="submit">Chercher</button>
      </form>
    );
  }
  const { user } = renderWithProviders(<Form />);
  return { user, onSubmit, value: () => current };
}

const field = () => screen.getByRole('combobox', { name: 'Lieu' });
const distance = () => screen.queryByRole('combobox', { name: /^Distance/ });
const options = async () => (await screen.findAllByRole('option')).map((o) => o.textContent);

beforeEach(async () => {
  await loginAsDemo();
});

describe('choosing a town', () => {
  it('works with the keyboard alone, and Enter only searches the second time', async () => {
    const { user, onSubmit, value } = open();
    await user.type(field(), 'st martin');
    expect(await options()).toEqual(["Saint-Martin-d'Hères38400, Isère"]);
    expect(field()).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText('Une commune proposée.')).toHaveAttribute('role', 'status');

    await user.keyboard('{ArrowDown}');
    const option = screen.getByRole('option', { selected: true });
    expect(field()).toHaveAttribute('aria-activedescendant', option.id);
    await user.keyboard('{Enter}');
    expect(value()).toEqual({ place: "Saint-Martin-d'Hères", town_code: '38421', radius_km: 30 });
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expect(await screen.findByText('Isère')).toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();

    await user.keyboard('{Enter}');
    expect(onSubmit).toHaveBeenCalledOnce();
  });

  it('goes around the list, and Escape closes it without losing the text', async () => {
    const { user, value } = open();
    await user.type(field(), 'saint');
    const { length } = await options();
    expect(length).toBeGreaterThan(3);
    const active = () => screen.getByRole('option', { selected: true }).textContent;
    await user.keyboard('{ArrowUp}');
    const last = active();
    await user.keyboard('{ArrowDown}');
    const first = active();
    expect(first).not.toBe(last);
    await user.keyboard('{End}');
    expect(active()).toBe(last);
    await user.keyboard('{Home}');
    expect(active()).toBe(first);

    await user.keyboard('{Escape}');
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expect(value()).toMatchObject({ place: 'saint', town_code: null });
    expect(field()).toHaveFocus();
  });

  it('finds a postal code, and a click keeps the focus in the field', async () => {
    const { user, value } = open();
    await user.type(field(), '69003');
    expect(await options()).toEqual(['Lyon 3e69003, Rhône', 'Lyon69003, Rhône']);
    await user.click(screen.getByRole('option', { name: /^Lyon 3e/ }));
    expect(value()).toMatchObject({ place: 'Lyon 3e', town_code: '69383' });
    expect(field()).toHaveFocus();
  });
});

describe('the distance', () => {
  it('comes with a town, and stays when the town changes', async () => {
    const { user, value } = open({ place: 'Lyon', town_code: '69123', radius_km: 30 });
    await user.selectOptions(distance()!, '50 km');
    expect(value()).toEqual({ place: 'Lyon', town_code: '69123', radius_km: 50 });

    await user.clear(field());
    expect(distance()).not.toBeInTheDocument();
    await user.type(field(), 'renn');
    await user.click(await screen.findByRole('option', { name: /^Rennes/ }));
    expect(value()).toEqual({ place: 'Rennes', town_code: '35238', radius_km: 50 });
    await user.selectOptions(distance()!, 'Dans la ville');
    expect(value().radius_km).toBe(0);
  });
});

describe('a text that was not chosen in the list', () => {
  it.each([
    ['Lyon, Rhône-Alpes', 'Lyon'],
    ['69003 lyon', 'Lyon 3e'],
    ['Paris 11', 'Paris 11e'],
    ['st malo', 'Saint-Malo'],
  ])('is read as its town when the profile says %s', async (written, name) => {
    const { value } = open({ place: written });
    await waitFor(() => expect(value()).toMatchObject({ place: name, radius_km: 30 }));
    expect(distance()).toHaveAccessibleName(`Distance autour de ${name}`);
  });

  it('becomes its town when leaving the field', async () => {
    const { user, value } = open();
    await user.type(field(), 'cesson sevigne');
    expect(value().town_code).toBeNull();
    await user.tab();
    await waitFor(() => expect(value().place).toBe('Cesson-Sévigné'));
  });

  it('stays a free text otherwise, and says so', async () => {
    const { user, value } = open({ place: 'Rennes ou Brest' });
    expect(await screen.findByText('texte libre')).toBeInTheDocument();
    expect(field()).toHaveAccessibleDescription('texte libre');
    expect(distance()).not.toBeInTheDocument();

    // Un village porte aussi ce nom : il se choisit dans la liste.
    await user.clear(field());
    await user.type(field(), 'Bretagne');
    expect(await options()).toEqual(['Bretagne90130, Territoire de Belfort']);
    await user.tab();
    expect(await screen.findByText('texte libre')).toBeInTheDocument();
    expect(value()).toMatchObject({ place: 'Bretagne', town_code: null });

    await user.clear(field());
    expect(screen.queryByText('texte libre')).not.toBeInTheDocument();
    await user.type(field(), 'Télétravail');
    expect(await screen.findByText(/sera cherché tel quel/)).toBeInTheDocument();
    expect(screen.getByText('Aucune commune à ce nom.')).toHaveAttribute('role', 'status');
    await user.tab();
    expect(await screen.findByText('texte libre')).toBeInTheDocument();
    expect(value()).toMatchObject({ place: 'Télétravail', town_code: null });
  });
});

describe('the notes near the answer', () => {
  it('names the field that is searched, and how to aim at one trade', async () => {
    const { user } = renderWithProviders(<DomainNote domain="comptabilité" query="Compta" />);
    expect(screen.getByText('Tout le domaine « comptabilité »')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Aide : La recherche par domaine' }));
    expect(screen.getByText(/« Compta » nomme un domaine/)).toBeInTheDocument();
  });

  it('invites to plug La bonne alternance, until it is done', () => {
    const { rerender } = renderWithProviders(<ApprenticeshipNote ready={false} />);
    expect(screen.getByRole('link', { name: /^La brancher à Hublot/ })).toHaveAttribute(
      'href',
      expect.stringContaining('DEPLOYMENT.md#la-bonne-alternance'),
    );
    rerender(<ApprenticeshipNote ready />);
    expect(screen.queryByText(/La bonne alternance/)).not.toBeInTheDocument();
  });
});
