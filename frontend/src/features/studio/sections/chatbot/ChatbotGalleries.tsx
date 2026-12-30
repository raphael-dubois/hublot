/**
 * Les vrais composants de Hublot, côte à côte : l'orbe repliée dans chacun de
 * ses états, les quatre ouvertures, le panneau dans chaque phase de
 * l'échange, et les variantes de chaque animation. Aucun appel réseau.
 */
import { type CSSProperties, useId, useRef, useState } from 'react';
import { Button } from '../../../../design/components/Button';
import { AnswerText } from '../../../assistant/AnswerText';
import { AssistantLauncher } from '../../../assistant/AssistantLauncher';
import { AssistantPanel } from '../../../assistant/AssistantPanel';
import { AssistantView } from '../../../assistant/AssistantView';
import { AssistantWelcome } from '../../../assistant/AssistantWelcome';
import { LiveMark } from '../../../assistant/LiveMark';
import {
  ANSWER_STREAMS,
  APP_MOTION,
  type AnswerStream,
  type AssistantMotion,
  PANEL_TRANSITIONS,
  READY_SIGNALS,
  THINKING_LABELS,
  WELCOMES,
} from '../../../assistant/motionOptions';
import type { AssistantChat } from '../../../assistant/useAssistantChat';
import type { AssistantMode } from '../../../assistant/useAssistantDock';
import type { OrbState } from '../../../../motion/orb/types';
import assistant from '../../../assistant/Assistant.module.css';
import { PageSketch, StudioHistory } from './ChatbotDemo';
import styles from './Chatbot.module.css';
import { STUDIO_PAGE } from './demoData';
import { SAMPLE_ANSWER, SAMPLE_QUESTION } from './fakeAssistant';
import { fakeMessage, stillChat } from './useFakeChat';
import { useLoopingStream } from './useLoopingStream';

const noop = () => undefined;
const speakingLevel = () => 0.5 + 0.3 * Math.sin(performance.now() / 110);
const HISTORY = [fakeMessage('user', SAMPLE_QUESTION), fakeMessage('assistant', SAMPLE_ANSWER)];

/* ------------------------------------------------------------------ */

const LAUNCHER_CASES: readonly {
  label: string;
  state?: OrbState;
  busy?: boolean;
  ready?: boolean;
  preview?: 'hover' | 'focus';
  hover?: AssistantMotion['hover'];
  readySignal?: AssistantMotion['ready'];
}[] = [
  { label: 'Repos : trois lignes' },
  { label: 'Survol : les lignes s’allongent (application)', preview: 'hover', hover: 'wake' },
  { label: 'Survol : écoute', preview: 'hover', hover: 'listen' },
  { label: 'Survol : envol', preview: 'hover', hover: 'lift' },
  { label: 'Focus clavier', preview: 'focus' },
  { label: 'Hublot AI répond, fenêtre fermée', state: 'speaking', busy: true },
  ...READY_SIGNALS.filter(({ id }) => id !== 'none').map(({ id, label }) => ({
    label: `Réponse prête : ${label.toLowerCase()}${id === APP_MOTION.ready ? ' (application)' : ''}`,
    ready: true,
    readySignal: id,
  })),
];

export function LauncherGallery() {
  return (
    <ul className={styles.row} aria-label="Bulle repliée">
      {LAUNCHER_CASES.map(({ label, state = 'idle', busy = false, ready = false, ...rest }) => (
        <li key={label}>
          <span className={styles.launcherCell}>
            <AssistantLauncher
              state={state}
              getLevel={state === 'speaking' ? speakingLevel : undefined}
              busy={busy}
              ready={ready}
              onClick={noop}
              {...rest}
            />
          </span>
          <span className={styles.caption}>{label}</span>
        </li>
      ))}
    </ul>
  );
}

/* ------------------------------------------------------------------ */

const IDLE_CHAT = stillChat('idle', { messages: HISTORY });

function TransitionFrame({
  transition,
  label,
}: {
  transition: AssistantMotion['transition'];
  label: string;
}) {
  const titleId = useId();
  const [mode, setMode] = useState<AssistantMode>('launcher');
  const style = {
    '--assistant-height': '26rem',
    '--assistant-width': '20rem',
  } as CSSProperties;
  return (
    <figure className={styles.transition}>
      <div className={styles.smallFrame} style={style} data-mode={mode}>
        <PageSketch />
        <AssistantView
          mode={mode}
          compact={false}
          chat={IDLE_CHAT}
          page={STUDIO_PAGE}
          needsKey={false}
          firstName="Alex"
          renderHistory={() => <StudioHistory />}
          onOpen={() => setMode('floating')}
          onClose={() => setMode('launcher')}
          motion={{ ...APP_MOTION, transition }}
          titleId={titleId}
        />
      </div>
      <figcaption className={styles.caption}>
        {label}
        {transition === APP_MOTION.transition ? ' (application)' : ''}
      </figcaption>
    </figure>
  );
}

