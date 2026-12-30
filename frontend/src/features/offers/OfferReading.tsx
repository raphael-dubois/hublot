/**
 * Lire une offre : à côté de la liste sur grand écran, dans un panneau ailleurs.
 * Les compétences de la personne y sont surlignées, comme sur une annonce de
 * papier.
 */
import { Fragment, useEffect, useId, useRef } from 'react';
import { useHideOffer, useJobOffer, useTrackOffer } from '../../api/jobSearch';
import type { AgentWord, JobOffer } from '../../api/types';
import { Button, ButtonLink } from '../../design/components/Button';
import { Drawer } from '../../design/components/Drawer';
import { CheckIcon, ExternalIcon, PlusIcon } from '../../design/components/icons';
import { ErrorState, LoadingState } from '../../design/components/States';
import { useToast } from '../../design/components/toastContext';
import { errorMessage } from '../../lib/errors';
import { LeftWords } from '../agents/LeftWords';
import styles from './Offers.module.css';
import { advertBlocks, factsText, highlighted, offerButtonId, onSite, seenText } from './offerText';

interface OfferReadingProps {
  offer: JobOffer;
  /** Les raisons des agents qui l'ont gardée. */
  words: readonly AgentWord[];
  /** La personne vient d'écarter l'offre. */
  onHidden: () => void;
}

/** Colonne de lecture. À monter de nouveau pour chaque offre (`key`). */
export function OfferPane({
  offer,
  words,
  onHidden,
  chosen,
}: OfferReadingProps & {
  /** La personne a choisi cette offre : le focus suit la lecture. */
  chosen: boolean;
}) {
  const titleId = useId();
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (chosen) title.current?.focus({ preventScroll: true });
  }, [chosen]);

  return (
    <section aria-labelledby={titleId} className={styles.pane}>
      <Button
        variant="secondary"
        size="sm"
        className={styles.back}
        onClick={() => document.getElementById(offerButtonId(offer.id))?.focus()}
      >
        Revenir à la liste
      </Button>
      <h2 ref={title} id={titleId} tabIndex={-1} className={styles.paneTitle}>
        {offer.title}
      </h2>
      <Facts offer={offer} />
      <div className={styles.actions}>
        <Actions offer={offer} onHidden={onHidden} />
      </div>
      <LeftWords words={words} />
      <Advert offer={offer} />
    </section>
  );
}

/** La même lecture, dans un panneau. */
export function OfferDrawer({
  offer,
  words,
  onHidden,
  onClose,
}: Omit<OfferReadingProps, 'offer'> & {
  offer: JobOffer | undefined;
  onClose: () => void;
}) {
  return (
    <Drawer
      open={offer !== undefined}
      onClose={onClose}
      size="lg"
      title={offer?.title}
      footer={offer && <Actions offer={offer} onHidden={onHidden} />}
    >
      {offer && (
        <div className={styles.reading}>
          <Facts offer={offer} />
          <LeftWords words={words} />
          <Advert offer={offer} />
        </div>
      )}
    </Drawer>
  );
}

/**
 * Le même panneau, hors d'une recherche : une offre gardée par un agent peut ne plus être
 * dans aucune.
 */
export function SingleOfferDrawer({
  offer,
  words,
  onHidden,
  onClose,
}: Omit<OfferReadingProps, 'offer'> & {
  offer: Pick<JobOffer, 'id' | 'title'> | null;
  onClose: () => void;
}) {
  const detail = useJobOffer(offer?.id);
  return (
    <Drawer
      open={offer !== null}
      onClose={onClose}
      size="lg"
      title={offer?.title}
      footer={offer && detail.data && <Actions offer={detail.data} onHidden={onHidden} />}
    >
      {offer && (
        <div className={styles.reading}>
          {detail.data && <Facts offer={detail.data} />}
          <LeftWords words={words} />
          <Advert offer={detail.data ?? { id: offer.id, skills: [] }} />
        </div>
      )}
    </Drawer>
  );
}

function Facts({ offer }: { offer: JobOffer }) {
  const facts = factsText(offer);
  return (
    <div className={styles.facts}>
      <p>
        <strong>{offer.company}</strong>
        {offer.location && `, ${offer.location}`}
      </p>
      {facts && <p>{facts}</p>}
      <p className={styles.quiet}>{seenText(offer)}</p>
    </div>
  );
}

function Actions({ offer, onHidden }: Pick<OfferReadingProps, 'offer' | 'onHidden'>) {
  const toast = useToast();
  const track = useTrackOffer();
  const hide = useHideOffer();
  const onError = (error: unknown) => toast.error(errorMessage(error));
  return (
    <>
      {offer.application_id ? (
        <ButtonLink to={`/app/applications/${offer.application_id}`} icon={<CheckIcon />}>
          Voir ma candidature
        </ButtonLink>
      ) : (
        <Button
          icon={<PlusIcon />}
          loading={track.isPending}
          onClick={() =>
            track.mutate(offer.id, {
              onSuccess: () => toast.success('Offre suivie : elle est dans vos candidatures.'),
              onError,
            })
          }
        >
          Suivre cette offre
        </Button>
      )}
      <ButtonLink
        to={offer.url}
        target="_blank"
        rel="noopener noreferrer"
        variant="secondary"
        icon={<ExternalIcon />}
      >
        Voir l'annonce <span className="visually-hidden">{onSite(offer.site)} (nouvel onglet)</span>
      </ButtonLink>
      <Button
        variant="ghost"
        loading={hide.isPending}
        onClick={() =>
          hide.mutate({ id: offer.id, hidden: true }, { onSuccess: onHidden, onError })
        }
      >
        Écarter
      </Button>
    </>
  );
}

/** L'annonce, avec ses titres et ses listes. */
function Advert({ offer }: { offer: Pick<JobOffer, 'id' | 'skills'> }) {
  const detail = useJobOffer(offer.id);
  if (detail.isPending) return <LoadingState label="Chargement de l'annonce…" />;
  if (detail.isError) {
    return (
      <ErrorState
        title="Impossible d'afficher l'annonce."
        message={errorMessage(detail.error)}
        onRetry={() => void detail.refetch()}
      />
    );
  }
  const { text } = detail.data;
  if (!text) return <p className={styles.quiet}>Son texte se lit seulement sur le site.</p>;
  const { skills } = offer;
  return (
    <>
      {skills.length > 0 && (
        <p className={styles.legend}>
          Vos compétences citées :{' '}
          {skills.map((skill) => (
            <mark key={skill} className={styles.mark}>
              {skill}
            </mark>
          ))}
        </p>
      )}
      <div className={styles.advert}>
        {advertBlocks(text).map((block, i) => {
          if (block.kind === 'title') return <h3 key={i}>{block.text}</h3>;
          if (block.kind === 'list') {
            return (
              <ul key={i}>
                {block.items.map((item, j) => (
                  <li key={j}>
                    <Highlighted text={item} skills={skills} />
                  </li>
                ))}
              </ul>
            );
          }
          return (
            <p key={i}>
              {block.lines.map((line, j) => (
                <Fragment key={j}>
                  {j > 0 && <br />}
                  <Highlighted text={line} skills={skills} />
                </Fragment>
              ))}
            </p>
          );
        })}
      </div>
    </>
  );
}

function Highlighted({ text, skills }: { text: string; skills: readonly string[] }) {
  return highlighted(text, skills).map((piece, i) =>
    piece.skill ? (
      <mark key={i} className={styles.mark}>
        {piece.text}
      </mark>
    ) : (
      piece.text
    ),
  );
}
