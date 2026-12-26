/**
 * Offres (`/app/offers`) : chercher un poste sur tous les sites à la fois, lire
 * chaque annonce, et ajouter les bonnes aux candidatures. L'offre ouverte et
 * l'ordre de la liste vivent dans l'adresse.
 */
import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router';
import { isApiError } from '../../api/client';
import {
  useHideOffer,
  useJobSearch,
  useLastSearch,
  useMarkOffersSeen,
  useSearchOffers,
} from '../../api/jobSearch';
import { useProfile } from '../../api/profile';
import type { JobOffer, JobSearch, Profile } from '../../api/types';
import { AtWork } from '../../components/AtWork';
import { Button } from '../../design/components/Button';
import { FormAlert } from '../../design/components/Field';
import { InfoTip } from '../../design/components/InfoTip';
import { PageHeader } from '../../design/components/PageHeader';
import { Segmented } from '../../design/components/Segmented';
import { EmptyState, ErrorState, LoadingState } from '../../design/components/States';
import { useToast } from '../../design/components/toastContext';
import { formatSince } from '../../lib/dates';
import { isOneOf } from '../../lib/enums';
import { errorMessage } from '../../lib/errors';
import { useDocumentTitle } from '../../lib/useDocumentTitle';
import { useMediaQuery } from '../../lib/useMediaQuery';
import { DomainNote } from './DomainNote';
import { OfferDrawer, OfferPane } from './OfferReading';
import { OfferList } from './OfferList';
import { OfferSearchForm } from './OfferSearchForm';
import styles from './Offers.module.css';
import {
  answerText,
  criteriaText,
  inOrder,
  OFFER_ORDERS,
  offerButtonId,
  type OfferOrder,
} from './offerText';
import { ReservedSearch } from './ReservedSearch';
import { SiteLinks } from './SiteLinks';

/** À partir de cette largeur, l'annonce se lit à côté de la liste. */
const SIDE_BY_SIDE = '(min-width: 75rem)';

export function OffersPage() {
  useDocumentTitle('Offres');
  const search = useJobSearch();
  const profile = useProfile();
  const failed = [search, profile].find((query) => query.isError);
  const closed = search.data !== undefined && search.data.access !== 'open';
  return (
    <>
      <PageHeader
        title="Offres"
        description={!closed && 'Les annonces de plusieurs sites, réunies pour votre recherche.'}
        info={
          <InfoTip label="La recherche d'offres">
            {closed
              ? "Les conditions de freehire demandent un forfait pour montrer ses offres à d'autres, même gratuitement. La recherche est donc réservée à la personne qui a installé ce Hublot."
              : "Hublot interroge freehire, qui réunit les annonces de LinkedIn, HelloWork, Welcome to the Jungle et des sites d'employeurs. Seuls le poste, le lieu et vos critères lui sont envoyés. Hublot cherche de nouveau quand vous revenez, deux fois par jour au plus."}
          </InfoTip>
        }
      />
      {failed ? (
        <ErrorState message={errorMessage(failed.error)} onRetry={() => void failed.refetch()} />
      ) : !search.data || !profile.data ? (
        <LoadingState label="Chargement des offres…" />
      ) : closed ? (
        <ReservedSearch access={search.data.access} profile={profile.data} />
      ) : (
        <OpenSearch search={search.data} profile={profile.data} />
      )}
    </>
  );
}

function OpenSearch({ search, profile }: { search: JobSearch; profile: Profile }) {
  const { criteria } = search;
  // Au téléphone, la recherche faite se replie : les offres arrivent d'abord.
  const phone = useMediaQuery('(max-width: 48rem)');
  const [editing, setEditing] = useState(false);
  const run = useSearchOffers();
  // Hublot a pu lancer la recherche tout seul, à l'ouverture.
  const last = useLastSearch();
  const searching = last?.status === 'pending';
  const invalid = isApiError(last?.error, 'VALIDATION_ERROR') ? last.error.details : null;
  return (
    <div className={styles.page}>
      <div className={styles.search}>
        {!criteria && <h2 className={styles.sentence}>Que cherchez-vous ?</h2>}
        {phone && criteria && !editing ? (
          <div className={styles.summary}>
            <p>{criteriaText(criteria)}</p>
            <Button variant="secondary" size="sm" onClick={() => setEditing(true)}>
              Modifier
            </Button>
          </div>
        ) : (
          <OfferSearchForm
            criteria={criteria}
            profile={profile}
            searching={searching}
            errors={invalid}
            onSearch={(wanted) => run.mutate(wanted, { onSuccess: () => setEditing(false) })}
          />
        )}
        {last?.status === 'error' && !invalid && <FormAlert>{errorMessage(last.error)}</FormAlert>}
      </div>
      <Results search={search} searching={searching} onRefresh={() => run.mutate(null)} />
    </div>
  );
}

