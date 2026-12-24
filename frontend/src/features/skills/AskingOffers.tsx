/**
 * Les annonces qui demandent une compétence, avec un lien vers chacune : en une
 * phrase sous la priorité du moment, ou en liste dans la fiche.
 */
import { Fragment } from 'react';
import { Link } from 'react-router';
import { useAskingOffers } from '../../api/skills';
import type { Skill } from '../../api/types';
import { ErrorState, LoadingState } from '../../design/components/States';
import { errorMessage } from '../../lib/errors';
import { skillImportanceLabels } from '../../lib/labels';
import styles from './Skills.module.css';
import { SkillLink } from './SkillLink';

/** Au-delà, la phrase renvoie à la fiche. */
const NAMED = 3;

/** « Chez Océane Logistique, Brume Studio et 2 autres. » */
export function AskingOffersLine({ skill }: { skill: Skill }) {
  const { data: offers = [] } = useAskingOffers(skill.key);
  const named = offers.slice(0, NAMED);
  const others = offers.length - named.length;
  return (
    // La ligne garde sa place pendant le chargement : rien ne saute.
    <p className={styles.companies}>
      {named.length > 0 && 'Chez '}
      {named.map((offer, i) => {
        const last = i === named.length - 1 && others === 0;
        return (
          <Fragment key={offer.id}>
            {i > 0 && (last ? ' et ' : ', ')}
            <Link to={`/app/applications/${offer.id}`}>{offer.company}</Link>
          </Fragment>
        );
      })}
      {others > 0 && (
        <>
          {' et '}
          <SkillLink skill={skill.key}>
            {others} autre{others > 1 ? 's' : ''}
          </SkillLink>
        </>
      )}
      {named.length > 0 && '.'}
    </p>
  );
}

export function AskingOffersList({ skill }: { skill: Skill }) {
  const offers = useAskingOffers(skill.key);
  if (offers.isPending) return <LoadingState />;
  if (offers.isError)
    return (
      <ErrorState message={errorMessage(offers.error)} onRetry={() => void offers.refetch()} />
    );
  return (
    <ul className={styles.offers}>
      {offers.data.map(({ id, company, job_title, importance }) => (
        <li key={id}>
          <span>
            <Link to={`/app/applications/${id}`}>{company}</Link>
            <span className={styles.quiet}>{job_title}</span>
          </span>
          <span className={styles.quiet}>{skillImportanceLabels[importance]}</span>
        </li>
      ))}
    </ul>
  );
}
