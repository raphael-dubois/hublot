/**
 * Filtres enregistrés, à un clic. Celui qui est appliqué reste enfoncé ; un
 * second clic l'enlève.
 */
import type { SavedFilter } from '../../api/types';
import { BookmarkIcon } from '../../design/components/icons';
import styles from './Filters.module.css';

interface SavedFiltersProps {
  filters: SavedFilter[];
  /** Filtre enregistré identique aux filtres en cours. */
  applied: SavedFilter | undefined;
  onApply: (filter: SavedFilter | null) => void;
}

export function SavedFilters({ filters, applied, onApply }: SavedFiltersProps) {
  if (filters.length === 0) return null;
  return (
    <div className={styles.saved} role="group" aria-label="Filtres enregistrés">
      <BookmarkIcon className={styles.savedIcon} />
      {filters.map((filter) => {
        const pressed = filter.id === applied?.id;
        return (
          <button
            key={filter.id}
            type="button"
            className={styles.savedFilter}
            aria-pressed={pressed}
            onClick={() => onApply(pressed ? null : filter)}
          >
            {filter.name}
          </button>
        );
      })}
    </div>
  );
}
