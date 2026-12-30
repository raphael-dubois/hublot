/**
 * Réglage de l'IA automatique (*Paramètres → Hublot AI*) : un interrupteur, son effet
 * en une phrase, et ce qui part chez Google dans l'infobulle.
 */
import { useAiSettings, useSetAutoAnalysis } from '../../api/ai';
import { InfoTip } from '../../design/components/InfoTip';
import { Switch } from '../../design/components/Switch';
import { useToast } from '../../design/components/toastContext';
import { errorMessage } from '../../lib/errors';

export function AutoAnalysisSetting() {
  const { data: settings } = useAiSettings();
  const setAutomatic = useSetAutoAnalysis();
  const toast = useToast();
  if (!settings) return null;
  // L'interrupteur suit le geste ; en cas d'échec, il revient avec un message.
  const enabled = setAutomatic.isPending ? setAutomatic.variables : settings.auto_analysis;
  return (
    <Switch
      checked={enabled}
      disabled={setAutomatic.isPending}
      onChange={(next) =>
        setAutomatic.mutate(next, { onError: (error) => toast.error(errorMessage(error)) })
      }
      label="IA automatique"
      info={
        <InfoTip label="Ce qui part chez Google, et quand">
          Hublot AI envoie à Google chaque annonce ajoutée ou modifiée, avec votre profil et vos
          réalisations, sous votre clé. Il prépare de même vos comparaisons, vos certifications
          conseillées et vos plans. Une note privée ne part jamais.
        </InfoTip>
      }
      description={
        enabled
          ? 'Hublot AI lit vos annonces et prépare ses conseils tout seul.'
          : 'Rien ne part chez Google sans votre clic.'
      }
    />
  );
}
