/**
 * Ce que la personne cherche : un poste, un lieu, un contrat et une date. Les
 * champs partent de sa dernière recherche, sinon de son profil.
 */
import { type FormEvent, useState } from 'react';
import type { ContractType, JobCriteria, Profile } from '../../api/types';
import { Button } from '../../design/components/Button';
import { Field, Select, TextInput } from '../../design/components/Field';
import { SearchIcon } from '../../design/components/icons';
import { CONTRACT_TYPES } from '../../lib/enums';
import styles from './Offers.module.css';
import { criteriaFrom, offerContractLabels } from './offerText';

const PERIODS: readonly [days: number, label: string][] = [
  [1, '24 heures'],
  [7, '7 jours'],
  [30, '30 jours'],
];

interface OfferSearchFormProps {
  criteria: JobCriteria | null;
  profile: Profile;
  searching: boolean;
  /** Erreurs du serveur, par champ. */
  errors: Record<string, string> | null;
  onSearch: (criteria: JobCriteria) => void;
}

export function OfferSearchForm({
  criteria,
  profile,
  searching,
  errors,
  onSearch,
}: OfferSearchFormProps) {
  const [draft, setDraft] = useState(() => criteria ?? criteriaFrom(profile));
  const change = (part: Partial<JobCriteria>) => setDraft({ ...draft, ...part });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    onSearch({ ...draft, place: draft.place?.trim() || null });
  };

  return (
    <form role="search" aria-label="Offres" noValidate className={styles.form} onSubmit={submit}>
      <Field label="Poste" error={errors?.query} className={styles.query}>
        {(control) => (
          <TextInput
            {...control}
            type="search"
            enterKeyHint="search"
            maxLength={120}
            placeholder="Développeur backend"
            value={draft.query}
            onChange={(event) => change({ query: event.target.value })}
          />
        )}
      </Field>
      <Field label="Lieu" error={errors?.place} className={styles.place}>
        {(control) => (
          <TextInput
            {...control}
            maxLength={80}
            placeholder="Toute la France"
            value={draft.place ?? ''}
            onChange={(event) => change({ place: event.target.value })}
          />
        )}
      </Field>
      <Field label="Contrat">
        {(control) => (
          <Select
            {...control}
            value={draft.contract_type ?? ''}
            onChange={(event) =>
              change({ contract_type: (event.target.value || null) as ContractType | null })
            }
          >
            <option value="">Tous</option>
            {CONTRACT_TYPES.map((contract) => (
              <option key={contract} value={contract}>
                {offerContractLabels[contract]}
              </option>
            ))}
          </Select>
        )}
      </Field>
      <Field label="Publiée depuis">
        {(control) => (
          <Select
            {...control}
            value={draft.posted_within_days}
            onChange={(event) => change({ posted_within_days: Number(event.target.value) })}
          >
            {PERIODS.map(([days, label]) => (
              <option key={days} value={days}>
                {label}
              </option>
            ))}
          </Select>
        )}
      </Field>
      <Button type="submit" icon={<SearchIcon />} loading={searching} className={styles.submit}>
        Chercher
      </Button>
    </form>
  );
}
