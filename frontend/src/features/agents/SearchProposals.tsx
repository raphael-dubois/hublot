/**
 * « Recherches proposées », sur Aujourd'hui et sur Offres : ce qu'un agent voudrait créer
 * ou changer, critère par critère. Rien n'est enregistré avant « Accepter ». Sans
 * proposition, la feuille n'existe pas.
 */
import { useId, useRef } from 'react';
import { useNavigate } from 'react-router';
import { useAcceptProposal, useRefuseProposal, useSearchProposals } from '../../api/agents';
import { isApiError } from '../../api/client';
import { useJobSearches } from '../../api/jobSearch';
import type { SearchProposal } from '../../api/types';
import { Button } from '../../design/components/Button';
import { InfoTip } from '../../design/components/InfoTip';
import { useToast } from '../../design/components/toastContext';
import { errorMessage } from '../../lib/errors';
import { frenchSpacing, listFr, quoteFr } from '../../lib/typography';
import { AgentSign } from './AgentSign';
import { ProposalRows } from './ProposalRows';
import { unchangedText } from './proposals';
import styles from './Proposals.module.css';
import { momentText } from './visits';
import words from './Words.module.css';
import { authorsOf } from './words';

const focusPage = () => document.getElementById('contenu')?.focus({ preventScroll: true });

export function SearchProposals() {
  const proposals = useSearchProposals();
  const waiting = (proposals.data?.items ?? []).filter(({ state }) => state === 'waiting');
  return waiting.length > 0 ? <Sheet proposals={waiting} /> : null;
}

function Sheet({ proposals }: { proposals: SearchProposal[] }) {
  const titleId = useId();
  const title = useRef<HTMLHeadingElement>(null);
  const authors = authorsOf(proposals);
  const several = authors.length > 1;
  const count = proposals.length === 1 ? 'une' : proposals.length;

  return (
    <section aria-labelledby={titleId} className={`${words.sheet} ${words.away}`} data-lit>
      <div className={words.awayHead}>
        <AgentSign size={44} />
        <div>
          <div className={words.awayTitle}>
            <h2 ref={title} id={titleId} tabIndex={-1}>
              Recherches proposées
            </h2>
            <InfoTip label="Les recherches proposées">
              Vous avez permis à cet agent de vous proposer des recherches. Il n'en change aucune
              lui-même. Vos candidatures, les offres gardées et leurs mots restent, quelle que soit
              votre réponse.
            </InfoTip>
          </div>
          <p className={words.passed}>
            {listFr(authors)} vous en {several ? 'proposent' : 'propose'} {count}. Rien ne change
            sans votre accord.
          </p>
        </div>
      </div>
      <ul className={words.subjects}>
        {proposals.map((proposal) => (
          <Proposal
            key={proposal.id}
            proposal={proposal}
            signed={several}
            // Le bouton s'en va avec sa ligne : le focus revient en haut de la feuille.
            onRefused={() => (proposals.length > 1 ? title.current?.focus() : focusPage())}
          />
        ))}
      </ul>
    </section>
  );
}

interface ProposalProps {
  proposal: SearchProposal;
  /** Plusieurs agents proposent : chacun signe. */
  signed: boolean;
  onRefused: () => void;
}

function Proposal({ proposal, signed, onRefused }: ProposalProps) {
  const { id, search_id, before, after, reason, agent_name, proposed_at } = proposal;
  const accept = useAcceptProposal();
  const refuse = useRefuseProposal();
  const searches = useJobSearches();
  const navigate = useNavigate();
  const toast = useToast();
  // Répondue, elle ne l'est qu'une fois : ses boutons attendent que la ligne s'en aille.
  const busy = accept.isPending || refuse.isPending || accept.isSuccess || refuse.isSuccess;
  // La recherche porte peut-être un nom que la personne a choisi.
  const saved = before && searches.data?.items.find((search) => search.id === search_id);
  const subject = before
    ? `Changer ${quoteFr(saved?.name ?? before.query)}`
    : `Nouvelle recherche ${quoteFr(after.query)}`;
  const unchanged = unchangedText(proposal);

  return (
    <li className={styles.proposal}>
      <div className={words.about}>
        <h3>{subject}</h3>
        <p className={words.text}>{quoteFr(reason)}</p>
        {signed && (
          <p className={words.signature}>
            {agent_name}, {momentText(proposed_at)}
          </p>
        )}
      </div>
      <ProposalRows proposal={proposal} />
      {unchanged && <p className={words.signature}>Ne change pas. {frenchSpacing(unchanged)}</p>}
      <div className={words.gestures}>
        <Button
          size="sm"
          loading={accept.isPending}
          disabled={busy}
          onClick={() =>
            accept.mutate(id, {
              onSuccess: ({ search, searched }) => {
                if (searched) toast.success('Recherche enregistrée.');
                else
                  toast.info(
                    "Recherche enregistrée, mais le service d'offres ne répond pas. Hublot réessaiera.",
                  );
                void navigate(`/app/offers?search=${search.id}`);
                focusPage();
              },
              onError: (error) => toast.error(problemOf(error)),
            })
          }
        >
          Accepter <span className="visually-hidden">: {subject}</span>
        </Button>
        <Button
          variant="ghost"
          size="sm"
          loading={refuse.isPending}
          disabled={busy}
          onClick={() =>
            refuse.mutate(id, {
              onSuccess: () => {
                toast.success("Proposition refusée. Rien n'a changé.");
                onRefused();
              },
              onError: (error) => toast.error(errorMessage(error)),
            })
          }
        >
          Refuser <span className="visually-hidden">: {subject}</span>
        </Button>
      </div>
    </li>
  );
}

/** Dix recherches au plus : le serveur le dit sur le nom. */
function problemOf(error: Error): string {
  if (isApiError(error, 'VALIDATION_ERROR'))
    return Object.values(error.details ?? {})[0] ?? error.message;
  return errorMessage(error);
}
