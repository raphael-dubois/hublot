/**
 * La démonstration du Studio : le vrai Hublot (`AssistantView`) dans une
 * fausse application, dans chacune de ses trois dispositions, branché sur un
 * faux échange local. Chaque animation se règle à côté ; les réglages par
 * défaut sont ceux de l'application (`APP_MOTION`).
 */
import { type CSSProperties, useId, useState } from 'react';
import { Button } from '../../../../design/components/Button';
import { Segmented } from '../../../../design/components/Segmented';
import { Switch } from '../../../../design/components/Switch';
import { AssistantView } from '../../../assistant/AssistantView';
import {
  ANSWER_STREAMS,
  APP_MOTION,
  type AssistantMotion,
  LAUNCHER_HOVERS,
  PANEL_TRANSITIONS,
  READY_SIGNALS,
  THINKING_LABELS,
  WELCOMES,
} from '../../../assistant/motionOptions';
import type { AssistantMode } from '../../../assistant/useAssistantDock';
import studio from '../../Studio.module.css';
import styles from './Chatbot.module.css';
import { DISPOSITIONS, type Disposition, FRAME_SIZE, STUDIO_PAGE } from './demoData';
import { useFakeChat } from './useFakeChat';

/** Le faux historique (le vrai lit l'API). */
export function StudioHistory() {
  return (
    <div className={styles.history}>
      <p>Vos conversations avec Hublot AI apparaîtront ici.</p>
    </div>
  );
}

/** Une fausse page : quelques lignes muettes. */
export function PageSketch() {
  return (
    <div className={styles.pageSketch} aria-hidden="true">
      <span />
      <span />
      <span />
      <span />
      <span />
    </div>
  );
}

interface ControlProps<K extends keyof AssistantMotion | 'disposition'> {
  legend: string;
  name: K;
  value: string;
  list: readonly { id: string; label: string }[];
  onChange: (value: string) => void;
}

function Control<K extends keyof AssistantMotion | 'disposition'>({
  legend,
  name,
  value,
  list,
  onChange,
}: ControlProps<K>) {
  return (
    <fieldset className={studio.control}>
      <legend>{legend}</legend>
      <Segmented
        label={legend}
        name={`assistant-${name}`}
        value={value}
        options={list.map(({ id, label }) => ({ value: id, label }))}
        onChange={onChange}
      />
    </fieldset>
  );
}

const startMode = (disposition: Disposition): AssistantMode =>
  disposition === 'column' ? 'docked' : 'launcher';

export function ChatbotDemo() {
  const titleId = useId();
  const { chat, failNext, setFailNext } = useFakeChat();
  const [disposition, setDisposition] = useState<Disposition>('window');
  const [mode, setMode] = useState<AssistantMode>('launcher');
  const [needsKey, setNeedsKey] = useState(false);
  const [motion, setMotion] = useState<AssistantMotion>(APP_MOTION);
  const set = (key: keyof AssistantMotion) => (value: string) =>
    setMotion((current) => ({ ...current, [key]: value }));

  const frame = FRAME_SIZE[disposition];
  const style = {
    width: frame.width,
    height: frame.height,
    '--assistant-height': frame.height,
    '--assistant-width': disposition === 'phone' ? frame.width : '60rem',
  } as CSSProperties;

  return (
    <div className={styles.demo}>
      <form
        className={styles.controls}
        aria-label="Réglages de Hublot AI"
        onSubmit={(event) => event.preventDefault()}
      >
        <Control
          legend="Disposition"
          name="disposition"
          value={disposition}
          list={DISPOSITIONS}
          onChange={(value) => {
            const next = value as Disposition;
            setDisposition(next);
            setMode(startMode(next));
          }}
        />
        <Control
          legend="Ouverture et fermeture"
          name="transition"
          value={motion.transition}
          list={PANEL_TRANSITIONS}
          onChange={set('transition')}
        />
        <Control
          legend="Jusqu'au premier mot"
          name="thinking"
          value={motion.thinking}
          list={THINKING_LABELS}
          onChange={set('thinking')}
        />
        <Control
          legend="Texte de la réponse"
          name="stream"
          value={motion.stream}
          list={ANSWER_STREAMS}
          onChange={set('stream')}
        />
        <Control
          legend="Accueil"
          name="welcome"
          value={motion.welcome}
          list={WELCOMES}
          onChange={set('welcome')}
        />
        <Control
          legend="Bulle repliée, au survol"
          name="hover"
          value={motion.hover}
          list={LAUNCHER_HOVERS}
          onChange={set('hover')}
        />
        <Control
          legend="Réponse prête, fenêtre fermée"
          name="ready"
          value={motion.ready}
          list={READY_SIGNALS}
          onChange={set('ready')}
        />
        <Switch
          checked={needsKey}
          onChange={setNeedsKey}
          label="Sans clé Gemini"
          description="La zone d'écriture laisse place à « Ajouter ma clé Gemini »."
        />
        <div className={styles.actions}>
          <Button
            variant="secondary"
            size="sm"
            aria-pressed={failNext}
            onClick={() => setFailNext(!failNext)}
          >
            Faire échouer la prochaine réponse
          </Button>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              void chat.send('Quelles relances faire cette semaine ?');
              setMode('launcher');
            }}
          >
            Répondre fenêtre fermée
          </Button>
          <Button variant="ghost" size="sm" onClick={() => chat.open(null)}>
            Recommencer la conversation
          </Button>
        </div>
      </form>

      <div className={styles.frame} style={style} data-disposition={disposition} data-mode={mode}>
        <PageSketch />
        <AssistantView
          key={disposition}
          mode={mode}
          compact={disposition === 'phone'}
          chat={chat}
          page={STUDIO_PAGE}
          needsKey={needsKey}
          firstName="Alex"
          renderHistory={() => <StudioHistory />}
          onOpen={() => setMode(disposition === 'column' ? 'docked' : 'floating')}
          onClose={() => setMode('launcher')}
          motion={motion}
          titleId={titleId}
        />
      </div>
    </div>
  );
}
