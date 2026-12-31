/** Les critères d'une recherche proposée : avant, puis après. */
import type { SearchProposal } from '../../api/types';
import { frenchSpacing } from '../../lib/typography';
import { changesOf } from './proposals';
import styles from './Proposals.module.css';

export function ProposalRows({ proposal }: { proposal: SearchProposal }) {
  return (
    <dl className={styles.rows}>
      {changesOf(proposal).map(({ label, before, after }) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>
            {before !== null && (
              <>
                <del>{frenchSpacing(before)}</del>
                <span aria-hidden="true"> → </span>
                <span className="visually-hidden"> devient </span>
              </>
            )}
            <strong>{frenchSpacing(after)}</strong>
          </dd>
        </div>
      ))}
    </dl>
  );
}
