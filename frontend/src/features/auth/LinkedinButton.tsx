/**
 * « Continuer avec LinkedIn » : affiché seulement si `config.linkedin_enabled`.
 * C'est un lien plein écran vers le backend (navigation complète, pas de
 * fetch), qui redirige vers LinkedIn puis revient sur `/auth/linkedin/done`.
 */
import { linkedinStartUrl } from '../../api/auth';
import { useConfig } from '../../api/system';
import buttonStyles from '../../design/components/Button.module.css';
import styles from './authForm.module.css';

export function LinkedinButton() {
  const { data: config } = useConfig();
  if (!config?.linkedin_enabled) return null;
  return (
    <div className={styles.alternative}>
      <a
        className={`${buttonStyles.button} ${styles.submit}`}
        data-variant="secondary"
        data-size="lg"
        href={linkedinStartUrl('login')}
      >
        Continuer avec LinkedIn
      </a>
      <p className={styles.separator}>ou avec votre adresse e-mail</p>
    </div>
  );
}
