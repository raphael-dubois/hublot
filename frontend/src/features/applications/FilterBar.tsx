/**
 * Barre d'outils des candidatures : affichage, recherche, bouton « Filtres » et,
 * dans la liste, le tri. Le bilan ne garde que le choix de l'affichage.
 */
import { type ReactNode, type Ref, useEffect } from 'react';
import type { ApplicationSort } from '../../api/types';
import { Button } from '../../design/components/Button';
import { Select, TextInput } from '../../design/components/Field';
import {
  BoardIcon,
  FilterIcon,
  ListIcon,
  RatesIcon,
  SearchIcon,
} from '../../design/components/icons';
import { Segmented } from '../../design/components/Segmented';
import { APPLICATION_SORTS } from '../../lib/enums';
import { applicationSortLabels } from '../../lib/labels';
import styles from './Filters.module.css';
import { SEARCH_MAX } from './filters';
import { useDraft } from './useDraft';

export type View = 'board' | 'list' | 'review';

/** Pause dans la frappe avant de lancer la recherche. */
const SEARCH_DELAY_MS = 300;

interface FilterBarProps {
  view: View;
  onView: (view: View) => void;
  search: string;
  onSearch: (search: string) => void;
  sort: ApplicationSort;
  onSort: (sort: ApplicationSort) => void;
  /** Nombre de filtres actifs, rappelé sur le bouton. */
  active: number;
  /** Panneau que le bouton déplie ; absent sur téléphone, où il ouvre une boîte de dialogue. */
  panelId?: string;
  panelOpen: boolean;
  onTogglePanel: () => void;
  filtersButton: Ref<HTMLButtonElement>;
}

export function FilterBar({
  view,
  onView,
  search,
  onSearch,
  sort,
  onSort,
  active,
  panelId,
  panelOpen,
  onTogglePanel,
  filtersButton,
}: FilterBarProps) {
  return (
    <div className={styles.bar}>
      <div className={styles.toolbar}>
        <ViewSwitch view={view} onView={onView} />
        <div className={styles.tools}>
          <SearchField value={search} onSearch={onSearch} />
          <Button
            ref={filtersButton}
            variant="secondary"
            icon={<FilterIcon />}
            className={styles.filtersButton}
            aria-expanded={panelOpen}
            aria-controls={panelOpen ? panelId : undefined}
            aria-haspopup={panelId ? undefined : 'dialog'}
            onClick={onTogglePanel}
          >
            Filtres
            {active > 0 && <span className={`${styles.activeCount} tabular`}>{active}</span>}
          </Button>
          {view === 'list' && (
            <label className={styles.sort}>
              <span className="visually-hidden">Trier par</span>
              <Select
                value={sort}
                onChange={(event) => onSort(event.target.value as ApplicationSort)}
              >
                {APPLICATION_SORTS.map((value) => (
                  <option key={value} value={value}>
                    Tri : {applicationSortLabels[value]}
                  </option>
                ))}
              </Select>
            </label>
          )}
        </div>
      </div>
    </div>
  );
}

/** Le choix de l'affichage, commun aux trois vues. */
export function ViewSwitch({ view, onView }: Pick<FilterBarProps, 'view' | 'onView'>) {
  return (
    <Segmented<View>
      label="Affichage"
      name="applications-view"
      value={view}
      onChange={onView}
      options={[
        { value: 'board', label: <ViewLabel icon={<BoardIcon size={16} />}>Tableau</ViewLabel> },
        { value: 'list', label: <ViewLabel icon={<ListIcon size={16} />}>Liste</ViewLabel> },
        { value: 'review', label: <ViewLabel icon={<RatesIcon size={16} />}>Bilan</ViewLabel> },
      ]}
    />
  );
}

function ViewLabel({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <>
      {icon} {children}
    </>
  );
}

const toSearch = (draft: string) => draft.replace(/\s+/g, ' ').trim();

function SearchField({ value, onSearch }: { value: string; onSearch: (search: string) => void }) {
  const [draft, setDraft] = useDraft(value, toSearch);
  const search = toSearch(draft);

  useEffect(() => {
    if (search === value) return;
    const timer = window.setTimeout(() => onSearch(search), SEARCH_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [search, value, onSearch]);

  return (
    <label className={styles.search}>
      <SearchIcon />
      <span className="visually-hidden">Rechercher une candidature</span>
      <TextInput
        type="search"
        value={draft}
        maxLength={SEARCH_MAX}
        placeholder="Entreprise, poste, annonce…"
        onChange={(event) => setDraft(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter') onSearch(search);
        }}
      />
    </label>
  );
}
