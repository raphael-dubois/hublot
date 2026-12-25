/**
 * Candidatures (`/app/applications`) : un tableau par statut ou une liste, avec
 * les mêmes filtres, et le bilan de toute la recherche. L'affichage, les filtres
 * et le tri vivent dans l'adresse : la page se recharge, se partage, et se
 * retrouve en revenant d'une candidature.
 */
import { useId, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import {
  useApplicationFacets,
  useApplicationPages,
  useUpdateApplication,
} from '../../api/applications';
import { useSavedFilters } from '../../api/savedFilters';
import type { ApplicationStatus, ApplicationSummary } from '../../api/types';
import { Button } from '../../design/components/Button';
import { Drawer } from '../../design/components/Drawer';
import { PlusIcon } from '../../design/components/icons';
import { InfoTip } from '../../design/components/InfoTip';
import { PageHeader } from '../../design/components/PageHeader';
import { EmptyState, ErrorState, LoadingState } from '../../design/components/States';
import { useToast } from '../../design/components/toastContext';
import { isOneOf } from '../../lib/enums';
import { errorMessage } from '../../lib/errors';
import { applicationColumnLabels } from '../../lib/labels';
import { useDocumentTitle } from '../../lib/useDocumentTitle';
import { useMediaQuery } from '../../lib/useMediaQuery';
import { ApplicationFormDrawer } from './ApplicationFormDrawer';
import { statusSideEffects } from './applicationForm';
import { ApplicationList } from './ApplicationList';
import { FilterBar, type View, ViewSwitch } from './FilterBar';
import { FilterPanel } from './FilterPanel';
import styles from './Filters.module.css';
import {
  activeFilters,
  type ApplicationFilter,
  canonicalQuery,
  countLabel,
  facetQuery,
  filterQuery,
  NO_FILTER,
  readableQuery,
  readFilter,
} from './filters';
import { KanbanBoard } from './KanbanBoard';
import { ResultsBar } from './ResultsBar';
import { Review } from './review/Review';
import { SavedFilters } from './SavedFilters';

/** La liste se charge en descendant ; le tableau, d'un coup, dans la limite de l'API. */
const LIST_PAGE = 50;
const BOARD_PAGE = 200;
/** Affichages qui s'écrivent dans l'adresse ; le tableau est celui par défaut. */
const OTHER_VIEWS: readonly View[] = ['list', 'review'];

export function ApplicationsPage() {
  useDocumentTitle('Candidatures');
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const toast = useToast();
  const phone = useMediaQuery('(max-width: 48rem)');
  const panelId = useId();
  const filtersButton = useRef<HTMLButtonElement>(null);
  const [panelOpen, setPanelOpen] = useState(false);
  const [announcement, setAnnouncement] = useState('');

  const viewParam = params.get('view');
  const view = isOneOf(OTHER_VIEWS, viewParam) ? viewParam : 'board';
  const creating = params.get('new') === '1';
  const filter = readFilter(params);
  const query = filterQuery(filter);

  /** Change une partie de l'adresse. Sans attendre : une case se coche aussitôt. */
  const go = (next: { view?: View; creating?: boolean; filter?: ApplicationFilter }) => {
    const search = new URLSearchParams(filterQuery(next.filter ?? filter));
    const shown = next.view ?? view;
    if (shown !== 'board') search.set('view', shown);
    if (next.creating ?? creating) search.set('new', '1');
    void navigate({ search: readableQuery(search) }, { replace: true, flushSync: true });
  };
  const show = (next: ApplicationFilter) => go({ filter: next });
  const clear = () => show({ ...NO_FILTER, sort: filter.sort });

  const pages = useApplicationPages(
    query,
    view === 'list' ? LIST_PAGE : BOARD_PAGE,
    view !== 'review',
  );
  const items = pages.data?.pages.flatMap((page) => page.items) ?? [];
  const total = pages.data?.pages.at(-1)?.total ?? null;
  /** Le tableau ne montre pas tout : on le dit, avec le vrai nombre par colonne. */
  const cut = view === 'board' && total !== null && items.length < total;

  const facets = useApplicationFacets(facetQuery(filter), cut || filter.skill.length > 0);
  const skillName = (key: string) =>
    facets.data?.skills.find((skill) => skill.key === key)?.name ?? key;
  const tags = activeFilters(filter, skillName);
  const filtered = tags.length > 0 || filter.q !== '';

  const saved = useSavedFilters().data?.items ?? [];
  const applied = saved.find((item) => canonicalQuery(item.query) === query);

  const update = useUpdateApplication();
  const move = (application: ApplicationSummary, status: ApplicationStatus) =>
    update.mutate(
      { id: application.id, patch: { status, ...statusSideEffects(application, status) } },
      {
        onSuccess: () =>
          setAnnouncement(
            `Candidature ${application.company} déplacée vers « ${applicationColumnLabels[status]} ».`,
          ),
        onError: (error) => toast.error(errorMessage(error)),
      },
    );

  const filterHelp = (
    <InfoTip label="Les filtres">
      Sur une même ligne, les choix s'ajoutent. D'une ligne à l'autre, ils se combinent. Chaque
      nombre dit combien de candidatures vous verriez.
    </InfoTip>
  );
  const panel = <FilterPanel filter={filter} onChange={show} />;
  const addButton = (
    <Button icon={<PlusIcon />} onClick={() => go({ creating: true })}>
      Ajouter une candidature
    </Button>
  );

  const header = (
    <PageHeader
      title="Candidatures"
      description="Suivez chaque offre, de l'envie de postuler jusqu'à la réponse."
      info={
        <InfoTip label="Les trois affichages">
          Dans le tableau, glissez une carte d'une colonne à l'autre, ou changez son statut avec son
          menu. Dans la liste, cochez deux candidatures pour les comparer. Le bilan dit lesquelles
          obtiennent un entretien.
        </InfoTip>
      }
      actions={addButton}
    />
  );
  const form = <ApplicationFormDrawer open={creating} onClose={() => go({ creating: false })} />;

  // Le bilan porte sur toute la recherche : les filtres attendent dans l'adresse.
  if (view === 'review')
    return (
      <>
        {header}
        <div className={styles.toolbar}>
          <ViewSwitch view={view} onView={(next) => go({ view: next })} />
        </div>
        <Review addButton={addButton} />
        {form}
      </>
    );

  return (
    <>
      {header}

      <FilterBar
        view={view}
        onView={(next) => go({ view: next })}
        search={filter.q}
        onSearch={(q) => show({ ...filter, q })}
        sort={filter.sort}
        onSort={(sort) => show({ ...filter, sort })}
        active={tags.length}
        panelId={phone ? undefined : panelId}
        panelOpen={panelOpen}
        onTogglePanel={() => setPanelOpen(!panelOpen)}
        filtersButton={filtersButton}
      />

      <SavedFilters
        filters={saved}
        applied={applied}
        onApply={(item) => show(readFilter(new URLSearchParams(item?.query)))}
      />

      {phone ? (
        <Drawer
          open={panelOpen}
          onClose={() => setPanelOpen(false)}
          title="Filtres"
          info={filterHelp}
          footer={
            <>
              <Button onClick={() => setPanelOpen(false)}>
                {total ? `Voir ${countLabel(total)}` : 'Aucune candidature'}
              </Button>
              {tags.length > 0 && (
                <Button variant="ghost" className={styles.drawerClear} onClick={clear}>
                  Tout effacer
                </Button>
              )}
            </>
          }
        >
          {panel}
        </Drawer>
      ) : (
        panelOpen && (
          <section id={panelId} className={styles.panel} aria-label="Filtres">
            {panel}
            <div className={styles.panelHelp}>{filterHelp}</div>
          </section>
        )
      )}

      <ResultsBar
        active={filtered}
        total={total}
        tags={tags}
        onChange={show}
        onClear={() => {
          clear();
          filtersButton.current?.focus();
        }}
        query={query}
        saved={saved}
        applied={applied}
      />

      <p className="visually-hidden" aria-live="polite">
        {announcement}
      </p>

      {pages.isPending && <LoadingState label="Chargement des candidatures…" />}
      {pages.isError && !pages.isFetchNextPageError && (
        <ErrorState message={errorMessage(pages.error)} onRetry={() => void pages.refetch()} />
      )}
      {pages.isSuccess && items.length === 0 && !filtered && (
        <EmptyState title="Ajoutez votre première candidature." action={addButton}>
          Notez chaque offre qui vous intéresse : Hublot vous rappellera quand relancer et préparera
          l'entretien avec vous.
        </EmptyState>
      )}
      {items.length > 0 && (
        <div className={styles.content} data-stale={pages.isPlaceholderData || undefined}>
          {view === 'board' ? (
            <>
              {cut && (
                <p className={styles.cut}>
                  {items.length} candidatures sur {total?.toLocaleString('fr-FR')} sont affichées.
                  Filtrez pour voir les autres.
                </p>
              )}
              <KanbanBoard
                applications={items}
                shownStatuses={filter.status}
                counts={cut ? facets.data?.status : undefined}
                onMove={move}
              />
            </>
          ) : (
            <ApplicationList
              applications={items}
              total={total ?? items.length}
              hasMore={pages.hasNextPage}
              onMore={() => {
                if (!pages.isFetching) void pages.fetchNextPage();
              }}
              loadingMore={pages.isFetchingNextPage}
              moreFailed={pages.isFetchNextPageError}
            />
          )}
        </div>
      )}

      {form}
    </>
  );
}
