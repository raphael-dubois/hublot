/**
 * La recherche n'est pas ouverte à ce compte : pourquoi, où se renseigner, et
 * comment chercher quand même.
 */
import type { JobSearchAccess, Profile } from '../../api/types';
import { ButtonLink } from '../../design/components/Button';
import { ExternalIcon, PlusIcon } from '../../design/components/icons';
import { FREEHIRE_URL, INSTALL_URL } from './freehire';
import styles from './Offers.module.css';
import { SiteLinks } from './SiteLinks';

interface ReservedSearchProps {
  access: JobSearchAccess;
  profile: Profile;
}

export function ReservedSearch({ access, profile }: ReservedSearchProps) {
  return (
    <div className={styles.page}>
      <section aria-labelledby="recherche-reservee" className={styles.invitation}>
        <h2 id="recherche-reservee" className={styles.sentence}>
          {access === 'off'
            ? "La recherche d'offres est coupée sur ce serveur."
            : "La recherche d'offres n'est pas ouverte à votre compte."}
        </h2>
        <p>
          Elle passe par freehire, gratuit pour sa propre recherche. Utilisez-le directement, ou
          installez votre Hublot : c'est gratuit et open source.
        </p>
        <div className={styles.actions}>
          <ButtonLink
            to={FREEHIRE_URL}
            target="_blank"
            rel="noopener noreferrer"
            icon={<ExternalIcon />}
          >
            Découvrir freehire
            <span className="visually-hidden"> (nouvel onglet)</span>
          </ButtonLink>
          <ButtonLink
            to={INSTALL_URL}
            target="_blank"
            rel="noopener noreferrer"
            variant="secondary"
            icon={<ExternalIcon />}
          >
            Installer mon Hublot
            <span className="visually-hidden"> (nouvel onglet)</span>
          </ButtonLink>
        </div>
      </section>

      <section aria-labelledby="chercher-ailleurs" className={styles.elsewhere}>
        <h2 id="chercher-ailleurs" className={styles.groupTitle}>
          Chercher ailleurs, suivre ici
        </h2>
        <SiteLinks query={profile.target_role ?? ''} place={profile.location}>
          Cherchez sur
        </SiteLinks>
        <p>Une annonce vous plaît ? Hublot en fait une candidature et la compare à votre profil.</p>
        <ButtonLink to="/app/applications?new=1" variant="secondary" icon={<PlusIcon />}>
          Coller une annonce
        </ButtonLink>
      </section>
    </div>
  );
}
