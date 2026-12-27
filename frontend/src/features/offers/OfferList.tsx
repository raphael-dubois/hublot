/**
 * Les offres trouvées. Au-dessus de l'horizon, celles qui répondent à la
 * recherche ; en dessous, celles qui s'en approchent.
 */
import { useState } from 'react';
import type { JobOffer } from '../../api/types';
import { Button } from '../../design/components/Button';
import { CheckIcon } from '../../design/components/icons';
import { InfoTip } from '../../design/components/InfoTip';
import styles from './Offers.module.css';
import { citedText, factsText, offerButtonId, seenText, whereText } from './offerText';

/** Offres montrées d'emblée, au-dessus puis au-dessous de l'horizon. */
const FIRST_EXACT = 20;
const FIRST_CLOSE = 10;

interface OfferListProps {
  offers: readonly JobOffer[];
  /** Offres arrivées depuis la dernière visite. */
  isNew: (offer: JobOffer) => boolean;
  openId: string | undefined;
  onOpen: (offer: JobOffer) => void;
  onRestore: (offer: JobOffer) => void;
}

export function OfferList(props: OfferListProps) {
  const exact = props.offers.filter((offer) => offer.exact);
  const close = props.offers.filter((offer) => !offer.exact);
  return (
    <div className={styles.lists}>
      {exact.length > 0 && (
        <>
          {/* À l'écran, la phrase au-dessus de la liste le dit déjà. */}
          <h2 className="visually-hidden">Offres exactes</h2>
          <OfferGroup {...props} label="Offres exactes" offers={exact} first={FIRST_EXACT} />
        </>
      )}
      {close.length > 0 && (
        <section aria-labelledby="offres-proches" className={exact.length ? styles.below : ''}>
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

function OfferGroup({
  offers,
  first,
  label,
  isNew,
  openId,
  onOpen,
  onRestore,
}: OfferListProps & { first: number; label: string }) {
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
  isNew,
  open,
  onOpen,
}: {
  offer: JobOffer;
  isNew: boolean;
  open: boolean;
  onOpen: () => void;
}) {
  const facts = factsText(offer);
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
      {offer.skills.length > 0 && <p className={styles.rowDetail}>{citedText(offer.skills)}</p>}
      <p className={styles.rowFoot}>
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
