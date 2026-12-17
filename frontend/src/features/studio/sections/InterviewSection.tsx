/**
 * Section « Entretien » du Studio : l'orbe du recruteur dans la salle
 * d'entretien, sur fond Nuit.
 *
 * - Un entretien simulé, qui enchaîne les étapes de la vraie salle (le
 *   recruteur parle, à vous, il vous écoute, il réfléchit, question suivante,
 *   délibération, bilan prêt) avec la même correspondance étape → état que
 *   la salle (`roomOrbView`).
 * - Les cinq recruteurs (une heure du jour chacun), dans chaque état.
 * - Les variantes proposées pour chaque état important.
 *
 * `/studio?recruiter=noon#interview` choisit le recruteur de l'entretien simulé.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import { Orb } from '../../../components/Orb';
import type { PortholeHour } from '../../../components/portholeHours';
import { Button } from '../../../design/components/Button';
import { Segmented } from '../../../design/components/Segmented';
import { mockKindInSentence, mockKindLabels, orbStateLabels } from '../../../lib/labels';
import { quoteFr } from '../../../lib/typography';
import { ORB_STATES, type OrbState } from '../../../motion/orb/types';
import { getOrbVariant } from '../../../motion/orb/variants';
import { createSpeechEnvelope } from '../../../motion/voice';
import { RecruiterOrb } from '../../interviews/room/RecruiterOrb';
import { recruiterOrbForHour } from '../../interviews/room/recruiterOrb';
import type { RoomPhase } from '../../interviews/room/roomMachine';
import { roomOrbView } from '../../interviews/room/roomOrb';
import studio from '../Studio.module.css';
import { useStudioLevel } from '../useStudioLevel';
import styles from './InterviewSection.module.css';

interface Recruiter {
  hour: PortholeHour;
  kind: keyof typeof mockKindLabels;
  name: string;
  role: string;
  questions: readonly [string, string];
}

/** Les recruteurs fictifs du mode démo, avec deux questions chacun. */
const RECRUITERS: readonly Recruiter[] = [
  {
    hour: 'morning',
    kind: 'hr',
    name: 'Claire',
    role: 'chargée de recrutement',
    questions: [
      'Pouvez-vous vous présenter en quelques minutes ?',
      "Parlez-moi d'une situation où vous avez dû convaincre.",
    ],
  },
  {
    hour: 'noon',
    kind: 'technical',
    name: 'Thomas',
    role: 'lead développeur',
    questions: [
      'Comment concevriez-vous une API capable de tenir un pic de trafic ?',
      'Racontez-moi un bug difficile que vous avez résolu.',
    ],
  },
  {
    hour: 'afternoon',
    kind: 'mixed',
    name: 'Nadia',
    role: "responsable d'équipe",
    questions: [
      "Qu'attendez-vous de votre prochaine équipe ?",
      'Comment arbitrez-vous entre deux priorités qui se contredisent ?',
    ],
  },
  {
    hour: 'evening',
    kind: 'annual_review',
    name: 'Marc',
    role: 'manager',
    questions: [
      'Quelle réussite retenez-vous de cette année ?',
      "Sur quoi aimeriez-vous progresser l'an prochain ?",
    ],
  },
  {
    hour: 'dusk',
    kind: 'salary_negotiation',
    name: 'Isabelle',
    role: 'directrice des ressources humaines',
    questions: [
      'Quel salaire envisagez-vous pour ce poste ?',
      "Qu'est-ce qui justifie cette augmentation, selon vous ?",
    ],
  },
];

interface DemoStep {
  phase: RoomPhase;
  /** Durée de l'étape, en secondes. */
  seconds: number;
  question?: 0 | 1;
  /** Bilan prêt (`POST /finish` a répondu). */
  finished?: boolean;
}

/** Le déroulé de l'entretien simulé : deux questions, puis le bilan. */
const INTERVIEW_SCRIPT: readonly DemoStep[] = [
  { phase: 'intro', seconds: 1.6 },
  { phase: 'speaking', seconds: 4.4, question: 0 },
  { phase: 'ready', seconds: 1.8, question: 0 },
  { phase: 'recording', seconds: 4.6, question: 0 },
  { phase: 'sending', seconds: 2.8, question: 0 },
  { phase: 'speaking', seconds: 3.8, question: 1 },
  { phase: 'ready', seconds: 1.4, question: 1 },
  { phase: 'recording', seconds: 3.8, question: 1 },
  { phase: 'deliberating', seconds: 3.4 },
  { phase: 'deliberating', seconds: 2.8, finished: true },
];

