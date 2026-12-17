/**
 * Section « Logo » du Studio : « La bulle » à 16, 32 et 128 px, sur fond
 * clair, sur fond Nuit et en une couleur, puis avec son nom.
 */
import { Logo, LogoMark, type LogoTone } from '../../../components/Logo';
import styles from '../Studio.module.css';

const SIZES = [16, 32, 128] as const;

const SWATCHES: readonly { tone: LogoTone; label: string; surface: 'light' | 'night' }[] = [
  { tone: 'ink', label: 'Fond clair', surface: 'light' },
  { tone: 'paper', label: 'Fond Nuit', surface: 'night' },
  { tone: 'mono', label: 'Une couleur', surface: 'light' },
];

export function LogoSection() {
  return (
    <>
      <p className={styles.lead}>
        Cinq pièces de la palette sous un cadre dessiné en dernier : ciel, soleil, mer en deux tons,
        reflet. Sur fond sombre, seul le cadre change.
      </p>
      <div className={styles.swatches}>
        {SWATCHES.map((swatch) => (
          <figure key={swatch.tone} className={styles.swatch} data-surface={swatch.surface}>
            <div className={styles.logoSizes}>
              {SIZES.map((size) => (
                <LogoMark key={size} size={size} tone={swatch.tone} />
              ))}
            </div>
            <figcaption>{swatch.label}</figcaption>
          </figure>
        ))}
      </div>
      <div className={styles.swatches}>
        <div className={styles.swatch} data-surface="light">
          <Logo />
        </div>
        <div className={styles.swatch} data-surface="night">
          <Logo tone="paper" />
        </div>
      </div>
    </>
  );
}
