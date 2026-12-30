/**
 * Annonces pas encore lues : ce que Hublot en fait, ou ce qui l'en empêche. Sans
 * elles, le suivi serait incomplet sans le dire.
 */
import { Link } from 'react-router';
import { AiErrorNotice } from '../../components/AiErrorNotice';
import { SETTINGS_AI } from '../../components/AiKeyStatus';
import { AtWork } from '../../components/AtWork';
import { Button } from '../../design/components/Button';
import { SparkIcon } from '../../design/components/icons';
import { useAutoReading } from '../ai/autoReadingContext';
import styles from './Skills.module.css';

interface ReadingNoticeProps {
  /** Annonces à lire d'après l'API : sans clé, c'est tout ce que l'on sait. */
  offersTodo: number;
  /** La page dit déjà que Hublot lit : ne pas le répéter. */
  quiet: boolean;
}

export function ReadingNotice({ offersTodo, quiet }: ReadingNoticeProps) {
  const { ready, available, automatic, current, waiting, unread, error, start } = useAutoReading();
  if (!ready) return null;
  if (!available) {
    if (offersTodo === 0) return null;
    return (
      <p className={styles.notice}>
        <SparkIcon size={16} />
        <span>
          {offersTodo > 1 ? `${offersTodo} annonces attendent` : 'Une annonce attend'} votre clé
          Gemini pour être {offersTodo > 1 ? 'lues' : 'lue'}.{' '}
          <Link to={SETTINGS_AI}>Ajouter ma clé Gemini</Link>
        </span>
      </p>
    );
  }
  if (current) {
    if (quiet) return null;
    return (
      <p className={styles.notice}>
        <AtWork>
          {waiting.length > 1
            ? `Hublot AI lit ${waiting.length} annonces. Ce classement va encore changer.`
            : 'Hublot AI lit une annonce. Ce classement va encore changer.'}
        </AtWork>
      </p>
    );
  }
  if (error) return <AiErrorNotice error={error} onRetry={start} />;
  if (unread.length === 0) return null;
  const count = unread.length > 1 ? `${unread.length} annonces` : 'une annonce';
  return (
    <div className={styles.notice}>
      <p>
        {automatic
          ? `Hublot AI n'a pas réussi à lire ${count}.`
          : `Il reste ${count} à lire pour compléter ce classement.`}
      </p>
      <Button variant="secondary" size="sm" icon={<SparkIcon />} onClick={start}>
        {automatic ? 'Réessayer' : 'Lire maintenant'}
      </Button>
    </div>
  );
}
