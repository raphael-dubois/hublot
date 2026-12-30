/**
 * Les offres trouvées. D'abord celles qu'un agent a gardées, avec sa raison. Au-dessus
 * de l'horizon, celles qui répondent à la recherche ; en dessous, celles qui s'en
 * approchent.
 */
import { useState } from 'react';
import type { AgentWord, JobOffer } from '../../api/types';
import { Button } from '../../design/components/Button';
import { CheckIcon } from '../../design/components/icons';
import { InfoTip } from '../../design/components/InfoTip';
import { quoteFr } from '../../lib/typography';
import { AgentSign } from '../agents/AgentSign';
import { momentText } from '../agents/visits';
import sheetStyles from '../agents/Words.module.css';
import { authorsOf, authorsText } from '../agents/words';
import styles from './Offers.module.css';
import { citedText, factsText, grouped, offerButtonId, seenText, whereText } from './offerText';

/** Offres montrées d'emblée, au-dessus puis au-dessous de l'horizon. */
const FIRST_EXACT = 20;
const FIRST_CLOSE = 10;
/** Et de celles que les agents ont gardées. */
const FIRST_KEPT = 5;

interface OfferListProps {
  offers: readonly JobOffer[];
  /** Pourquoi des agents ont gardé certaines d'entre elles. */
  reasons: ReadonlyMap<string, readonly AgentWord[]>;
  /** Offres arrivées depuis la dernière visite. */
  isNew: (offer: JobOffer) => boolean;
  openId: string | undefined;
  onOpen: (offer: JobOffer) => void;
  onRestore: (offer: JobOffer) => void;
}

export function OfferList(props: OfferListProps) {
  const { kept, exact, close } = grouped(props.offers, props.reasons);
  const exactOnes = (
    <OfferGroup {...props} label="Offres exactes" offers={exact} first={FIRST_EXACT} />
  );
  return (
    <div className={styles.lists}>
      {kept.length > 0 && <KeptOffers {...props} offers={kept} />}
      {exact.length > 0 &&
        (kept.length > 0 ? (
          <section aria-labelledby="autres-offres">
            <h2 id="autres-offres" className={styles.groupTitle}>
              Les autres offres
            </h2>
            {exactOnes}
          </section>
        ) : (
          <>
            {/* À l'écran, la phrase au-dessus de la liste le dit déjà. */}
            <h2 className="visually-hidden">Offres exactes</h2>
            {exactOnes}
          </>
        ))}
      {close.length > 0 && (
        <section
          aria-labelledby="offres-proches"
          className={exact.length + kept.length > 0 ? styles.below : ''}
        >
          <div className={styles.groupHead}>
            <h2 id="offres-proches" className={styles.groupTitle}>
              Offres proches
            </h2>
            <InfoTip label="Les offres proches">
              Leur intitulé ne contient pas tous vos mots, mais il en contient au moins la moitié.
            </InfoTip>
          </div>
          <OfferGroup {...props} label="Offres proches" offers={close} first={FIRST_CLOSE} />
        </section>
      )}
    </div>
  );
}

/** Les offres gardées, sur la feuille de l'agent : ce sont ses mots, pas ceux de Hublot. */
function KeptOffers(props: OfferListProps) {
  const words = props.offers.flatMap(({ id }) => props.reasons.get(id) ?? []);
  const [last] = words.toSorted((a, b) => b.created_at.localeCompare(a.created_at));
  const alone = authorsOf(words).length === 1;
  const unread = words.some(({ seen_at }) => seen_at === null);
  return (
    <section
      aria-labelledby="offres-gardees"
      className={`${sheetStyles.sheet} ${sheetStyles.kept}`}
      data-lit={unread || undefined}
    >
      <div className={sheetStyles.keptHead}>
        <AgentSign size={28} lit={unread} />
        <h2 id="offres-gardees" className={styles.groupTitle}>
          Gardées par {alone ? authorsText(words) : 'vos agents'}
        </h2>
        <InfoTip label="Les offres gardées">
          Un agent a lu vos offres et garde celles-ci, avec sa raison. Les autres restent dans la
          liste : il ne cache rien. Si vous en écartez une, il le saura à son prochain passage.
        </InfoTip>
        {alone && last && <p className={styles.quiet}>{momentText(last.created_at)}</p>}
      </div>
      <OfferGroup {...props} label="Offres gardées" first={FIRST_KEPT} signed={!alone} />
    </section>
  );
}

function OfferGroup({
  offers,
  reasons,
  signed = false,
  first,
  label,
  isNew,
  openId,
  onOpen,
  onRestore,
}: OfferListProps & {
  first: number;
  label: string;
  /** Plusieurs agents en ont gardé : chaque raison dit de qui elle vient. */
  signed?: boolean;
}) {
  const [all, setAll] = useState(false);
  const shown = all ? offers : offers.slice(0, first);
  const rest = offers.length - shown.length;
  return (
    <>
      <ul className={styles.list} aria-label={label}>
        {shown.map((offer) =>
          offer.hidden ? (
            <li key={offer.id} className={styles.hidden}>
              Offre écartée.
              <Button
                id={offerButtonId(offer.id)}
                variant="ghost"
                size="sm"
                onClick={() => onRestore(offer)}
              >
                Annuler
                <span className="visually-hidden"> et garder {offer.title}</span>
              </Button>
            </li>
          ) : (
            <OfferRow
              key={offer.id}
              offer={offer}
              reasons={reasons.get(offer.id) ?? []}
              signed={signed}
              isNew={isNew(offer)}
              open={offer.id === openId}
              onOpen={() => onOpen(offer)}
            />
          ),
        )}
      </ul>
      {rest > 0 && (
        <Button variant="secondary" size="sm" onClick={() => setAll(true)}>
          {rest === 1 ? 'Afficher la dernière' : `Afficher les ${rest} autres`}
        </Button>
      )}
    </>
  );
}

function OfferRow({
  offer,
  reasons,
  signed,
  isNew,
  open,
  onOpen,
}: {
  offer: JobOffer;
  reasons: readonly AgentWord[];
  signed: boolean;
  isNew: boolean;
  open: boolean;
  onOpen: () => void;
}) {
  const facts = factsText(offer);
  const [reason] = reasons;
  return (
    <li className={styles.row} data-open={open || undefined}>
      <h3 className={styles.rowTitle}>
        <button
          type="button"
          id={offerButtonId(offer.id)}
          className={styles.rowButton}
          aria-current={open || undefined}
          onClick={onOpen}
        >
          {offer.title}
        </button>
      </h3>
      <p>{whereText(offer)}</p>
      {facts && <p className={styles.rowDetail}>{facts}</p>}
      {reason ? (
        <p>{quoteFr(reason.text)}</p>
      ) : (
        offer.skills.length > 0 && <p className={styles.rowDetail}>{citedText(offer.skills)}</p>
      )}
      <p className={styles.rowFoot}>
        {signed && <strong>{authorsText(reasons)}</strong>}
        {isNew && <span className={styles.new}>Nouvelle</span>}
        {seenText(offer)}
        {offer.application_id && (
          <span className={styles.tracked}>
            <CheckIcon size={14} />
            Suivie
          </span>
        )}
      </p>
    </li>
  );
}
