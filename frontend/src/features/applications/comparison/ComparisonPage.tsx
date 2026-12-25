/**
 * Comparaison de deux annonces (`/app/applications/compare?first=…&second=…`) : ce
 * qui les sépare d'un coup d'œil, puis l'avis de Hublot.
 *
 * Toute la page suit une seule grille : l'intitulé, une annonce, l'autre. La ligne
 * sous leurs noms est l'horizon ; le soleil s'y lève du côté que Hublot conseille.
 */
import { Link, useLocation, useSearchParams } from 'react-router';
import { useApplication, useApplications } from '../../../api/applications';
import { isApiError } from '../../../api/client';
import { useComparison } from '../../../api/comparison';
import { ButtonLink } from '../../../design/components/Button';
import { InfoTip } from '../../../design/components/InfoTip';
import { ArrowLeftIcon } from '../../../design/components/icons';
import { PageHeader } from '../../../design/components/PageHeader';
import { EmptyState, ErrorState, LoadingState } from '../../../design/components/States';
import { errorMessage } from '../../../lib/errors';
import { useDocumentTitle } from '../../../lib/useDocumentTitle';
import applicationStyles from '../Applications.module.css';
import styles from './Comparison.module.css';
import { ComparisonRows } from './ComparisonRows';
import { HublotOpinion } from './HublotOpinion';
import { OfferHead } from './OfferHead';

export function ComparisonPage() {
  useDocumentTitle('Comparer deux annonces');
  const [params, setParams] = useSearchParams();
  // Retour à la liste avec les filtres qu'elle avait.
  const { state } = useLocation() as { state: { search?: string } | null };

  const firstId = params.get('first') ?? undefined;
  const secondId = params.get('second') ?? undefined;
  const first = useApplication(firstId);
  const second = useApplication(secondId === firstId ? undefined : secondId);
  const [a, b] = [first.data, second.data];
  const comparison = useComparison(a?.id, b?.id).data?.comparison;
  const advisedId = comparison && !comparison.outdated ? comparison.preferred_id : null;
  const applications = useApplications();

  const choose = (side: 'first' | 'second') => (id: string) =>
    setParams({ ...Object.fromEntries(params), [side]: id }, { replace: true, state });

  const header = (
    <PageHeader
      back={
        <Link
          to={`/app/applications${state?.search ?? '?view=list'}`}
          className={applicationStyles.back}
        >
          <ArrowLeftIcon size={16} />
          Candidatures
        </Link>
      }
      title="Comparer deux annonces"
      info={
        <InfoTip label="Le tableau">
          Ce qui sépare les deux annonces vient en premier, leurs points communs ensuite. Le tableau
          se remplit avec vos candidatures ; seul l'avis de Hublot utilise l'IA.
        </InfoTip>
      }
    />
  );

  if (applications.data && applications.data.total < 2)
    return (
      <>
        {header}
        <EmptyState
          title="Il faut deux candidatures pour comparer."
          action={<ButtonLink to="/app/applications?new=1">Ajouter une candidature</ButtonLink>}
        />
      </>
    );

  const queries = [first, second];
  const missing = queries.some(({ error }) => isApiError(error, 'NOT_FOUND'));
  const failure = queries.find(({ error }) => error && !isApiError(error, 'NOT_FOUND'));
  const loading = queries.some(({ isLoading }) => isLoading);
  let invitation = 'Choisissez deux annonces : ce qui les sépare apparaîtra ici.';
  if (missing) invitation = 'Cette candidature est introuvable. Choisissez-en une autre.';
  else if (a || b) invitation = "Choisissez l'autre annonce : ce qui les sépare apparaîtra ici.";

  return (
    <>
      {header}
      <div className={styles.page}>
        <table className={styles.table}>
          <caption className="visually-hidden">Les deux annonces côte à côte</caption>
          <thead>
            <tr>
              <td className={styles.corner} />
              <OfferHead
                label="Première annonce"
                offer={a}
                other={b}
                advised={a !== undefined && advisedId === a.id}
                onChoose={choose('first')}
              />
              <OfferHead
                label="Seconde annonce"
                offer={b}
                other={a}
                advised={b !== undefined && advisedId === b.id}
                onChoose={choose('second')}
              />
            </tr>
          </thead>
          {a && b && <ComparisonRows first={a} second={b} />}
        </table>

        {a && b ? (
          <HublotOpinion key={`${a.id} ${b.id}`} first={a} second={b} />
        ) : (
          <div className={styles.state}>
            {failure && (
              <ErrorState
                message={errorMessage(failure.error)}
                onRetry={() => void failure.refetch()}
              />
            )}
            {!failure && loading && <LoadingState label="Chargement des annonces…" />}
            {!failure && !loading && <p role={missing ? 'alert' : undefined}>{invitation}</p>}
          </div>
        )}
      </div>
    </>
  );
}
