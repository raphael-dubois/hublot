/**
 * Les sites où chercher : des cases à cocher et, derrière chaque site, le nombre
 * d'offres qu'il a données. Aucune case cochée : tous les sites.
 */
import type { JobOffer, JobSite } from '../../api/types';
import { ChipGroup } from '../../design/components/Choices';
import { InfoTip } from '../../design/components/InfoTip';
import { JOB_SITES } from '../../lib/enums';
import { jobSiteLabels } from '../../lib/labels';
import filters from '../applications/Filters.module.css';
import styles from './Searches.module.css';

interface SiteChoicesProps {
  id: string;
  /** Offres trouvées, avant ce choix. */
  offers: readonly JobOffer[];
  sites: readonly JobSite[];
  /** La bonne alternance répond à cette recherche. */
  alternance: boolean;
  onChange: (sites: JobSite[]) => void;
}

export function SiteChoices({ id, offers, sites, alternance, onChange }: SiteChoicesProps) {
  const found = (site: JobSite) => offers.filter((offer) => offer.site_key === site).length;
  const shown = JOB_SITES.filter(
    (site) => site !== 'la_bonne_alternance' || alternance || sites.includes(site) || found(site),
  );
  return (
    <section id={id} aria-label="Sites" className={styles.sites}>
      <ChipGroup
        legend="Sites où chercher"
        hideLegend
        size="sm"
        values={sites}
        options={shown.map((site) => ({
          value: site,
          label: (
            <>
              {jobSiteLabels[site]}{' '}
              {found(site) > 0 && (
                <span className={`${filters.choiceCount} tabular`}>{found(site)}</span>
              )}
            </>
          ),
        }))}
        // Dans l'ordre de l'API. Tout cocher, c'est ne pas choisir.
        onChange={(chosen) =>
          onChange(
            chosen.length === shown.length ? [] : JOB_SITES.filter((site) => chosen.includes(site)),
          )
        }
      >
        <span className={styles.sitesHelp}>
          <InfoTip label="Le choix des sites">
            Chaque nombre dit combien d'offres viennent de ce site. Votre choix est gardé avec la
            recherche : Hublot ne cherche plus que là.
          </InfoTip>
        </span>
      </ChipGroup>
    </section>
  );
}
