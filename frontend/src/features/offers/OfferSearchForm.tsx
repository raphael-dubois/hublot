/**
 * Ce que la personne cherche : un poste, un lieu, un contrat et une date. Une recherche
 * déjà enregistrée a aussi un nom, et peut être supprimée.
 */
import { type FormEvent, useState } from 'react';
import type { ContractType, JobCriteria } from '../../api/types';
import { Button } from '../../design/components/Button';
import { Field, Select, TextInput } from '../../design/components/Field';
import { SearchIcon, TrashIcon } from '../../design/components/icons';
import { CONTRACT_TYPES } from '../../lib/enums';
import styles from './Offers.module.css';
import { offerContractLabels } from './offerText';
import { PlaceField } from './PlaceField';
import searches from './Searches.module.css';

const PERIODS: readonly [days: number, label: string][] = [
  [1, '24 heures'],
  [7, '7 jours'],
  [30, '30 jours'],
];

interface OfferSearchFormProps {
  /** Critères de départ. */
  criteria: JobCriteria;
  /** Recherche déjà enregistrée : elle a un nom, et peut être supprimée. */
  saved?: { name: string; onDelete: () => void };
  searching: boolean;
  /** Erreurs du serveur, par champ. */
  errors: Record<string, string> | null;
  /** `name` : le nom choisi, `null` si la recherche porte ses mots. */
  onSearch: (criteria: JobCriteria, name: string | null) => void;
  /**
   * Renoncer. Absent pour la toute première recherche, où le bouton suit les champs ;
   * ailleurs, les boutons sont ensemble, en dessous.
   */
  onCancel?: () => void;
}

export function OfferSearchForm({
  criteria,
  saved,
  searching,
  errors,
  onSearch,
  onCancel,
}: OfferSearchFormProps) {
  const [draft, setDraft] = useState(criteria);
  const [name, setName] = useState(saved && saved.name !== criteria.query ? saved.name : '');
  const change = (part: Partial<JobCriteria>) => setDraft({ ...draft, ...part });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    onSearch({ ...draft, place: draft.place?.trim() || null }, name.trim() || null);
  };
  return (
    <form
      role="search"
      aria-label={saved ? 'Modifier la recherche' : 'Offres'}
      noValidate
      className={styles.form}
      data-footed={onCancel ? true : undefined}
      onSubmit={submit}
    >
      <Field label="Poste" error={errors?.query} className={styles.query}>
        {(control) => (
          <TextInput
            {...control}
            type="search"
            enterKeyHint="search"
            // La personne vient de demander ce formulaire.
            autoFocus={Boolean(onCancel)}
            maxLength={120}
            placeholder="Développeur backend"
            value={draft.query}
            onChange={(event) => change({ query: event.target.value })}
          />
        )}
      </Field>
      <PlaceField value={draft} error={errors?.place ?? errors?.town_code} onChange={change} />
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
      {onCancel ? (
        <div className={searches.foot}>
          {saved && (
            <Field label="Nom" optional error={errors?.name} className={searches.nameField}>
              {(control) => (
                <TextInput
                  {...control}
                  maxLength={60}
                  placeholder={draft.query || 'Les mots cherchés'}
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                />
              )}
            </Field>
          )}
          <Button type="submit" icon={!saved && <SearchIcon />} loading={searching}>
            {saved ? 'Enregistrer' : 'Chercher'}
          </Button>
          <Button variant="ghost" onClick={onCancel}>
            Annuler
          </Button>
          {saved && (
            <Button
              variant="ghost"
              icon={<TrashIcon />}
              className={searches.delete}
              onClick={saved.onDelete}
            >
              Supprimer
            </Button>
          )}
        </div>
      ) : (
        <Button type="submit" icon={<SearchIcon />} loading={searching} className={styles.submit}>
          Chercher
        </Button>
      )}
    </form>
  );
}