/** Offres nouvelles, tant que la page reste ouverte : les lire les rend « vues ». */
function useNewOffers(offers: readonly JobOffer[]) {
  const [fresh, setFresh] = useState<ReadonlySet<string>>(new Set());
  const { mutate: markSeen } = useMarkOffersSeen();
  const arrived = offers.filter((offer) => offer.is_new && !fresh.has(offer.id));
  // Retenues pendant le rendu : une relecture de la liste ne les oublie pas.
  if (arrived.length > 0) setFresh(new Set([...fresh, ...arrived.map((offer) => offer.id)]));
  useEffect(() => {
    if (fresh.size > 0) markSeen();
  }, [fresh, markSeen]);
  return (offer: JobOffer) => fresh.has(offer.id);
}

function Results({
  search: { criteria, domain, searched_at, truncated, items },
  searching,
  onRefresh,
}: {
  search: JobSearch;
  searching: boolean;
  onRefresh: () => void;
}) {
  const [params, setParams] = useSearchParams();
  const wide = useMediaQuery(SIDE_BY_SIDE);
  const toast = useToast();
  const restore = useHideOffer();
  const isNew = useNewOffers(items);
  const [chosen, setChosen] = useState(false);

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

  const shown = inOrder(items, order);
  // Dans l'ordre de la liste : les exactes, puis les proches.
  const readable = [true, false].flatMap((exact) =>
    shown.filter((offer) => offer.exact === exact && !offer.hidden),
  );
  const asked = readable.find((offer) => offer.id === params.get('offer'));
  const open = asked ?? (wide ? readable[0] : undefined);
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
  if (!criteria || !searched_at) {
    return (
      <p role="status" className={styles.quiet}>
        {searching
          ? working
          : 'Hublot réunit les annonces de plusieurs sites, puis guette les nouvelles pour vous.'}
      </p>
    );
  }

  const elsewhere = (
    <SiteLinks query={criteria.query} place={criteria.place}>
      Cherchez aussi sur
    </SiteLinks>
  );
  if (readable.length === 0 && items.length === 0) {
    return (
      <>
        <div role="status">
          {searching ? (
            working
          ) : (
            <EmptyState title="Aucune offre pour cette recherche." hour="dusk">
              Essayez un intitulé plus court, ou une grande ville proche.
            </EmptyState>
          )}
        </div>
        <div className={styles.elsewhere}>{elsewhere}</div>
      </>
    );
  }

  const exact = readable.filter((offer) => offer.exact).length;
  const fresh = readable.filter(isNew).length;
  // Un ordre n'est proposé que s'il change quelque chose.
  const orders: { value: OfferOrder; label: string }[] = [{ value: 'recent', label: 'Récentes' }];
  if (items.some((offer) => offer.distance_km)) orders.push({ value: 'near', label: 'Proches' });
  if (items.some((offer) => offer.skills.length > 0))
    orders.push({ value: 'match', label: 'Selon mon profil' });
  return (
    <>
      <div className={styles.answer}>
        <div role="status">
          {searching ? (
            working
          ) : (
            <>
              <p className={styles.sentence}>
                {readable.length > 0
                  ? answerText(exact, readable.length - exact, truncated)
                  : 'Vous avez tout écarté.'}
              </p>
              <p className={styles.quiet}>
                {truncated && 'Précisez le poste ou le lieu pour voir les autres. '}
                {fresh > 0 && `${fresh} ${fresh === 1 ? 'nouvelle' : 'nouvelles'}. `}
                Recherche faite {formatSince(searched_at)}.{' '}
                <button type="button" className={styles.linkButton} onClick={onRefresh}>
                  Actualiser
                </button>
              </p>
            </>
          )}
        </div>
        {domain && !searching && <DomainNote domain={domain} query={criteria.query} />}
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

      <div className={styles.results} data-searching={searching || undefined}>
        <div className={styles.column}>
          <OfferList
            offers={shown}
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
          <div className={styles.elsewhere}>{elsewhere}</div>
        </div>
        {wide
          ? open && <OfferPane key={open.id} offer={open} chosen={chosen} onHidden={afterHiding} />
          : null}
      </div>
      {!wide && <OfferDrawer offer={open} onHidden={afterHiding} onClose={() => read(undefined)} />}
    </>
  );
}
