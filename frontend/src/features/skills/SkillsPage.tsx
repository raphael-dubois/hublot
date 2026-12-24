/**
 * Compétences (`/app/skills`) : ce que les annonces demandent, ce que la
 * personne a déjà, et les certifications qui le prouvent.
 */
import { InfoTip } from '../../design/components/InfoTip';
import { PageHeader } from '../../design/components/PageHeader';
import { useDocumentTitle } from '../../lib/useDocumentTitle';
import { CertificationsSection } from './CertificationsSection';
import { SkillsTracker } from './SkillsTracker';

export function SkillsPage() {
  useDocumentTitle('Compétences');
  return (
    <>
      <PageHeader
        title="Compétences"
        description="Ce que vos annonces demandent, et ce que vous avez déjà."
        info={
          <InfoTip label="Le suivi des compétences">
            Hublot lit les annonces de vos candidatures en cours et les compare à votre profil et à
            vos réalisations. Les compétences les plus demandées viennent en premier.
          </InfoTip>
        }
      />
      <SkillsTracker />
      <CertificationsSection />
    </>
  );
}
