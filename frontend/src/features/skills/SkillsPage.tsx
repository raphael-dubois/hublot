/**
 * Compétences (`/app/skills`) : laquelle travailler d'abord et pourquoi, ce que
 * la personne a déjà, et les certifications qui le prouvent.
 */
import { useState } from 'react';
import { Button } from '../../design/components/Button';
import { InfoTip } from '../../design/components/InfoTip';
import { PlusIcon } from '../../design/components/icons';
import { PageHeader } from '../../design/components/PageHeader';
import { useDocumentTitle } from '../../lib/useDocumentTitle';
import { AddSkillDrawer } from './AddSkillDrawer';
import { CertificationsSection } from './CertificationsSection';
import { ExcelExportButton } from './ExcelExportButton';
import styles from './Skills.module.css';
import { SkillsTracker } from './SkillsTracker';

export function SkillsPage() {
  useDocumentTitle('Compétences');
  const [adding, setAdding] = useState(false);
  return (
    <>
      <PageHeader
        title="Compétences"
        description="Ce que vos annonces demandent, et ce que vous avez déjà."
        info={
          <InfoTip label="Le suivi des compétences">
            Hublot AI lit les annonces de vos candidatures en cours et les compare à votre profil et
            à vos réalisations. Vous gardez le dernier mot sur chaque compétence. L'export Excel
            réunit ce suivi, vos réalisations et vos candidatures, à montrer à un conseiller.
          </InfoTip>
        }
        actions={
          <>
            <Button variant="secondary" icon={<PlusIcon />} onClick={() => setAdding(true)}>
              Ajouter une compétence
            </Button>
            <ExcelExportButton variant="ghost" />
          </>
        }
      />
      <div className={styles.page}>
        <SkillsTracker />
        <CertificationsSection />
      </div>
      <AddSkillDrawer open={adding} onClose={() => setAdding(false)} />
    </>
  );
}
