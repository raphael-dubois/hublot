/**
 * À la fin de l'inscription, chaque personne apprend quel service trouve les
 * offres, et ce qu'elle peut en faire sur ce serveur.
 */
import { useJobSearches } from '../../api/jobSearch';
import { ExternalIcon } from '../../design/components/icons';
import { InfoTip } from '../../design/components/InfoTip';
import { FREEHIRE_URL } from './freehire';
import styles from './Offers.module.css';

export function JobSearchInvitation() {
  const { data } = useJobSearches();
  // Rien à annoncer tant que l'accès est inconnu, ou si le serveur l'a coupé.
  if (!data || data.access === 'off') return null;
  const open = data.access === 'open';
  return (
    <section aria-labelledby="offres-emploi" className={styles.invitation}>
      <div className={styles.groupHead}>
        <h2 id="offres-emploi" className={styles.groupTitle}>
          Et pour trouver des offres ?
        </h2>
        <InfoTip label="freehire">
          Ce service réunit les annonces de LinkedIn, HelloWork, Welcome to the Jungle et des sites
          d'employeurs. Il est gratuit pour chercher pour soi ; les montrer à d'autres demande un
          forfait.{' '}
          {open
            ? 'Seuls le poste et le lieu lui sont envoyés.'
            : 'La recherche est donc réservée à la personne qui a installé ce Hublot.'}
        </InfoTip>
      </div>
      <p>
        {open
          ? 'Hublot les cherche pour vous avec freehire, un service gratuit pour votre propre recherche.'
          : 'freehire les réunit gratuitement pour votre propre recherche. Une annonce vous plaît ? Collez-la dans Hublot.'}
      </p>
      <a href={FREEHIRE_URL} target="_blank" rel="noopener noreferrer" className={styles.external}>
        Me renseigner sur freehire
        <ExternalIcon size={16} />
        <span className="visually-hidden"> (nouvel onglet)</span>
      </a>
    </section>
  );
}