/** La phrase annoncée par la salle à chaque étape (voir `InterviewRoomPage`). */
function statusFor(step: DemoStep, name: string): string {
  switch (step.phase) {
    case 'intro':
      return 'Avant de commencer';
    case 'speaking':
      return `${name} parle`;
    case 'ready':
      return "À vous : appuyez sur « Répondre » ou sur la barre d'espace.";
    case 'recording':
      return `${name} vous écoute`;
    case 'sending':
      return `${name} réfléchit…`;
    case 'deliberating':
      return step.finished ? 'Votre bilan est prêt.' : `${name} délibère…`;
    default:
      return '';
  }
}

/** Libellé court d'une étape, pour la frise. */
function stepLabel(step: DemoStep, name: string): string {
  switch (step.phase) {
    case 'intro':
      return 'Accueil';
    case 'speaking':
      return `${name} pose la question ${(step.question ?? 0) + 1}`;
    case 'ready':
      return 'À vous';
    case 'recording':
      return 'Vous répondez';
    case 'sending':
      return `${name} réfléchit`;
    case 'deliberating':
      return step.finished ? 'Bilan prêt' : `${name} délibère`;
    default:
      return step.phase;
  }
}

/** Étape courante du déroulé, qui avance toute seule tant que `playing`. */
function useScript(playing: boolean): [number, () => void] {
  const [step, setStep] = useState(0);
  useEffect(() => {
    if (!playing) return undefined;
    const seconds = INTERVIEW_SCRIPT[step]?.seconds ?? 2;
    const timer = window.setTimeout(
      () => setStep((current) => (current + 1) % INTERVIEW_SCRIPT.length),
      seconds * 1000,
    );
    return () => window.clearTimeout(timer);
  }, [playing, step]);
  return [step, () => setStep(0)];
}

/**
 * Niveau sonore de l'entretien simulé : la voix (simulée) du recruteur quand
 * il parle, celle de la personne quand elle répond, rien sinon.
 */
function useDemoLevel(phase: RoomPhase, step: number, voiceSeed: number): () => number {
  const [voices] = useState(() => ({
    candidate: createSpeechEnvelope(97),
    recruiters: new Map<number, (t: number) => number>(),
  }));
  const current = useRef({ phase, since: 0, voiceSeed });

  useEffect(() => {
    current.current = { phase, since: performance.now(), voiceSeed };
  }, [phase, step, voiceSeed]);

  return useCallback(() => {
    const { phase: shown, since, voiceSeed: seed } = current.current;
    const seconds = (performance.now() - since) / 1000;
    if (shown === 'recording') return voices.candidate(seconds + 3);
    if (shown !== 'speaking') return 0;
    let voice = voices.recruiters.get(seed);
    if (!voice) {
      voice = createSpeechEnvelope(seed);
      voices.recruiters.set(seed, voice);
    }
    return voice(seconds);
  }, [voices]);
}

function isHour(value: string | null): value is PortholeHour {
  return RECRUITERS.some((recruiter) => recruiter.hour === value);
}

const RECRUITER_OPTIONS = RECRUITERS.map((recruiter) => ({
  value: recruiter.hour,
  label: recruiter.name,
}));

