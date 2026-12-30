/**
 * L'avis de Hublot AI sur les deux annonces : laquelle convient le mieux, critère par
 * critère, et ce qu'il reste à demander. Ses critères se rangent dans les mêmes
 * colonnes que le tableau, du côté de l'annonce qu'ils avantagent.
 *
 * Il se demande tout seul quand il manque ou qu'il est périmé, une seule fois par
 * visite : le composant est monté de nouveau pour chaque paire.
 */
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { useCompare, useComparison } from '../../../api/comparison';
import type { Application, OfferComparison } from '../../../api/types';
import { AiErrorNotice } from '../../../components/AiErrorNotice';
import { AiKeyStatus } from '../../../components/AiKeyStatus';
import { AtWork } from '../../../components/AtWork';
import { Button } from '../../../design/components/Button';
import { InfoTip } from '../../../design/components/InfoTip';
import { SparkIcon } from '../../../design/components/icons';
import { ErrorState } from '../../../design/components/States';
import { errorMessage } from '../../../lib/errors';
import { frenchSpacing } from '../../../lib/typography';
import { useAutoReading } from '../../ai/autoReadingContext';
import styles from './Comparison.module.css';
import { offerNames } from './comparison';

export function HublotOpinion({ first, second }: { first: Application; second: Application }) {
  const saved = useComparison(first.id, second.id);
  const { ask, last } = useCompare(first.id, second.id);
  const { ready, available, automatic, waiting } = useAutoReading();
  const [openedAt] = useState(Date.now);
  const title = useRef<HTMLHeadingElement>(null);

  const comparison = saved.data?.comparison ?? null;
  const due = saved.isSuccess && (comparison === null || comparison.outdated);
  const writing = last?.status === 'pending';
  const failed = last?.status === 'error';
  // L'analyse d'une des annonces rendrait aussitôt l'avis périmé : elle passe avant.
  const reading = automatic && waiting.some(({ id }) => id === first.id || id === second.id);
  const asked = last !== undefined && last.submittedAt >= openedAt;
  const alone = due && ready && automatic && !reading && !writing && !failed && !asked;
  const comparing = writing || alone;
  const later = due && reading && !writing;

  const askAlone = useEffectEvent(ask);
  useEffect(() => {
    if (alone) askAlone();
  }, [alone]);

  const askNow = () => {
    ask();
    // Le bouton cliqué laisse la place à « Hublot AI compare… » : le focus reste ici.
    title.current?.focus({ preventScroll: true });
  };

  return (
    <section
      className={styles.opinion}
      aria-labelledby="opinion-title"
      aria-busy={writing || undefined}
    >
      <div className={styles.opinionHead}>
        <h2 id="opinion-title" ref={title} tabIndex={-1}>
          L'avis de Hublot AI
        </h2>
        <InfoTip label="L'avis de Hublot AI">
          Hublot AI compare les deux annonces d'après votre profil, et peut conclure qu'aucune ne se
          détache. Il envoie à Google votre profil, ces annonces et leur compatibilité, jamais vos
          notes.
        </InfoTip>
        {comparison && !due && !writing && available && (
          <Button variant="ghost" size="sm" icon={<SparkIcon />} onClick={askNow}>
            Refaire l'avis
          </Button>
        )}
      </div>
      <p className="visually-hidden" role="status">
        {writing && 'Hublot AI compare ces deux annonces.'}
        {last?.status === 'success' && comparison && `Avis prêt. ${comparison.summary}`}
      </p>

      {saved.isError && (
        <ErrorState message={errorMessage(saved.error)} onRetry={() => void saved.refetch()} />
      )}
      {failed && <AiErrorNotice error={last.error} />}
      {comparing && <AtWork>Hublot AI compare ces deux annonces…</AtWork>}
      {later && <p className={styles.quiet}>Hublot AI les comparera dès qu'il les aura lues.</p>}
      {due && ready && !comparing && !later && (
        <div className={styles.ask}>
          <p>
            {comparison
              ? 'Une annonce a changé depuis cet avis.'
              : 'Laquelle vous convient le mieux, et que demander avant de choisir.'}
          </p>
          {available && (
            <Button icon={<SparkIcon />} onClick={askNow}>
              {comparison ? "Refaire l'avis" : "Demander l'avis de Hublot AI"}
            </Button>
          )}
          <AiKeyStatus />
        </div>
      )}
      {comparison && <Advice comparison={comparison} first={first} second={second} />}
    </section>
  );
}

interface AdviceProps {
  comparison: OfferComparison;
  first: Application;
  second: Application;
}

function Advice({ comparison, first, second }: AdviceProps) {
  const names = offerNames(first, second);
  const inFavourOf = (id: string | null) =>
    comparison.points.filter((point) => point.preferred_id === id);
  const sides = [first, second].map(({ id }, index) => ({
    name: names[index],
    points: inFavourOf(id),
  }));
  const even = inFavourOf(null);

  return (
    <div className={styles.advice}>
      <p className={styles.verdict}>{frenchSpacing(comparison.summary)}</p>
      {sides.some(({ points }) => points.length > 0) && (
        <>
          <h3>Avantage à</h3>
          {sides.map(({ name, points }, index) => (
            <div key={index}>
              <h4>{name}</h4>
              {points.length > 0 ? (
                <Points points={points} />
              ) : (
                <p className={styles.quiet}>Aucun critère</p>
              )}
            </div>
          ))}
        </>
      )}
      {even.length > 0 && (
        <>
          <h3>Sans avantage</h3>
          <div className={styles.both}>
            <Points points={even} />
          </div>
        </>
      )}
      {comparison.questions.length > 0 && (
        <>
          <h3>À demander</h3>
          <ul className={styles.both}>
            {comparison.questions.map((question) => (
              <li key={question}>{frenchSpacing(question)}</li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

function Points({ points }: { points: OfferComparison['points'] }) {
  return (
    <dl className={styles.points}>
      {points.map(({ topic, comment }) => (
        <div key={topic}>
          <dt>{frenchSpacing(topic)}</dt>
          <dd>{frenchSpacing(comment)}</dd>
        </div>
      ))}
    </dl>
  );
}
