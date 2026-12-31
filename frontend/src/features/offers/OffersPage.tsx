/**
 * Offres (`/app/offers`) : plusieurs recherches enregistrées, chacune sur tous les sites
 * à la fois. Lire chaque annonce, et ajouter les bonnes aux candidatures. La recherche
 * et l'offre ouvertes, et l'ordre de la liste, vivent dans l'adresse.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import { useAgentWords } from '../../api/agents';
import { isApiError } from '../../api/client';
import {
  useCreateSearch,
  useDeleteSearch,
  useIsSearching,
  useJobSearch,
  useJobSearches,
  useMarkSearchSeen,
  useRunSearch,
  useUpdateSearch,
} from '../../api/jobSearch';
import { useProfile } from '../../api/profile';
import type {
  AgentWord,
  JobCriteria,
  JobOffer,
  JobSearch,
  JobSearchDetail,
  JobSearchesOverview,
  Profile,
} from '../../api/types';
import { AtWork } from '../../components/AtWork';
import { ConfirmDialog } from '../../design/components/ConfirmDialog';
import { FormAlert } from '../../design/components/Field';
import { ChevronDownIcon } from '../../design/components/icons';
import { InfoTip } from '../../design/components/InfoTip';
import { PageHeader } from '../../design/components/PageHeader';
import { ErrorState, LoadingState } from '../../design/components/States';
import { useToast } from '../../design/components/toastContext';
import { errorMessage } from '../../lib/errors';
import { useDocumentTitle } from '../../lib/useDocumentTitle';
import { useMediaQuery } from '../../lib/useMediaQuery';
import { SearchProposals } from '../agents/SearchProposals';
import { wordsByOffer } from '../agents/words';
import styles from './Offers.module.css';
import { OfferResults } from './OfferResults';
import { OfferSearchForm } from './OfferSearchForm';
import { criteriaFrom, spokenText } from './offerText';
import { ReservedSearch } from './ReservedSearch';
import { SearchAlert } from './SearchAlert';
import searchStyles from './Searches.module.css';
import { SearchLine, SearchSwitcher } from './SearchSwitcher';

export function OffersPage() {
  useDocumentTitle('Offres');
  const searches = useJobSearches();
  const profile = useProfile();
  // Attendus avec le reste : la liste ne change pas d'ordre après coup. Sans eux, en cas
  // de panne, la page marche quand même.
  const words = useAgentWords();
  const failed = [searches, profile].find((query) => query.isError);
  const closed = searches.data !== undefined && searches.data.access !== 'open';
  return (
    <>
      <PageHeader
        title="Offres"
        description={!closed && 'Les annonces de plusieurs sites, réunies pour vos recherches.'}
        info={
          <InfoTip label="La recherche d'offres">
            {closed
              ? "Les conditions de freehire demandent un forfait pour montrer ses offres à d'autres, même gratuitement. La recherche est donc réservée à la personne qui a installé ce Hublot."
              : "Hublot interroge freehire, qui réunit les annonces de LinkedIn, HelloWork, Welcome to the Jungle et des sites d'employeurs. Seuls le poste, le lieu et vos critères lui sont envoyés."}
          </InfoTip>
        }
      />
      {failed ? (
        <ErrorState message={errorMessage(failed.error)} onRetry={() => void failed.refetch()} />
      ) : !searches.data || !profile.data || !words.isFetched ? (
        <LoadingState label="Chargement des offres…" />
      ) : closed ? (
        <ReservedSearch access={searches.data.access} profile={profile.data} />
      ) : (
        <Searches opening={searches.data} profile={profile.data} words={words.data?.items} />
      )}
    </>
  );
}

function Searches({
  opening,
  profile,
  words,
}: {
  opening: JobSearchesOverview;
  profile: Profile;
  /** Laissés par les agents. */
  words: readonly AgentWord[] | undefined;
}) {
  // Relue ici : une recherche qui vient d'être ajoutée est là quand l'adresse la nomme.
  const { data: overview = opening } = useJobSearches();
  const { items } = overview;
  const [params, setParams] = useSearchParams();
  const asked = params.get('search');
  // Sans recherche précise dans l'adresse, la première qui a du nouveau.
  const current =
    items.find(({ id }) => id === asked) ??
    items.find((search) => search.new_offers > 0) ??
    items.at(0);
  const adding = !current || params.get('new') === '1';

  // Elle entre dans l'adresse : une fois ses offres vues, la page ne saute pas ailleurs.
  const openId = adding ? undefined : current.id;
  useEffect(() => {
    if (!openId || openId === asked) return;
    setParams(
      (now) => {
        now.set('search', openId);
        return now;
      },
      { replace: true },
    );
  }, [openId, asked, setParams]);
  const open = (id: string | undefined) =>
    setParams(id ? { search: id } : {}, { replace: true, flushSync: true });

  // Au téléphone, la recherche se replie : les offres arrivent d'abord.
  const phone = useMediaQuery('(max-width: 48rem)');
  const [unfolded, setUnfolded] = useState(false);
  const [editingId, setEditingId] = useState<string>();
  const editing = openId !== undefined && editingId === openId;
  const folded = phone && !unfolded;

  // Un formulaire qui se ferme rend le focus à la recherche ou, sans recherche, à la page.
  const anchor = useRef<HTMLButtonElement>(null);
  const formClosed = useRef(false);
  const formOpen = editing || (adding && current !== undefined);
  useEffect(() => {
    if (!formClosed.current || formOpen) return;
    formClosed.current = false;
    (anchor.current ?? document.getElementById('contenu'))?.focus({ preventScroll: true });
  });
  const closeForm = () => {
    formClosed.current = true;
    setUnfolded(false);
    setEditingId(undefined);
  };

  const reasons = useMemo(() => wordsByOffer(words ?? []), [words]);
  const detail = useJobSearch(openId);
  const create = useCreateSearch();
  const run = useRunSearch();
  const searching = useIsSearching(openId);
  const isNew = useNewOffers(detail.isFetching || searching ? undefined : detail.data);

  // Une recherche trop ancienne se relance quand la personne l'ouvre.
  const { mutate: refresh } = run;
  const due = !adding && current.refresh_due;
  useEffect(() => {
    if (openId && due) refresh({ id: openId, change: null });
  }, [openId, due, refresh]);

  const failure = run.isError && run.variables.id === openId ? run.error : null;
  const switcher = (
    <SearchSwitcher
      searches={items}
      openId={openId}
      leaveTo={current?.id}
      onChoose={() => setUnfolded(false)}
      editing={editing}
      onEdit={() => setEditingId(editing ? undefined : openId)}
      editButton={phone ? undefined : anchor}
    />
  );

  return (
    <div className={styles.page}>
      <SearchProposals />
      <div className={styles.search}>
        {adding ? (
          <>
            {current && !phone && switcher}
            <NewSearch
              // La première recherche part du profil ; les autres, du lieu et du contrat
              // de celle que la personne vient de quitter.
              criteria={
                current ? { ...current.criteria, query: '', sites: [] } : criteriaFrom(profile)
              }
              create={create}
              onCreated={({ id }) => {
                closeForm();
                open(id);
              }}
              onCancel={
                current &&
                (() => {
                  closeForm();
                  open(current.id);
                })
              }
            />
          </>
        ) : (
          <>
            {phone && !editing && (
              <button
                ref={anchor}
                type="button"
                className={searchStyles.bar}
                aria-label={unfolded ? undefined : `Mes recherches : ${spokenText(current)}`}
                aria-expanded={unfolded}
                onClick={() => setUnfolded(!unfolded)}
              >
                {unfolded ? <strong>Mes recherches</strong> : <SearchLine search={current} />}
                <ChevronDownIcon />
              </button>
            )}
            {(!phone || (unfolded && !editing)) && switcher}
            {editing ? (
              <EditSearch
                key={current.id}
                search={current}
                run={run}
                searching={searching}
                onDone={closeForm}
                onDeleted={() => {
                  closeForm();
                  open(undefined);
                }}
              />
            ) : (
              !folded && <SearchAlert search={current} />
            )}
            {failure && !isApiError(failure, 'VALIDATION_ERROR') && (
              <FormAlert>{errorMessage(failure)}</FormAlert>
            )}
          </>
        )}
      </div>

      {adding ? (
        <p role="status" className={styles.quiet}>
          {create.isPending ? (
            <AtWork>Hublot cherche vos offres…</AtWork>
          ) : (
            !current &&
            'Hublot réunit les annonces de plusieurs sites, puis guette les nouvelles pour vous.'
          )}
        </p>
      ) : detail.data ? (
        <OfferResults
          key={current.id}
          search={detail.data}
          alternance={
            overview.la_bonne_alternance && detail.data.criteria.contract_type === 'apprenticeship'
          }
          reasons={reasons}
          isNew={isNew}
          searching={searching}
          failed={failure !== null}
          onRun={(change) => run.mutate({ id: current.id, change })}
        />
      ) : detail.isError ? (
        <ErrorState message={errorMessage(detail.error)} onRetry={() => void detail.refetch()} />
      ) : (
        <LoadingState label="Chargement des offres…" />
      )}
    </div>
  );
}

