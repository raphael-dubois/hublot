/**
 * Apparence : thème clair, sombre ou réglé sur l'appareil. Le choix s'applique
 * tout de suite et reste sur ce navigateur (il ne suit pas le compte).
 */
import { Segmented } from '../../design/components/Segmented';
import { type ThemePreference, useThemePreference } from '../../design/theme';
import styles from './Settings.module.css';

const OPTIONS = [
  { value: 'auto', label: 'Automatique' },
  { value: 'light', label: 'Clair' },
  { value: 'dark', label: 'Sombre' },
] as const satisfies readonly { value: ThemePreference; label: string }[];

export function AppearanceSection() {
  const [preference, setPreference] = useThemePreference();

  return (
    <div className={styles.appearance}>
      <Segmented<ThemePreference>
        label="Thème"
        name="theme"
        value={preference}
        options={OPTIONS}
        onChange={setPreference}
      />
      <p className={styles.hint}>
        Automatique suit le réglage clair ou sombre de votre appareil. Le choix est retenu sur ce
        navigateur.
      </p>
    </div>
  );
}
