/**
 * Priorités du jour : trois actions au plus, la plus utile d'abord. Hublot dit
 * chacune en une phrase, avec un seul bouton. Rien d'urgent : il le dit aussi.
 */
import { useId } from 'react';
import type { usePriorities } from '../../api/dashboard';
import { ButtonLink } from '../../design/components/Button';
import { InfoTip } from '../../design/components/InfoTip';
import { ErrorState } from '../../design/components/States';
import { errorMessage } from '../../lib/errors';
import styles from './Dashboard.module.css';
import { priorityText } from './priorityText';

export function Priorities({ priorities }: { priorities: ReturnType<typeof usePriorities> }) {
  const id = useId();
  const actions = (priorities.data?.items ?? [])
    .map(priorityText)
    .filter((action) => action !== null);

  return (
    <section aria-labelledby={id}>
      <div className={styles.sectionHead}>
        <h2 id={id} className={styles.sectionTitle}>
          Priorités du jour
        </h2>
        <InfoTip label="Les priorités du jour">
          Trois actions au plus, choisies d'après vos dates, vos annonces et votre profil. Chacune
          disparaît une fois faite, ou quand elle n'est plus utile. Rien ne part chez Google.
        </InfoTip>
      </div>
      {priorities.isError && (
        <ErrorState
          message={errorMessage(priorities.error)}
          onRetry={() => void priorities.refetch()}
        />
      )}
      {/* Une annonce lue en arrière-plan peut changer la liste : elle est annoncée. */}
      <div aria-live="polite">
        {priorities.isSuccess && actions.length === 0 && (
          <p className={styles.sentence}>Rien d'urgent aujourd'hui.</p>
        )}
        {actions.length > 0 && (
          <ol className={styles.priorities}>
            {actions.map(({ sentence, reason, button, to }, index) => (
              <li key={sentence} className={styles.priority}>
                <div className={styles.priorityText}>
                  <p id={`${id}-${index}`} className={styles.sentence}>
                    {sentence}
                  </p>
                  <p className={styles.rowMeta}>{reason}</p>
                </div>
                <ButtonLink
                  to={to}
                  variant={index === 0 ? 'primary' : 'secondary'}
                  aria-describedby={`${id}-${index}`}
                >
                  {button}
                </ButtonLink>
              </li>
            ))}
          </ol>
        )}
      </div>
    </section>
  );
}