/** Une recherche de plus, ou la toute première. */
function NewSearch({
  criteria,
  create,
  onCreated,
  onCancel,
}: {
  criteria: JobCriteria;
  create: ReturnType<typeof useCreateSearch>;
  onCreated: (search: JobSearchDetail) => void;
  onCancel?: () => void;
}) {
  const invalid = isApiError(create.error, 'VALIDATION_ERROR') ? create.error.details : null;
  return (
    <>
      <h2 className={styles.sentence}>Que cherchez-vous ?</h2>
      <OfferSearchForm
        criteria={criteria}
        searching={create.isPending}
        errors={invalid}
        onSearch={(wanted) => create.mutate(wanted, { onSuccess: onCreated })}
        onCancel={onCancel}
      />
      {create.isError && (!invalid || invalid.name) && (
        <FormAlert>{invalid?.name ?? errorMessage(create.error)}</FormAlert>
      )}
    </>
  );
}

/** Critères et nom de la recherche ouverte. Seuls de nouveaux critères la relancent. */
function EditSearch({
  search,
  run,
  searching,
  onDone,
  onDeleted,
}: {
  search: JobSearch;
  run: ReturnType<typeof useRunSearch>;
  searching: boolean;
  onDone: () => void;
  onDeleted: () => void;
}) {
  const { id, name, criteria } = search;
  const update = useUpdateSearch();
  const remove = useDeleteSearch();
  const toast = useToast();
  const [confirming, setConfirming] = useState(false);
  const error = update.error ?? (run.variables?.id === id ? run.error : null);
  return (
    <>
      <OfferSearchForm
        criteria={criteria}
        saved={{ name, onDelete: () => setConfirming(true) }}
        searching={searching || update.isPending}
        errors={isApiError(error, 'VALIDATION_ERROR') ? error.details : null}
        onSearch={(wanted, chosenName) => {
          if (JSON.stringify(wanted) === JSON.stringify(criteria))
            update.mutate({ id, name: chosenName }, { onSuccess: onDone });
          else run.mutate({ id, change: { ...wanted, name: chosenName } }, { onSuccess: onDone });
        }}
        onCancel={onDone}
      />
      <ConfirmDialog
        open={confirming}
        title={`Supprimer « ${name} » ?`}
        confirmLabel="Supprimer la recherche"
        loading={remove.isPending}
        onCancel={() => setConfirming(false)}
        onConfirm={() =>
          remove.mutate(id, {
            onSuccess: () => {
              toast.success('Recherche supprimée.');
              onDeleted();
            },
            onError: (failure) => {
              setConfirming(false);
              toast.error(errorMessage(failure));
            },
          })
        }
      >
        Ses offres partent avec elle. Vos candidatures restent.
      </ConfirmDialog>
    </>
  );
}

/**
 * Offres nouvelles, tant que la page reste ouverte, d'une recherche à l'autre : les
 * lire les rend « vues ». `search` : la recherche ouverte, une fois à jour.
 */
function useNewOffers(search: JobSearchDetail | undefined) {
  const [fresh, setFresh] = useState<ReadonlySet<string>>(new Set());
  const { mutate: markSeen } = useMarkSearchSeen();
  const arrived = (search?.offers ?? []).filter((offer) => offer.is_new && !fresh.has(offer.id));
  // Retenues pendant le rendu : une relecture de la liste ne les oublie pas.
  if (arrived.length > 0) setFresh(new Set([...fresh, ...arrived.map((offer) => offer.id)]));
  // Même sans nouvelle offre : ouvrir une recherche lit aussi ses notifications.
  const id = search?.id;
  useEffect(() => {
    if (id) markSeen(id);
  }, [id, fresh, markSeen]);
  return (offer: JobOffer) => fresh.has(offer.id);
}
