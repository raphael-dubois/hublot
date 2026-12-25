/**
 * Section « Micro-interactions » du Studio : les petites réponses de
 * l'interface, chacune en plusieurs variantes. L'application n'en emploie
 * qu'une par usage, marquée « application » (DESIGN.md, section 7).
 */
import { useEffect, useState } from 'react';
import { DrawnCheck } from '../../../components/DrawnCheck';
import { LogoMark } from '../../../components/Logo';
import { LogoLoader } from '../../../components/LogoLoader';
import { Orb } from '../../../components/Orb';
import {
  CHECK_VARIANTS,
  LOGO_LOADER_VARIANTS,
  SCORE_CELEBRATION,
  SCORE_REVEALS,
} from '../../../components/motionVariants';
import { ScoreRing } from '../../../components/ScoreRing';
import { StrokeGlyph } from '../../../components/StrokeGlyph';
import { Button } from '../../../design/components/Button';
import { Spinner } from '../../../design/components/Spinner';
import { useToast } from '../../../design/components/toastContext';
import { ERROR_GLYPHS } from '../../../motion/glyphs';
import studio from '../Studio.module.css';
import styles from './MicroSection.module.css';

/** Le choix de l'application pour chaque usage. */
const APP = { loader: 'rise', check: 'sparks', error: 'orb', score: 'count-sparks' };

function Caption({ label, chosen }: { label: string; chosen: boolean }) {
  return (
    <span className={styles.caption}>
      {label}
      {chosen ? ' (application)' : ''}
    </span>
  );
}

/** L'orbe au repos, puis l'erreur : c'est le passage qui se regarde. */
function ErrorOrb() {
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setFailed(true), 400);
    return () => window.clearTimeout(timer);
  }, []);
  return <Orb state={failed ? 'error' : 'idle'} tone="day" size={64} fit="tight" />;
}

function Replay({ onClick, children = 'Rejouer' }: { onClick: () => void; children?: string }) {
  return (
    <div>
      <Button variant="secondary" size="sm" onClick={onClick}>
        {children}
      </Button>
    </div>
  );
}

export function MicroSection() {
  const toast = useToast();
  const [round, setRound] = useState(0);
  const [score, setScore] = useState(82);
  const replay = () => setRound((value) => value + 1);

  return (
    <>
      <p className={studio.lead}>
        Chaque animation répond à une action ou attend avec la personne ; aucune ne dure plus d'une
        seconde et demie, et rien ne bouge quand le mouvement est réduit.
      </p>

      <h3 className={studio.subheading}>Chargement : le soleil se lève dans la bulle</h3>
      <ul className={styles.row} aria-label="Chargement">
        {LOGO_LOADER_VARIANTS.map(({ id, label }) => (
          <li key={id}>
            <LogoLoader variant={id} size={72} />
            <Caption label={label} chosen={id === APP.loader} />
          </li>
        ))}
        <li>
          <span className={styles.sizes}>
            <LogoLoader size={24} />
            <LogoLoader size={40} />
          </span>
          <Caption label="Lever, en petit" chosen={false} />
        </li>
        <li>
          <span className={styles.spinner}>
            <Spinner />
          </span>
          <Caption label="Anneau des boutons (inchangé)" chosen={false} />
        </li>
      </ul>

      <h3 className={studio.subheading}>Écran de démarrage</h3>
      <p className={styles.note}>
        Au premier chargement seulement, si le code met plus de 200 ms à arriver : le logo apparaît
        et le soleil se lève une fois, à la place exacte du chargement qui suit.
      </p>
      <Replay onClick={replay} />
      <div className={styles.splash} key={`splash-${round}`}>
        <LogoMark size={72} />
      </div>

      <h3 className={studio.subheading}>Confirmation : une coche tracée, des étincelles Ciré</h3>
      <div className={styles.actions}>
        <Button variant="secondary" size="sm" onClick={replay}>
          Rejouer
        </Button>
        <Button variant="secondary" size="sm" onClick={() => toast.success('Note enregistrée.')}>
          Afficher une confirmation
        </Button>
        <Button
          variant="secondary"
          size="sm"
          onClick={() => toast.error("Impossible d'enregistrer la note. Réessayez.")}
        >
          Afficher une erreur
        </Button>
      </div>
      <ul className={styles.row} data-surface="ink" aria-label="Confirmation">
        {CHECK_VARIANTS.map(({ id, label }) => (
          <li key={`${id}-${round}`}>
            <span className={styles.toastLike}>
              <DrawnCheck variant={id} size={28} />
              Enregistré.
            </span>
            <Caption label={label} chosen={id === APP.check} />
          </li>
        ))}
      </ul>

      <h3 className={studio.subheading}>Erreur sans brutalité</h3>
      <Replay onClick={replay} />
      <ul className={styles.row} aria-label="Erreur">
        <li key={`orb-${round}`}>
          <span className={styles.errorGlyph}>
            <ErrorOrb />
          </span>
          <Caption label="Le soleil s'enfonce" chosen={APP.error === 'orb'} />
        </li>
        {ERROR_GLYPHS.map((glyph) => (
          <li key={`${glyph.id}-${round}`}>
            <span className={styles.errorGlyph}>
              <StrokeGlyph glyph={glyph} height={40} minStrokePx={3} />
            </span>
            <Caption label={glyph.label} chosen={glyph.id === APP.error} />
          </li>
        ))}
      </ul>

      <h3 className={studio.subheading}>Révélation du score</h3>
      <div className={styles.actions}>
        <Button variant="secondary" size="sm" onClick={replay}>
          Rejouer
        </Button>
        {[82, 54].map((value) => (
          <Button
            key={value}
            variant={score === value ? 'primary' : 'ghost'}
            size="sm"
            aria-pressed={score === value}
            onClick={() => {
              setScore(value);
              replay();
            }}
          >
            {`Score de ${value}`}
          </Button>
        ))}
      </div>
      <p className={styles.note}>
        L'éclat Ciré ne vient qu'à partir de {SCORE_CELEBRATION} : c'est une réussite. Tout tient
        dans la seule séquence orchestrée de l'écran des résultats.
      </p>
      <ul className={styles.row} aria-label="Révélation du score">
        {SCORE_REVEALS.map(({ id, label }) => (
          <li key={`${id}-${round}`}>
            <ScoreRing score={score} size={168} animate reveal={id} />
            <Caption label={label} chosen={id === APP.score} />
          </li>
        ))}
      </ul>
    </>
  );
}