function SimulatedInterview() {
  const [searchParams] = useSearchParams();
  const [hour, setHour] = useState<PortholeHour>(() => {
    const asked = searchParams.get('recruiter');
    return isHour(asked) ? asked : 'morning';
  });
  const [playing, setPlaying] = useState(true);
  const [stepIndex, restart] = useScript(playing);
  const recruiter = RECRUITERS.find((candidate) => candidate.hour === hour) ?? RECRUITERS[0];
  const orb = recruiterOrbForHour(hour);
  const step = INTERVIEW_SCRIPT[stepIndex] ?? INTERVIEW_SCRIPT[0];
  const getLevel = useDemoLevel(step?.phase ?? 'intro', stepIndex, orb.voiceSeed);
  if (!recruiter || !step) return null;

  const view = roomOrbView({ phase: step.phase, finished: step.finished });
  const question = step.question === undefined ? null : recruiter.questions[step.question];
  const progress =
    step.phase === 'deliberating'
      ? 'Entretien terminé'
      : step.phase === 'intro'
        ? `${mockKindLabels[recruiter.kind]} avec ${recruiter.name}`
        : `Question ${(step.question ?? 0) + 1} sur 2`;

  return (
    <div className={styles.demo}>
      <div className={styles.demoBar}>
        <Segmented
          label="Recruteur de l'entretien simulé"
          name="interview-recruiter"
          value={hour}
          options={RECRUITER_OPTIONS}
          onChange={(value) => {
            setHour(value);
            restart();
          }}
        />
        <div className={styles.demoButtons}>
          <Button variant="secondary" size="sm" onClick={() => setPlaying((value) => !value)}>
            {playing ? 'Mettre en pause' : 'Reprendre'}
          </Button>
          <Button variant="secondary" size="sm" onClick={restart}>
            Recommencer
          </Button>
        </div>
      </div>

      <div className={styles.demoRoom} id="interview-demo" data-phase={step.phase}>
        <p className={`${styles.demoProgress} tabular`}>{progress}</p>
        <RecruiterOrb
          className={styles.demoOrb}
          orb={orb}
          state={view.state}
          caption={view.caption}
          getLevel={getLevel}
          size={240}
        />
        <p className={styles.demoName}>
          {recruiter.name}, {recruiter.role}
        </p>
        <p className={styles.demoStatus} aria-live="polite">
          {statusFor(step, recruiter.name)}
        </p>
        <p className={styles.demoSubtitle}>{question && quoteFr(question)}</p>
      </div>

      <ol className={styles.steps} aria-label="Déroulé de l'entretien simulé">
        {INTERVIEW_SCRIPT.map((scriptStep, index) => (
          <li
            key={index}
            aria-current={index === stepIndex ? 'step' : undefined}
            data-state={roomOrbView(scriptStep).state}
          >
            {stepLabel(scriptStep, recruiter.name)}
          </li>
        ))}
      </ol>
    </div>
  );
}

/** Pour chaque état important, les variantes qui peuvent le jouer. */
const ALTERNATIVES: readonly (readonly [OrbState, readonly string[]])[] = [
  ['speaking', ['wave', 'cord', 'helix', 'horizon']],
  ['listening', ['wave', 'echo', 'point', 'loops', 'horizon']],
  ['thinking', ['wave', 'loops', 'orbit', 'comet', 'balance', 'helix']],
  ['done', ['wave', 'echo', 'loops', 'horizon']],
  ['idle', ['wave', 'helix', 'cord']],
];

export function InterviewSection() {
  const getLevel = useStudioLevel(true, 0.5);

  return (
    <>
      <p className={studio.lead}>
        Dans la salle d'entretien, l'orbe incarne le recruteur, sur fond Nuit. Toutes les orbes
        restent du même bleu, le Large ; chaque recruteur garde son heure du jour par son
        tempérament (sa façon de parler, d'écouter et de réfléchir, et son tempo), le rythme de sa
        voix simulée et des étincelles de la couleur de son soleil. Une étiquette en pastille résume
        l'étape sous l'orbe ; la phrase complète est annoncée aux lecteurs d'écran.
      </p>

      <h3 className={studio.subheading}>Entretien simulé</h3>
      <SimulatedInterview />

      <h3 className={studio.subheading}>Les recruteurs, état par état</h3>
      <div className={studio.variants}>
        {RECRUITERS.map((recruiter) => {
          const orb = recruiterOrbForHour(recruiter.hour);
          const variant = getOrbVariant(orb.variant);
          return (
            <div key={recruiter.hour} className={studio.variantRow}>
              <div className={studio.variantText}>
                <h4>
                  {variant.label} : {recruiter.name}, {mockKindInSentence[recruiter.kind]}
                </h4>
                <p>{variant.description}</p>
              </div>
              <ul
                className={styles.grid}
                aria-label={`Orbe de ${recruiter.name}`}
                data-recruiter={recruiter.hour}
              >
                {ORB_STATES.map((state) => (
                  <li key={state}>
                    <RecruiterOrb
                      className={styles.cellOrb}
                      orb={orb}
                      state={state}
                      getLevel={getLevel}
                      size={112}
                    />
                    <span>{orbStateLabels[state]}</span>
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
      </div>

      <h3 className={studio.subheading}>Variantes par état</h3>
      <p className={studio.lead}>
        Chaque recruteur compose ces variantes. Elles sont montrées ici dans le bleu de base, avec
        une voix simulée.
      </p>
      <div className={studio.variants}>
        {ALTERNATIVES.map(([state, ids]) => (
          <div key={state} className={studio.variantRow}>
            <div className={studio.variantText}>
              <h4>{orbStateLabels[state]}</h4>
            </div>
            <ul className={styles.grid} aria-label={`Variantes : ${orbStateLabels[state]}`}>
              {ids.map((id) => (
                <li key={id}>
                  <Orb state={state} variant={id} tone="night" size={112} getLevel={getLevel} />
                  <span>{getOrbVariant(id).label}</span>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </>
  );
}
