/**
 * Les recherches enregistrées, à un clic : le nom de chacune, ses critères en une ligne
 * et ses nouvelles offres. Celle qui est ouverte est dans l'adresse ; son crayon la
 * modifie.
 */
import type { Ref } from 'react';
import { Link } from 'react-router';
import type { JobSearch } from '../../api/types';
import { PencilIcon, PlusIcon } from '../../design/components/icons';
import { criteriaText, spokenText } from './offerText';
import styles from './Searches.module.css';

/** Limite de l'API : dix recherches par compte. */
const MAX_SEARCHES = 10;

interface SearchSwitcherProps {
  searches: readonly JobSearch[];
  /** Recherche ouverte ; aucune pendant que la personne en ajoute une. */
  openId: string | undefined;
  /** Celle à retrouver si la personne renonce à en ajouter une. */
  leaveTo: string | undefined;
  /** La personne vient de choisir. */
  onChoose: () => void;
  editing: boolean;
  onEdit: () => void;
  editButton?: Ref<HTMLButtonElement>;
}

export function SearchSwitcher({
  searches,
  openId,
  leaveTo,
  onChoose,
  editing,
  onEdit,
  editButton,
}: SearchSwitcherProps) {
  return (
    <nav aria-label="Mes recherches">
      <ul className={styles.searches}>
        {searches.map((search) => {
          const open = search.id === openId;
          return (
            <li key={search.id} className={styles.search} data-open={open || undefined}>
              <Link
                to={`?search=${search.id}`}
                className={styles.link}
                aria-label={spokenText(search)}
                aria-current={open ? 'page' : undefined}
                onClick={onChoose}
              >
                <SearchLine search={search} />
              </Link>
              {open && (
                <button
                  ref={editButton}
                  type="button"
                  className={styles.edit}
                  aria-label={`Modifier « ${search.name} »`}
                  aria-expanded={editing}
                  onClick={onEdit}
                >
                  <PencilIcon />
                </button>
              )}
            </li>
          );
        })}
        <li>
          {searches.length < MAX_SEARCHES ? (
            <Link
              to={leaveTo ? `?search=${leaveTo}&new=1` : '?new=1'}
              className={styles.add}
              aria-current={openId ? undefined : 'page'}
              onClick={onChoose}
            >
              <PlusIcon size={16} />
              Ajouter une recherche
            </Link>
          ) : (
            <p className={styles.full}>Dix recherches au plus.</p>
          )}
        </li>
      </ul>
    </nav>
  );
}

/** Une recherche en deux lignes. À l'oreille, `spokenText` en fait une phrase. */
export function SearchLine({ search }: { search: JobSearch }) {
  const { name, new_offers: fresh } = search;
  return (
    <span className={styles.line}>
      <span className={styles.name}>{name}</span>
      {fresh > 0 && <span className={`${styles.fresh} tabular`}>{fresh}</span>}
      <span className={styles.criteria}>{criteriaText(search)}</span>
    </span>
  );
}
