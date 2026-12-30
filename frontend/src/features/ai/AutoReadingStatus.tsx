/**
 * « Que fait Hublot en ce moment ? » : une ligne dans la coque, seulement quand
 * il lit une annonce ou qu'il a dû s'arrêter. `compact` (barre du téléphone) ne
 * garde que le trait qui s'écrit ; le détail est dans l'infobulle.
 *
 * L'annonce aux lecteurs d'écran est faite une seule fois, par le fournisseur.
 */
import { Link } from 'react-router';
import { isApiError } from '../../api/client';
import { SETTINGS_AI } from '../../components/AiKeyStatus';
import { StrokeGlyph } from '../../components/StrokeGlyph';
import { Button, ButtonLink } from '../../design/components/Button';
import { InfoTip } from '../../design/components/InfoTip';
import { getTypingGlyph } from '../../motion/glyphs';
import styles from './AutoReadingStatus.module.css';
import { useAutoReading } from './autoReadingContext';

const WRITING_GLYPH = getTypingGlyph('writing');

/** « Océane Logistique, puis 2 autres ». */
function queueText(company: string, total: number): string {
  if (total <= 1) return company;
  return `${company}, puis ${total - 1} autre${total > 2 ? 's' : ''}`;
}

export function AutoReadingStatus({ compact = false }: { compact?: boolean }) {
  const { current, waiting, error, start } = useAutoReading();
  if (error) {
    const refusedKey = isApiError(error, 'AI_KEY_INVALID');
    return (
      <div className={styles.status} data-compact={compact || undefined} data-stopped>
        {!compact && (
          <p className={styles.text}>
            {refusedKey ? 'Google refuse votre clé Gemini.' : 'Hublot AI ne répond pas.'}
          </p>
        )}
        {refusedKey ? (
          <ButtonLink to={SETTINGS_AI} variant="secondary" size="sm">
            Vérifier ma clé
          </ButtonLink>
        ) : (
          <Button variant="secondary" size="sm" onClick={start}>
            Reprendre la lecture
          </Button>
        )}
      </div>
    );
  }
  if (!current) return null;
  const queue = queueText(current.company, waiting.length);
  const glyph = <StrokeGlyph glyph={WRITING_GLYPH} height={11} className={styles.glyph} />;
  const help = (
    <InfoTip label="Ce que Hublot AI fait en ce moment">
      {compact && <>Hublot AI lit une annonce : {queue}. </>}
      Chaque annonce ajoutée ou modifiée est comparée à votre profil, avec votre clé Gemini.{' '}
      <Link to={SETTINGS_AI}>Régler l'IA automatique</Link>
    </InfoTip>
  );
  if (compact)
    return (
      <div className={styles.status} data-compact>
        {glyph}
        {help}
      </div>
    );
  return (
    <div className={styles.status}>
      <p className={styles.text}>Hublot AI lit une annonce</p>
      {help}
      <p className={styles.queue}>
        {glyph}
        <span>{queue}</span>
      </p>
    </div>
  );
}
