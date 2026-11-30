/**
 * Candidatures (`/app/applications`) : vue kanban par statut (glisser-déposer
 * ou sélecteur de statut au clavier) et vue liste filtrable (statut, contrat,
 * recherche, tri). Création et modification dans un panneau latéral.
 * Les filtres vivent dans l'URL : une vue filtrée se partage et se recharge.
 */
import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { useApplications, useUpdateApplication } from '../../api/applications';
import type { Application, ApplicationStatus } from '../../api/types';
import { Button } from '../../design/components/Button';
import { Select, TextInput } from '../../design/components/Field';
import { BoardIcon, ListIcon, PlusIcon, SearchIcon } from '../../design/components/icons';
import { PageHeader } from '../../design/components/PageHeader';
import { Segmented } from '../../design/components/Segmented';
import { EmptyState, ErrorState, LoadingState } from '../../design/components/States';
import { errorMessage } from '../../lib/errors';
import { useToast } from '../../design/components/toastContext';
import { APPLICATION_STATUSES, CONTRACT_TYPES, isOneOf } from '../../lib/enums';
import {
  applicationColumnLabels,
  applicationStatusLabels,
  contractTypeLabels,
} from '../../lib/labels';
import { useDebouncedValue } from '../../lib/useDebouncedValue';
import { useDocumentTitle } from '../../lib/useDocumentTitle';
import { ApplicationFormDrawer } from './ApplicationFormDrawer';
import { statusSideEffects } from './applicationForm';
import { ApplicationList } from './ApplicationList';
import styles from './Applications.module.css';
import { KanbanBoard } from './KanbanBoard';

type View = 'board' | 'list';
const SORTS = ['updated_desc', 'created_desc', 'follow_up_asc'] as const;
type Sort = (typeof SORTS)[number];
const SORT_LABELS: Record<Sort, string> = {
  updated_desc: 'Dernière mise à jour',
  created_desc: "Date d'ajout",
  follow_up_asc: 'Prochaine relance',
};

