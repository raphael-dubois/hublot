/**
 * Section « Orbe » du Studio : une grande orbe pilotée par des commandes
 * (état, variante, fond, taille, niveau, voix simulée, parcours automatique),
 * puis chaque variante dans chaque état, les humeurs de l'orbe repliée et les
 * petites tailles.
 */
import { useId, useState } from 'react';
import { useSearchParams } from 'react-router';
import { Orb } from '../../../components/Orb';
import { Button } from '../../../design/components/Button';
import { Segmented } from '../../../design/components/Segmented';
import { Switch } from '../../../design/components/Switch';
import { orbStateLabels } from '../../../lib/labels';
import { ORB_MOODS, ORB_STATES, type OrbMood, type OrbState } from '../../../motion/orb/types';
import { ORB_VARIANTS } from '../../../motion/orb/variants';
import { OrbStage } from '../OrbStage';
import styles from '../Studio.module.css';
import { STUDIO_SIZE, readStudioParams, type StudioTone } from '../studioParams';
import { useOrbTour } from '../useOrbTour';
import { useStudioLevel } from '../useStudioLevel';

const SMALL_SIZES = [24, 32, 48, 96] as const;

const TONE_OPTIONS = [
  { value: 'night', label: 'Nuit' },
  { value: 'day', label: 'Jour' },
] as const;

const STATE_OPTIONS = ORB_STATES.map((value) => ({ value, label: orbStateLabels[value] }));
const MOOD_LABELS: Record<OrbMood, string> = {
  folded: 'Repliée',
  awake: 'Survol et focus',
  ready: 'Réponse prête',
};
const VARIANT_OPTIONS = ORB_VARIANTS.map((variant) => ({
  value: variant.id,
  label: variant.label,
}));

interface RangeProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  display: string;
  disabled?: boolean;
  onChange: (value: number) => void;
}

function Range({ label, value, min, max, step, display, disabled, onChange }: RangeProps) {
  const id = useId();
  return (
    <div className={styles.range}>
      <label htmlFor={id}>
        {label} <span className="tabular">{display}</span>
      </label>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(Number(event.target.value))}
      />
    </div>
  );
}

export function OrbSection() {
  const [searchParams] = useSearchParams();
  const [initial] = useState(() => readStudioParams(searchParams));
  const [state, setState] = useState<OrbState>(initial.state);
  const [variant, setVariant] = useState(initial.variant);
  const [tone, setTone] = useState<StudioTone>(initial.tone);
  const [size, setSize] = useState(initial.size);
  const [level, setLevel] = useState(initial.level);
  const [voice, setVoice] = useState(initial.voice);
  const [tour, setTour] = useState(initial.tour);
  const shownState = useOrbTour(tour, state);
  const getLevel = useStudioLevel(voice || tour, level);

  return (
    <>
      <p className={styles.lead}>
        L'Aube : un cadre fin posé sur l'eau, un soleil à l'horizon, son reflet, et une lumière qui
        court le long du cadre. D'un état à l'autre, le ciel change d'abord, puis l'eau, ligne après
        ligne. Le niveau sonore pilote la parole et l'écoute.
      </p>

      <div className={styles.workbench}>
        <form
          className={styles.controls}
          aria-label="Réglages de l'orbe"
          onSubmit={(event) => event.preventDefault()}
        >
          <fieldset className={styles.control} disabled={tour}>
            <legend>État</legend>
            <Segmented
              label="État"
              name="orb-state"
              value={state}
              options={STATE_OPTIONS}
              onChange={setState}
            />
          </fieldset>
          <fieldset className={styles.control}>
            <legend>Variante</legend>
            <Segmented
              label="Variante"
              name="orb-variant"
              value={variant}
              options={VARIANT_OPTIONS}
              onChange={setVariant}
            />
          </fieldset>
          <fieldset className={styles.control}>
            <legend>Fond</legend>
            <Segmented
              label="Fond"
              name="orb-tone"
              value={tone}
              options={TONE_OPTIONS}
              onChange={setTone}
            />
          </fieldset>
          <Range
            label="Taille"
            value={size}
            min={STUDIO_SIZE.min}
            max={STUDIO_SIZE.max}
            step={4}
            display={`${size} px`}
            onChange={setSize}
          />
          <Range
            label="Niveau sonore"
            value={level}
            min={0}
            max={1}
            step={0.01}
            display={voice || tour ? 'voix simulée' : `${Math.round(level * 100)} %`}
            disabled={voice || tour}
            onChange={setLevel}
          />
          <Switch
            checked={voice}
            onChange={setVoice}
            label="Voix simulée"
            description="Une enveloppe de parole réaliste remplace le curseur."
          />
          <div>
            <Button variant="secondary" size="sm" onClick={() => setTour((current) => !current)}>
              {tour ? 'Arrêter le parcours' : 'Lancer le parcours'}
            </Button>
          </div>
        </form>

        <OrbStage
          state={shownState}
          variant={variant}
          tone={tone}
          size={size}
          getLevel={getLevel}
        />
      </div>

      <h3 className={styles.subheading}>Chaque variante, chaque état</h3>
      <div className={styles.variants}>
        {ORB_VARIANTS.map((definition) => (
          <div key={definition.id} className={styles.variantRow}>
            <div className={styles.variantText}>
              <h4>{definition.label}</h4>
              <p>{definition.description}</p>
            </div>
            <ul
              className={styles.stateGrid}
              data-surface={tone}
              aria-label={`Variante ${definition.label}`}
            >
              {ORB_STATES.map((orbState) => (
                <li key={orbState}>
                  <Orb
                    state={orbState}
                    variant={definition.id}
                    tone={tone}
                    size={112}
                    getLevel={getLevel}
                  />
                  <span>{orbStateLabels[orbState]}</span>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>

      <h3 className={styles.subheading}>Humeurs de l'orbe repliée</h3>
      <ul className={styles.sizes} data-surface={tone} aria-label="Humeurs de l'orbe repliée">
        {ORB_MOODS.map((mood) => (
          <li key={mood}>
            <Orb state={mood} tone={tone} size={112} />
            <span>{MOOD_LABELS[mood]}</span>
          </li>
        ))}
      </ul>

      <h3 className={styles.subheading}>Petites tailles</h3>
      <ul className={styles.sizes} data-surface={tone} aria-label="Petites tailles">
        {SMALL_SIZES.map((small) => (
          <li key={small}>
            <Orb
              state={shownState}
              variant={variant}
              tone={tone}
              size={small}
              getLevel={getLevel}
            />
            <span className="tabular">{small} px</span>
          </li>
        ))}
      </ul>
    </>
  );
}