export function TransitionGallery() {
  return (
    <>
      <p className={styles.note}>
        Cliquez sur la bulle de chaque scène pour ouvrir la fenêtre, puis sur « Fermer Hublot AI »
        (ou Échap) pour la refermer.
      </p>
      <div className={styles.row}>
        {PANEL_TRANSITIONS.map(({ id, label }) => (
          <TransitionFrame key={id} transition={id} label={label} />
        ))}
      </div>
    </>
  );
}

/* ------------------------------------------------------------------ */

function PanelBox({
  chat,
  caption,
  needsKey = false,
  greet = false,
}: {
  chat: AssistantChat;
  caption: string;
  needsKey?: boolean;
  greet?: boolean;
}) {
  const titleId = useId();
  const composerRef = useRef<HTMLTextAreaElement>(null);
  return (
    <li>
      <div className={styles.panelBox}>
        <AssistantPanel
          chat={chat}
          page={STUDIO_PAGE}
          variant="floating"
          titleId={titleId}
          closeLabel="Fermer Hublot AI"
          onClose={noop}
          composerRef={composerRef}
          needsKey={needsKey}
          firstName="Alex"
          renderHistory={() => <StudioHistory />}
          greet={greet}
        />
      </div>
      <span className={styles.caption}>{caption}</span>
    </li>
  );
}

function SpeakingBox() {
  const { text, streaming, getLevel } = useLoopingStream(SAMPLE_ANSWER);
  const chat = stillChat(
    streaming ? 'speaking' : 'done',
    streaming ? { pending: { question: SAMPLE_QUESTION, answer: text } } : { messages: HISTORY },
    getLevel,
  );
  return <PanelBox chat={chat} caption="Réponse en flux : mots en fondu, petite aube au bout" />;
}

export function PhaseGallery() {
  const [round, setRound] = useState(0);
  return (
    <>
      <div>
        <Button variant="secondary" size="sm" onClick={() => setRound((value) => value + 1)}>
          Rejouer l'accueil
        </Button>
      </div>
      <ul className={styles.row} aria-label="Phases de l'échange">
        <PanelBox
          key={`welcome-${round}`}
          chat={stillChat('idle', {})}
          caption="Accueil animé (une fois par ouverture)"
          greet
        />
        <PanelBox
          chat={stillChat('thinking', { pending: { question: SAMPLE_QUESTION, answer: '' } })}
          caption="Jusqu'au premier mot : la lumière fait le tour du cadre"
        />
        <SpeakingBox />
        <PanelBox
          chat={stillChat('done', { messages: HISTORY })}
          caption="Fin : la coche près du message"
        />
        <PanelBox
          chat={stillChat('error', {
            pending: { question: SAMPLE_QUESTION, answer: 'Un message court suffit :' },
            error: new Error('Gemini ne répond pas pour le moment.'),
          })}
          caption="Échec : le soleil rougit et s'enfonce"
        />
        <PanelBox chat={stillChat('idle', {})} caption="Sans clé Gemini" needsKey />
      </ul>
    </>
  );
}

/* ------------------------------------------------------------------ */

export function ThinkingGallery() {
  return (
    <ul className={styles.row} aria-label="Jusqu'au premier mot">
      {THINKING_LABELS.map(({ id, label }) => (
        <li key={id}>
          <span className={styles.liveCell}>
            <LiveMark state="thinking" label={id} />
          </span>
          <span className={styles.caption}>
            {label}
            {id === APP_MOTION.thinking ? ' (application)' : ''}
          </span>
        </li>
      ))}
    </ul>
  );
}

function StreamSample({ stream }: { stream: AnswerStream }) {
  const { text, streaming } = useLoopingStream(SAMPLE_ANSWER);
  return (
    <div className={`${assistant.answer} ${styles.streamCell}`}>
      <AnswerText text={text} streaming={streaming} stream={stream} />
    </div>
  );
}

export function StreamGallery() {
  return (
    <ul className={styles.row} aria-label="Texte de la réponse">
      {ANSWER_STREAMS.map(({ id, label }) => (
        <li key={id}>
          <StreamSample stream={id} />
          <span className={styles.caption}>
            {label}
            {id === APP_MOTION.stream ? ' (application)' : ''}
          </span>
        </li>
      ))}
    </ul>
  );
}

export function WelcomeGallery() {
  const [round, setRound] = useState(0);
  return (
    <>
      <div>
        <Button variant="secondary" size="sm" onClick={() => setRound((value) => value + 1)}>
          Rejouer les accueils
        </Button>
      </div>
      <ul className={styles.row} aria-label="Accueils">
        {WELCOMES.map(({ id, label }) => (
          <li key={`${id}-${round}`}>
            <div className={styles.welcomeCell}>
              <AssistantWelcome
                firstName="Alex"
                suggestions={[
                  "Par quoi commencer aujourd'hui ?",
                  'Quelles relances faire cette semaine ?',
                ]}
                onPick={noop}
                animate
                style={id}
              />
            </div>
            <span className={styles.caption}>
              {label}
              {id === APP_MOTION.welcome ? ' (application)' : ''}
            </span>
          </li>
        ))}
      </ul>
    </>
  );
}
