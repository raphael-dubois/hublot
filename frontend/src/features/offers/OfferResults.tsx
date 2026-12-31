/**
 * La réponse à une recherche : la phrase de Hublot, les sites et l'ordre, la liste et
 * l'annonce ouverte. À monter de nouveau pour chaque recherche (`key`).
 */
import { useEffect, useId, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import { useHideOffer } from '../../api/jobSearch';
import type {
  AgentWord,
  JobOffer,
  JobSearchDetail,
  JobSearchPatch,
  JobSite,
} from '../../api/types';
import { AtWork } from '../../components/AtWork';
import { Button } from '../../design/components/Button';
import { FilterIcon } from '../../design/components/icons';
import { Segmented } from '../../design/components/Segmented';
import { EmptyState } from '../../design/components/States';
import { useToast } from '../../design/components/toastContext';
import { formatSince } from '../../lib/dates';
import { isOneOf } from '../../lib/enums';
import { errorMessage } from '../../lib/errors';
import { useMediaQuery } from '../../lib/useMediaQuery';
import { ApprenticeshipNote } from './ApprenticeshipNote';
import { DomainNote } from './DomainNote';
import { OfferDrawer, OfferPane } from './OfferReading';
import { OfferList } from './OfferList';
import styles from './Offers.module.css';
import {
  answerText,
  grouped,
  inOrder,
  OFFER_ORDERS,
  offerButtonId,
  type OfferOrder,
  sitesText,
} from './offerText';
import searchStyles from './Searches.module.css';
import { SiteChoices } from './SiteChoices';
import { SiteLinks } from './SiteLinks';

/** À partir de cette largeur, l'annonce se lit à côté de la liste. */
const SIDE_BY_SIDE = '(min-width: 75rem)';
/** Le temps de cocher plusieurs sites avant que Hublot ne cherche. */
const SITES_DELAY_MS = 1000;

interface OfferResultsProps {
  search: JobSearchDetail;
  /** La bonne alternance répond à cette recherche. */
  alternance: boolean;
  /** Pourquoi des agents ont gardé certaines offres. */
  reasons: ReadonlyMap<string, readonly AgentWord[]>;
  isNew: (offer: JobOffer) => boolean;
  searching: boolean;
  /** Le service n'a pas répondu la dernière fois. */
  failed: boolean;
  /** Relance la recherche, avec ce qui change ou telle quelle. */
  onRun: (change: JobSearchPatch | null) => void;
}

/**
 * Sites choisis. La liste suit tout de suite ; la recherche, un instant plus tard, ou
 * dès que la personne s'en va.
 */
function useSites(saved: JobSite[], save: (sites: JobSite[]) => void) {
  const [draft, setDraft] = useState<JobSite[] | null>(null);
  const waiting = useRef<{ timer: number; save: () => void } | null>(null);
  const flush = () => {
    const last = waiting.current;
    if (!last) return;
    window.clearTimeout(last.timer);
    waiting.current = null;
    last.save();
  };
  useEffect(() => flush, []);
  const choose = (sites: JobSite[]) => {
    setDraft(sites);
    if (waiting.current) window.clearTimeout(waiting.current.timer);
    waiting.current = {
      timer: window.setTimeout(flush, SITES_DELAY_MS),
      save: () => save(sites),
    };
  };
  const sites = draft ?? saved;
  // Pas encore enregistrés, ou refusés par une panne.
  return { sites, choose, pending: sites.join() !== saved.join() };
}

export function OfferResults({
  search,
  alternance,
  reasons,
  isNew,
  searching,
  failed,
  onRun,
}: OfferResultsProps) {
  const { criteria, domain, searched_at, truncated, offers } = search;
  const [params, setParams] = useSearchParams();
  const wide = useMediaQuery(SIDE_BY_SIDE);
  const toast = useToast();
  const restore = useHideOffer();
  const sitesId = useId();
  const [sitesOpen, setSitesOpen] = useState(false);
  const [chosen, setChosen] = useState(false);
  const { sites, choose, pending } = useSites(criteria.sites, (next) => onRun({ sites: next }));
  const busy = searching || (pending && !failed);

  const orderParam = params.get('sort');
  const order = isOneOf(OFFER_ORDERS, orderParam) ? orderParam : 'recent';
  const setParam = (name: string, value: string | null) =>
    setParams(
      (current) => {
        if (value) current.set(name, value);
        else current.delete(name);
        return current;
      },
      // Sans attendre : l'ordre choisi se coche aussitôt.
      { replace: true, flushSync: true },
    );

  const shown = inOrder(
    offers.filter((offer) => sites.length === 0 || sites.includes(offer.site_key)),
    order,
  );
  // Dans l'ordre de la liste : les gardées, les exactes, puis les proches.
  const groups = grouped(shown, reasons);
  const readable = [...groups.kept, ...groups.exact, ...groups.close].filter(
    ({ hidden }) => !hidden,
  );
  const asked = readable.find((offer) => offer.id === params.get('offer'));
  const open = asked ?? (wide ? readable[0] : undefined);
  const words = (open && reasons.get(open.id)) ?? [];
  const read = (offer: JobOffer | undefined) => {
    setChosen(offer !== undefined);
    setParam('offer', offer?.id ?? null);
  };
  /** Le focus passe à l'offre suivante ou, le panneau fermé, à « Annuler ». */
  const afterHiding = () => {
    if (!open) return;
    if (wide) {
      read(readable[readable.indexOf(open) + 1]);
      setChosen(true);
    } else {
      read(undefined);
      window.setTimeout(() => document.getElementById(offerButtonId(open.id))?.focus());
    }
  };

  const working = <AtWork>Hublot cherche vos offres…</AtWork>;
  const elsewhere = (
    <div className={styles.elsewhere}>
      {criteria.contract_type === 'apprenticeship' && <ApprenticeshipNote ready={alternance} />}
      <SiteLinks query={criteria.query} place={criteria.place}>
        Cherchez aussi sur
      </SiteLinks>
    </div>
  );
  if (offers.length === 0) {
    return (
      <>
        <div role="status">
          {busy ? (
            working
          ) : searched_at === null ? (
            <EmptyState
              title="Le service d'offres n'a pas encore répondu."
              hour="dusk"
              action={
                <Button variant="secondary" onClick={() => onRun(null)}>
                  Réessayer
                </Button>
              }
            >
              Votre recherche est enregistrée : rien n'est perdu.
            </EmptyState>
          ) : (
            <EmptyState
              title="Aucune offre pour cette recherche."
              hour="dusk"
              action={
                sites.length > 0 && (
                  <Button variant="secondary" onClick={() => onRun({ sites: [] })}>
                    Chercher sur tous les sites
                  </Button>
                )
              }
            >
              Essayez un intitulé plus court, ou une grande ville proche.
            </EmptyState>
          )}
        </div>
        {elsewhere}
      </>
    );
  }

  const exact = readable.filter((offer) => offer.exact).length;
  // Gardée par un agent, une offre reste même quand la recherche a changé : elle n'est
  // alors ni exacte, ni proche.
  const close = groups.close.filter(({ hidden }) => !hidden).length;
  const fresh = readable.filter(isNew).length;
  let answer = answerText(exact, close, truncated);
  if (shown.length === 0) answer = "Aucune des offres gardées n'est sur ces sites.";
  else if (readable.length === 0) answer = 'Vous avez tout écarté.';
  else if (searched_at === null) answer = "Le service d'offres n'a pas encore répondu.";
  // Un ordre n'est proposé que s'il change quelque chose.
  const orders: { value: OfferOrder; label: string }[] = [{ value: 'recent', label: 'Récentes' }];
  if (offers.some((offer) => offer.distance_km)) orders.push({ value: 'near', label: 'Proches' });
  if (offers.some((offer) => offer.skills.length > 0))
    orders.push({ value: 'match', label: 'Selon mon profil' });
  return (
    <>
      <div className={styles.answer}>
        <div className={styles.reply}>
          <div role="status">
            {busy ? (
              working
            ) : (
              <>
                <p className={styles.sentence}>{answer}</p>
                <p className={styles.quiet}>
                  {truncated && 'Précisez pour voir les autres. '}
                  {fresh > 0 && `${fresh} ${fresh === 1 ? 'nouvelle' : 'nouvelles'}. `}
                  {searched_at
                    ? `Recherche faite ${formatSince(searched_at)}. `
                    : 'Votre recherche est enregistrée. '}
                  <button
                    type="button"
                    className={styles.linkButton}
                    onClick={() => onRun(pending ? { sites } : null)}
                  >
                    Actualiser
                  </button>
                </p>
              </>
            )}
          </div>
          {domain && !busy && <DomainNote domain={domain} query={criteria.query} />}
        </div>
        <div className={styles.tools}>
          <Button
            variant="secondary"
            size="sm"
            icon={<FilterIcon size={16} />}
            className={searchStyles.sitesButton}
            aria-expanded={sitesOpen}
            aria-controls={sitesOpen ? sitesId : undefined}
            onClick={() => setSitesOpen(!sitesOpen)}
          >
            {sitesText(sites)}
          </Button>
          {orders.length > 1 && (
            <Segmented<OfferOrder>
              label="Ordre des offres"
              name="offer-order"
              size="sm"
              value={order}
              options={orders}
              onChange={(value) => setParam('sort', value === 'recent' ? null : value)}
            />
          )}
        </div>
        {sitesOpen && (
          <SiteChoices
            id={sitesId}
            offers={offers.filter((offer) => !offer.hidden)}
            sites={sites}
            alternance={alternance}
            onChange={choose}
          />
        )}
      </div>

      <div className={styles.results} data-searching={busy || undefined}>
        <div className={styles.column}>
          <OfferList
            offers={shown}
            reasons={reasons}
            isNew={isNew}
            openId={open?.id}
            onOpen={read}
            onRestore={(offer) =>
              restore.mutate(
                { id: offer.id, hidden: false },
                { onError: (error) => toast.error(errorMessage(error)) },
              )
            }
          />
          {elsewhere}
        </div>
        {wide
          ? open && (
              <OfferPane
                key={open.id}
                offer={open}
                words={words}
                chosen={chosen}
                onHidden={afterHiding}
              />
            )
          : null}
      </div>
      {!wide && (
        <OfferDrawer
          offer={open}
          words={words}
          onHidden={afterHiding}
          onClose={() => read(undefined)}
        />
      )}
    </>
  );
}
