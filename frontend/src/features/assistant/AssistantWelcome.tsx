/**
 * L'accueil de Hublot, avant le premier message. Une fois par ouverture
 * (`animate`), c'est la seule séquence orchestrée du panneau (DESIGN.md,
 * section 7) : la lumière dessine le cadre, le soleil sort de l'eau, puis la
 * salutation apparaît, puis les questions pour commencer, une à une.
 * Sinon (colonne déjà ouverte au chargement, mouvement réduit), tout est là.
 *
 * Variantes (Studio) : `orb` (salut de l'orbe, celle de l'application),
 * `bubble` (le soleil se lève dans le logo), `still` (fixe).
 */
import { LogoMark } from '../../components/Logo';
import { Orb } from '../../components/Orb';
import { frenchSpacing } from '../../lib/typography';
import styles from './Assistant.module.css';
import type { WelcomeStyle } from './motionOptions';

interface AssistantWelcomeProps {
  firstName: string;
  suggestions: readonly string[];
  onPick: (text: string) => void;
  animate: boolean;
  style?: WelcomeStyle;
}

export function AssistantWelcome({
  firstName,
  suggestions,
  onPick,
  animate,
  style = 'orb',
}: AssistantWelcomeProps) {
  const moving = animate && style !== 'still';
  return (
    <div className={styles.welcome} data-welcome={style} data-animate={moving || undefined}>
      {style === 'bubble' ? (
        <span className={styles.welcomeLogo} data-panel-orb="">
          <LogoMark size={56} />
        </span>
      ) : (
        <span className={styles.welcomeOrb} data-panel-orb="">
          <Orb
            state="idle"
            variant={moving ? 'hello' : 'hublot'}
            tone="day"
            size={72}
            fit="tight"
          />
        </span>
      )}
      <p className={styles.greeting}>{firstName ? `Bonjour ${firstName}.` : 'Bonjour.'}</p>
      <p className={styles.voice}>
        {frenchSpacing(
          'Je lis la page ouverte et vos données dans Hublot pour vous aider à avancer : une relance, une candidature, un entretien à préparer.',
        )}
      </p>
      {suggestions.length > 0 && (
        <ul className={styles.suggestions} aria-label="Questions pour commencer">
          {suggestions.map((text) => (
            <li key={text}>
              <button type="button" className={styles.suggestion} onClick={() => onPick(text)}>
                {frenchSpacing(text)}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
