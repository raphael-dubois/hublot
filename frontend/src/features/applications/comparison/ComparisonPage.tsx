/**
 * Comparaison de deux annonces (`/app/applications/compare?first=…&second=…`).
 * Livrée par l'issue #83 : la page invite d'ici là à choisir deux candidatures.
 */
import { ButtonLink } from '../../../design/components/Button';
import { PageHeader } from '../../../design/components/PageHeader';
import { EmptyState } from '../../../design/components/States';
import { useDocumentTitle } from '../../../lib/useDocumentTitle';

export function ComparisonPage() {
  useDocumentTitle('Comparer deux annonces');
  return (
    <>
      <PageHeader title="Comparer deux annonces" />
      <EmptyState
        title="Choisissez deux candidatures."
        action={<ButtonLink to="/app/applications?view=list">Ouvrir mes candidatures</ButtonLink>}
      />
    </>
  );
}
