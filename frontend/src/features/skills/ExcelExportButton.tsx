/**
 * « Exporter en Excel » : compétences, réalisations, certifications et
 * candidatures, dans un fichier à montrer à un conseiller. Le même bouton sert
 * dans la page Compétences et dans les paramètres.
 */
import { useExportSkills } from '../../api/skills';
import { Button, type ButtonVariant } from '../../design/components/Button';
import { DownloadIcon } from '../../design/components/icons';
import { useToast } from '../../design/components/toastContext';
import { errorMessage } from '../../lib/errors';
import { saveFile } from '../../platform';

export function ExcelExportButton({ variant }: { variant: ButtonVariant }) {
  const exportSkills = useExportSkills();
  const toast = useToast();
  return (
    <Button
      variant={variant}
      icon={<DownloadIcon />}
      loading={exportSkills.isPending}
      onClick={() =>
        exportSkills.mutate(undefined, {
          onSuccess: ({ blob, filename }) => {
            saveFile(blob, filename);
            toast.success('Export Excel téléchargé.');
          },
          onError: (error) => toast.error(errorMessage(error)),
        })
      }
    >
      Exporter en Excel
    </Button>
  );
}
