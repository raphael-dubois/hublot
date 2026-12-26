/**
 * La même recherche sur les autres sites, en un clic : aucun service n'a tout.
 */
import { siteLinks } from './offerText';

interface SiteLinksProps {
  query: string;
  place: string | null;
  /** Début de la phrase : « Cherchez aussi sur ». */
  children: string;
}

export function SiteLinks({ query, place, children }: SiteLinksProps) {
  const links = siteLinks(query, place);
  return (
    <p>
      {children}{' '}
      {links.map(({ name, url }, i) => (
        <span key={name}>
          <a href={url} target="_blank" rel="noopener noreferrer">
            {name}
            <span className="visually-hidden"> (nouvel onglet)</span>
          </a>
          {i === links.length - 1 ? '.' : i === links.length - 2 ? ' ou ' : ', '}
        </span>
      ))}
    </p>
  );
}
