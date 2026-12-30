/**
 * Les gestes de la personne sur une certification, chacun avec sa confirmation.
 */
import {
  type CertificationChoice,
  useRemoveCertification,
  useSetCertification,
} from '../../api/certifications';
import { useToast } from '../../design/components/toastContext';
import { errorMessage } from '../../lib/errors';

const CONFIRMATIONS: Record<CertificationChoice, string> = {
  planned: 'Ajoutée à vos certifications prévues.',
  passed: 'Ajoutée à vos certifications obtenues.',
  dismissed: 'Hublot AI ne la conseillera plus.',
};

export function useCertificationChoices() {
  const toast = useToast();
  const save = useSetCertification();
  const remove = useRemoveCertification();

  /** Vrai si le geste a réussi. */
  const confirm = async (action: Promise<unknown>, message: string): Promise<boolean> => {
    try {
      await action;
      toast.success(message);
      return true;
    } catch (error) {
      toast.error(errorMessage(error));
      return false;
    }
  };

  let pendingId: string | null = null;
  if (save.isPending) pendingId = save.variables.id;
  else if (remove.isPending) pendingId = remove.variables;

  return {
    choose: (id: string, status: CertificationChoice) =>
      confirm(save.mutateAsync({ id, status }), CONFIRMATIONS[status]),
    /** Hublot oublie ce choix ; il peut de nouveau conseiller la certification. */
    forget: (id: string) =>
      confirm(remove.mutateAsync(id), 'Certification retirée de votre liste.'),
    /** Certification dont le geste s'enregistre. */
    pendingId,
  };
}