export function ApplicationsPage() {
  useDocumentTitle('Candidatures');
  const [params, setParams] = useSearchParams();
  const view: View = params.get('view') === 'list' ? 'list' : 'board';
  const contract = isOneOf(CONTRACT_TYPES, params.get('contract')) ? params.get('contract') : null;
  const status = isOneOf(APPLICATION_STATUSES, params.get('status')) ? params.get('status') : null;
  const sortParam = params.get('sort');
  const sort: Sort = isOneOf(SORTS, sortParam) ? sortParam : 'updated_desc';
  const [search, setSearch] = useState(params.get('q') ?? '');
  const q = useDebouncedValue(search.trim());
  const creating = params.get('new') === '1';
  const [announcement, setAnnouncement] = useState('');

  const applications = useApplications({
    q: q || undefined,
    contract_type: contract ?? undefined,
    ...(view === 'list' ? { status: status ?? undefined, sort } : {}),
  });
  const update = useUpdateApplication();
  const toast = useToast();

  const setParam = (key: string, value: string | null) =>
    setParams(
      (previous) => {
        const next = new URLSearchParams(previous);
        if (value) next.set(key, value);
        else next.delete(key);
        return next;
      },
      { replace: true },
    );

  const move = (application: Application, next: ApplicationStatus) => {
    const patch = { status: next, ...statusSideEffects(application, next) };
    update.mutate(
      { id: application.id, patch },
      {
        onSuccess: () =>
          setAnnouncement(
            `Candidature ${application.company} déplacée vers « ${applicationColumnLabels[next]} ».`,
          ),
        onError: (error) => toast.error(errorMessage(error)),
      },
    );
  };

  const items = applications.data?.items ?? [];
  const filtered = Boolean(q || contract || (view === 'list' && status));

  return (
    <>
      <PageHeader
        title="Candidatures"
        description="Suivez chaque offre, de l'envie de postuler jusqu'à la réponse."
        actions={
          <Button icon={<PlusIcon />} onClick={() => setParam('new', '1')}>
            Ajouter une candidature
          </Button>
        }
      />

      <div className={styles.toolbar}>
        <Segmented<View>
          label="Affichage"
          name="applications-view"
          value={view}
          onChange={(value) => setParam('view', value === 'list' ? 'list' : null)}
          options={[
            {
              value: 'board',
              label: (
                <>
                  <BoardIcon size={16} /> Tableau
                </>
              ),
            },
            {
              value: 'list',
              label: (
                <>
                  <ListIcon size={16} /> Liste
                </>
              ),
            },
          ]}
        />
        <div className={styles.filters}>
          <label className={styles.search}>
            <SearchIcon />
            <span className="visually-hidden">Rechercher une candidature</span>
            <TextInput
              type="search"
              value={search}
              placeholder="Entreprise, poste, lieu…"
              onChange={(event) => {
                setSearch(event.target.value);
                setParam('q', event.target.value.trim() || null);
              }}
            />
          </label>
          <label className={styles.filter}>
            <span className="visually-hidden">Type de contrat</span>
            <Select
              value={contract ?? ''}
              onChange={(event) => setParam('contract', event.target.value || null)}
            >
              <option value="">Tous les contrats</option>
              {CONTRACT_TYPES.map((c) => (
                <option key={c} value={c}>
                  {contractTypeLabels[c]}
                </option>
              ))}
            </Select>
          </label>
          {view === 'list' && (
            <>
              <label className={styles.filter}>
                <span className="visually-hidden">Statut</span>
                <Select
                  value={status ?? ''}
                  onChange={(event) => setParam('status', event.target.value || null)}
                >
                  <option value="">Tous les statuts</option>
                  {APPLICATION_STATUSES.map((s) => (
                    <option key={s} value={s}>
                      {applicationStatusLabels[s]}
                    </option>
                  ))}
                </Select>
              </label>
              <label className={styles.filter}>
                <span className="visually-hidden">Trier par</span>
                <Select
                  value={sort}
                  onChange={(event) =>
                    setParam(
                      'sort',
                      event.target.value === 'updated_desc' ? null : event.target.value,
                    )
                  }
                >
                  {SORTS.map((s) => (
                    <option key={s} value={s}>
                      Tri : {SORT_LABELS[s]}
                    </option>
                  ))}
                </Select>
              </label>
            </>
          )}
        </div>
      </div>

      <p className="visually-hidden" aria-live="polite">
        {announcement}
      </p>

      {applications.isPending && <LoadingState label="Chargement des candidatures…" />}
      {applications.isError && (
        <ErrorState
          message={errorMessage(applications.error)}
          onRetry={() => void applications.refetch()}
        />
      )}
      {applications.isSuccess && items.length === 0 && !filtered && (
        <EmptyState
          title="Ajoutez votre première candidature."
          action={
            <Button icon={<PlusIcon />} onClick={() => setParam('new', '1')}>
              Ajouter une candidature
            </Button>
          }
        >
          Notez chaque offre qui vous intéresse : Hublot vous rappellera quand relancer et préparera
          l'entretien avec vous.
        </EmptyState>
      )}
      {applications.isSuccess && items.length === 0 && filtered && (
        <p className={styles.noResult}>
          Aucune candidature ne correspond à ces filtres.{' '}
          <button
            type="button"
            className={styles.linkButton}
            onClick={() => {
              setSearch('');
              setParams(view === 'list' ? { view: 'list' } : {}, { replace: true });
            }}
          >
            Effacer les filtres
          </button>
        </p>
      )}
      {items.length > 0 &&
        (view === 'board' ? (
          <>
            <p className={styles.boardHint}>
              Glissez une carte d'une colonne à l'autre, ou changez son statut avec le sélecteur de
              la carte.
            </p>
            <KanbanBoard applications={items} onMove={move} />
          </>
        ) : (
          <ApplicationList applications={items} />
        ))}

      <ApplicationFormDrawer open={creating} onClose={() => setParam('new', null)} />
    </>
  );
}
