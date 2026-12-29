/**
 * Les mots cherchés nomment un domaine, pas un métier : pourquoi il y a autant d'offres,
 * et comment en viser un.
 */
import { InfoTip } from '../../design/components/InfoTip';
import styles from './Offers.module.css';

export function DomainNote({ domain, query }: { domain: string; query: string }) {
  return (
    <p className={styles.domain}>
      Tout le domaine « {domain} »
      <InfoTip label="La recherche par domaine">
        « {query} » nomme un domaine : Hublot en montre toutes les offres, quel que soit leur
        intitulé. Pour un métier précis, écrivez-le en entier, comme sur une annonce.
      </InfoTip>
    </p>
  );
}
