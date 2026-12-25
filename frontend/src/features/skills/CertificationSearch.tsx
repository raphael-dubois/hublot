/**
 * Ajouter une certification que l'on a, ou que l'on prévoit : une recherche dans
 * tout le catalogue. Le panneau reste ouvert, pour en ajouter plusieurs.
 */
import { useState } from 'react';
import { SEARCH_MIN_LENGTH, useCertificationSearch } from '../../api/certifications';
import type { Certification, UserCertification } from '../../api/types';
import { Button } from '../../design/components/Button';
import { Drawer } from '../../design/components/Drawer';
import { Field, TextInput } from '../../design/components/Field';
import { CheckIcon } from '../../design/components/icons';
import { ErrorState } from '../../design/components/States';
import { errorMessage } from '../../lib/errors';
import { useDebouncedValue } from '../../lib/useDebouncedValue';
import { useCertificationChoices } from './certificationChoices';
import { CertificationSource, RegistryNote } from './CertificationDetails';
import styles from './Certifications.module.css';

const CHOICES = [
  { status: 'passed', label: "Je l'ai" },
  { status: 'planned', label: 'Je la prévois' },
] as const;

interface CertificationSearchProps {
  open: boolean;
  onClose: () => void;
  /** Certifications déjà suivies : leur statut s'affiche dans les résultats. */
  known: UserCertification[];
}

export function CertificationSearch({ open, onClose, known }: CertificationSearchProps) {
  return (
    <Drawer
      open={open}
      onClose={onClose}
      title="Ajouter une certification"
      description="Cherchez son nom, son organisme ou un thème."
    >
      <SearchForm known={known} />
    </Drawer>
  );
}

/**
 * Un panneau natif donne le focus à l'élément qui porte l'attribut `autofocus`
 * au moment de s'ouvrir. React ne l'écrit pas : sa propriété `autoFocus` agit
 * trop tôt, quand le panneau est encore fermé.
 */
function focusOnOpen(input: HTMLInputElement | null) {
  input?.setAttribute('autofocus', '');
}

function SearchForm({ known }: Pick<CertificationSearchProps, 'known'>) {
  const [text, setText] = useState('');
  const typed = text.trim();
  const q = useDebouncedValue(typed);
  const search = useCertificationSearch(q);
  const isReady = typed.length >= SEARCH_MIN_LENGTH;
  const found = isReady ? search.data : undefined;

  let summary = '';
  // Les résultats précédents restent affichés, mais ne répondent pas à ce texte.
  if (isReady && !search.isError && (!found || search.isPlaceholderData)) summary = 'Recherche…';
  else if (found?.total === 0) summary = `Aucune certification ne correspond à « ${q} ».`;
  else if (found && found.total > found.items.length)
    summary = `${found.total} certifications : précisez votre recherche.`;
  else if (found) summary = `${found.total} certification${found.total > 1 ? 's' : ''}`;

  return (
    <div className={styles.search}>
      <Field label="Rechercher">
        {(control) => (
          <TextInput
            {...control}
            type="search"
            ref={focusOnOpen}
            maxLength={200}
            placeholder="TOEIC, Excel, sécurité…"
            value={text}
            onChange={(event) => setText(event.target.value)}
          />
        )}
      </Field>
      <p role="status" className={styles.quiet}>
        {summary}
      </p>
      {isReady && search.isError && (
        <ErrorState message={errorMessage(search.error)} onRetry={() => void search.refetch()} />
      )}
      {found && found.total > 0 && (
        <ul className={styles.results} aria-label="Résultats">
          {found.items.map((certification) => (
            <Result
              key={certification.id}
              certification={certification}
              status={known.find((item) => item.certification.id === certification.id)?.status}
            />
          ))}
        </ul>
      )}
    </div>
  );
}

function Result({
  certification,
  status,
}: {
  certification: Certification;
  status: UserCertification['status'] | undefined;
}) {
  const { choose, forget, pendingId } = useCertificationChoices();
  // On peut avoir obtenu une certification disparue, pas la passer aujourd'hui.
  const choices = CHOICES.filter(
    (choice) => certification.active || choice.status !== 'planned' || status === 'planned',
  );
  return (
    <li>
      <p className={styles.name}>{certification.title}</p>
      <CertificationSource certification={certification} />
      <RegistryNote certification={certification} />
      <div className={styles.actions}>
        {choices.map((choice) => {
          const chosen = status === choice.status;
          return (
            <Button
              key={choice.status}
              size="sm"
              variant={chosen ? 'primary' : 'secondary'}
              icon={chosen ? <CheckIcon size={16} /> : undefined}
              aria-pressed={chosen}
              disabled={pendingId !== null}
              onClick={() =>
                void (chosen ? forget(certification.id) : choose(certification.id, choice.status))
              }
            >
              {choice.label}
              <span className="visually-hidden"> : {certification.title}</span>
            </Button>
          );
        })}
      </div>
    </li>
  );
}
