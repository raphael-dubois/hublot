/**
 * Bilan de la recherche (`/app/applications?view=review`) : ce qui marche en une
 * phrase, puis les chiffres et les taux d'entretien par groupe.
 */
import { type CSSProperties, type ReactNode, useId } from 'react';
import { Link } from 'react-router';
import { useSearchReview } from '../../../api/applications';
import type { SearchReview } from '../../../api/types';
import { InfoTip } from '../../../design/components/InfoTip';
import { EmptyState, ErrorState, LoadingState } from '../../../design/components/States';
import { errorMessage } from '../../../lib/errors';
import { applicationSourceLabels, contractTypeLabels, scoreLevelLabels } from '../../../lib/labels';
import { frenchSpacing } from '../../../lib/typography';
import styles from './Review.module.css';
import {
  beforeFirstReview,
  type Comparison,
  comparison,
  conclusion,
  type Dimension,
  percent,
} from './reviewText';

export function Review({ addButton }: { addButton: ReactNode }) {
  const review = useSearchReview();
  if (review.isPending) return <LoadingState label="Chargement du bilan…" />;
  if (review.isError)
    return (
      <ErrorState message={errorMessage(review.error)} onRetry={() => void review.refetch()} />
    );
  const soon = beforeFirstReview(review.data);
  if (soon)
    return (
      <EmptyState title={soon} action={addButton}>
        Passez vos candidatures à « Envoyée » : Hublot vous dira lesquelles obtiennent un entretien.
      </EmptyState>
    );
  return (
    <div className={styles.review}>
      <Conclusion review={review.data} />
      <Rates review={review.data} />
    </div>
  );
}

function Conclusion({ review }: { review: SearchReview }) {
  const id = useId();
  const { title, detail } = conclusion(review);
  const figures: [string, number][] = [
    ['Envoyées', review.sent],
    ['En attente', review.waiting],
    ['Entretiens', review.interviews],
    ['Offres', review.offers],
    ['Sans suite', review.rejected],
  ];
  return (
    <section className={styles.conclusion} aria-labelledby={id}>
      <h2 id={id} className={styles.title}>
        {title}
      </h2>
      <div className={styles.reason}>
        <p>{detail}</p>
        <InfoTip label="Ce qui marche le mieux">
          Hublot met un groupe en avant s'il compte au moins 4 envois et 3 entretiens, et si son
          taux dépasse l'ensemble de 25 points, même avec un entretien de moins. Rien ne part chez
          Google.
        </InfoTip>
      </div>
      <dl className={styles.figures}>
        {figures.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

interface Block {
  dimension: Dimension;
  title: string;
  labels: Record<string, string>;
  /** Ce qui manque aux candidatures sans groupe, et où le compléter. */
  missing: string;
  fix?: string;
}

const BLOCKS: readonly Block[] = [
  {
    dimension: 'source',
    title: 'Par source',
    labels: applicationSourceLabels,
    missing: 'sans source renseignée',
    fix: '/app/applications?source=none&view=list',
  },
  {
    dimension: 'score',
    title: 'Par compatibilité',
    labels: scoreLevelLabels,
    missing: 'sans annonce analysée',
  },
  {
    dimension: 'contract_type',
    title: 'Par contrat',
    labels: contractTypeLabels,
    missing: 'sans contrat renseigné',
    fix: '/app/applications?contract_type=none&view=list',
  },
];

function Rates({ review }: { review: SearchReview }) {
  const id = useId();
  const blocks = BLOCKS.flatMap((block) => {
    const compared = comparison(review, block.dimension);
    return compared ? [{ ...block, compared }] : [];
  });
  const overall = review.interview_rate ?? 0;
  if (blocks.length === 0)
    return (
      <p className={styles.quiet}>
        Pour comparer, il faut 3 envois dans deux sources, deux contrats ou deux niveaux de
        compatibilité.
      </p>
    );
  return (
    <section aria-labelledby={id} style={{ '--overall': `${overall}%` } as CSSProperties}>
      <div className={styles.head}>
        <h2 id={id} className={styles.sectionTitle}>
          Taux d'entretien
        </h2>
        <InfoTip label="Le taux d'entretien">
          Part des candidatures envoyées qui obtiennent un entretien. Une candidature en attente
          compte encore comme sans entretien : un taux peut donc monter. Sous 3 envois, Hublot n'en
          donne pas.
        </InfoTip>
        <p className={styles.legend}>
          <span className={styles.mark} aria-hidden="true" />
          {frenchSpacing(`Ensemble : ${percent(overall)}`)}
        </p>
      </div>
      <div className={styles.blocks}>
        {blocks.map((block) => (
          <RateList
            key={block.dimension}
            {...block}
            best={review.best?.dimension === block.dimension ? review.best.key : null}
          />
        ))}
      </div>
    </section>
  );
}

interface RateListProps extends Block {
  compared: Comparison;
  /** Groupe mis en avant dans la conclusion. */
  best: string | null;
}

function RateList({ title, labels, missing, fix, compared, best }: RateListProps) {
  const id = useId();
  const { rated, few } = compared;
  return (
    <section aria-labelledby={id}>
      <h3 id={id} className={styles.blockTitle}>
        {title}
      </h3>
      <ul className={styles.rows}>
        {rated.map(({ key, rate, interviews, sent }) => (
          <li key={key} className={styles.row} data-best={key === best || undefined}>
            <span className={styles.name}>{labels[key]}</span>
            <span className={styles.track} aria-hidden="true">
              <span className={styles.fill} style={{ width: `${rate ?? 0}%` }} />
            </span>
            <span className={`${styles.rate} tabular`}>{percent(rate ?? 0)}</span>
            <span className={`${styles.count} tabular`}>
              {interviews} sur {sent}
            </span>
          </li>
        ))}
      </ul>
      {few.length > 0 && (
        <p className={styles.quiet}>
          {frenchSpacing('Trop peu pour un taux : ')}
          {few.map(({ key, sent }) => `${labels[key]} (${sent})`).join(', ')}.
        </p>
      )}
      {compared.missing > 0 && (
        <p className={styles.quiet}>
          {compared.missing} {missing}. {fix && <Link to={fix}>Compléter</Link>}
        </p>
      )}
    </section>
  );
}
