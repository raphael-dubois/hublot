/**
 * Préparation d'une simulation (avant `POST /api/mock-interviews`) : type,
 * compétences à travailler, difficulté, nombre de questions (bornes de
 * `config.interview`), candidature liée, langue, puis test du micro avec
 * vumètre. Micro refusé ou absent : l'entretien se fera par écrit.
 */
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { useApplicationOptions } from '../../api/applications';
import { useRealInterviews, useStartMockInterview } from '../../api/interviews';
import { useProfile } from '../../api/profile';
import { useConfig } from '../../api/system';
import type { Language, MockDifficulty, MockKind } from '../../api/types';
import { AiErrorNotice } from '../../components/AiErrorNotice';
import { AiKeyStatus } from '../../components/AiKeyStatus';
import { Button } from '../../design/components/Button';
import { ChoiceCards } from '../../design/components/Choices';
import { Drawer } from '../../design/components/Drawer';
import { Field, Select, TextInput } from '../../design/components/Field';
import { MicIcon } from '../../design/components/icons';
import { formatDate, todayValue } from '../../lib/dates';
import { MOCK_DIFFICULTIES, MOCK_KINDS } from '../../lib/enums';
import {
  languageLabels,
  mockDifficultyDescriptions,
  mockDifficultyLabels,
  mockKindDescriptions,
  mockKindLabels,
  realInterviewKindInSentence,
  realInterviewOutcomeLabels,
} from '../../lib/labels';
import { roundToPrepare } from '../../lib/rounds';
import { platform } from '../../platform';
import { useMicrophoneTest } from './audio/useMicrophoneTest';
import { FocusSkills } from './FocusSkills';
import styles from './Interviews.module.css';
import { LevelMeter } from './LevelMeter';
import type { AnswerMode } from './room/roomMachine';

export interface PrepDefaults {
  kind?: MockKind;
  applicationId?: string;
  difficulty?: MockDifficulty;
  questionCount?: number;
  /** Nom de la compétence à travailler, déjà choisie. */
  skill?: string;
}

interface PrepDrawerProps {
  open: boolean;
  onClose: () => void;
  defaults: PrepDefaults;
}

export function PrepDrawer({ open, onClose, defaults }: PrepDrawerProps) {
  return (
    <Drawer
      open={open}
      onClose={onClose}
      size="lg"
      title="Préparer une simulation"
      description="Quelques réglages, un test du micro, et vous entrez dans la salle."
    >
      {open && <PrepForm defaults={defaults} />}
    </Drawer>
  );
}

const PERSONAL: MockKind[] = ['annual_review', 'salary_negotiation'];

function ordinal(round: number): string {
  return round === 1 ? '1er' : `${round}ᵉ`;
}

function PrepForm({ defaults }: { defaults: PrepDefaults }) {
  const navigate = useNavigate();
  const { data: config } = useConfig();
  const { data: profile } = useProfile();
  const applications = useApplicationOptions(defaults.applicationId);
  const start = useStartMockInterview();
  const mic = useMicrophoneTest();

  const employed = profile?.situation === 'employed';
  const [focusSkills, setFocusSkills] = useState(defaults.skill ? [defaults.skill] : []);
  // L'accueil, puis au moins une question par compétence à travailler.
  const min = Math.max(config?.interview.min_questions ?? 3, focusSkills.length + 1);
  const max = config?.interview.max_questions ?? 12;

  const [kind, setKind] = useState<MockKind>(defaults.kind ?? (employed ? 'annual_review' : 'hr'));
  const [difficulty, setDifficulty] = useState<MockDifficulty>(defaults.difficulty ?? 'standard');
  const [count, setCount] = useState(defaults.questionCount ?? 6);
  const [applicationId, setApplicationId] = useState(defaults.applicationId ?? '');
  const [language, setLanguage] = useState<Language>(profile?.interview_language ?? 'fr');
  const [mode, setMode] = useState<AnswerMode>(platform.supportsVoiceCapture ? 'voice' : 'text');
  const [countError, setCountError] = useState<string | undefined>(undefined);
  const realInterviews = useRealInterviews(applicationId || null, { forApplication: true });

  const micBlocked = mic.status === 'denied' || mic.status === 'unavailable';
  const effectiveMode: AnswerMode = micBlocked ? 'text' : mode;
  const declared = applicationId ? (realInterviews.data?.items ?? []) : [];
  const nextRound = roundToPrepare(declared, todayValue());

  const kinds = employed
    ? [...PERSONAL, ...MOCK_KINDS.filter((k) => !PERSONAL.includes(k))]
    : [...MOCK_KINDS];

  // En tête pour qui vient d'une compétence ; sinon, après le type d'entretien.
  const focus = (
    <FocusSkills chosen={focusSkills} onChange={setFocusSkills} from={defaults.skill} />
  );

  const submit = () => {
    if (!Number.isInteger(count) || count < min || count > max) {
      setCountError(`Choisissez entre ${min} et ${max} questions.`);
      return;
    }
    setCountError(undefined);
    start.mutate(
      {
        kind,
        difficulty,
        question_count: count,
        application_id: applicationId || null,
        language,
        focus_skills: focusSkills,
      },
      {
        onSuccess: ({ interview, turn }) => {
          mic.stop();
          void navigate(`/app/interviews/${interview.id}`, {
            state: { firstTurn: turn, mode: effectiveMode },
          });
        },
      },
    );
  };

  return (
    <form
      className={styles.form}
      noValidate
      aria-label="Préparation de la simulation"
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      {defaults.skill && focus}

      <ChoiceCards<MockKind>
        legend="Type d'entretien"
        name="mock-kind"
        value={kind}
        onChange={setKind}
        options={kinds.map((k) => ({
          value: k,
          label: mockKindLabels[k],
          description: mockKindDescriptions[k],
          badge: employed && PERSONAL.includes(k) ? 'Pour vous' : undefined,
        }))}
      />

      {!defaults.skill && focus}

      <ChoiceCards<MockDifficulty>
        legend="Difficulté"
        name="mock-difficulty"
        value={difficulty}
        onChange={setDifficulty}
        columns={3}
        options={MOCK_DIFFICULTIES.map((d) => ({
          value: d,
          label: mockDifficultyLabels[d],
          description: mockDifficultyDescriptions[d],
        }))}
      />

      <div className={styles.formGrid}>
        <Field label="Nombre de questions" hint={`Entre ${min} et ${max}.`} error={countError}>
          {(c) => (
            <TextInput
              {...c}
              type="number"
              min={min}
              max={max}
              value={Number.isNaN(count) ? '' : count}
              onChange={(event) => setCount(event.target.valueAsNumber)}
            />
          )}
        </Field>
        <Field label="Langue">
          {(c) => (
            <Select
              {...c}
              value={language}
              onChange={(event) => setLanguage(event.target.value as Language)}
            >
              {(['fr', 'en'] as const).map((l) => (
                <option key={l} value={l}>
                  {languageLabels[l]}
                </option>
              ))}
            </Select>
          )}
        </Field>
      </div>

      <Field
        label="Candidature liée"
        hint="Le recruteur s'appuiera sur l'offre et sur vos entretiens déjà passés."
      >
        {(c) => (
          <Select
            {...c}
            value={applicationId}
            onChange={(event) => setApplicationId(event.target.value)}
          >
            <option value="">Aucune</option>
            {applications.map((a) => (
              <option key={a.id} value={a.id}>
                {a.company}, {a.job_title}
              </option>
            ))}
          </Select>
        )}
      </Field>

      {declared.length > 0 && (
        <div className={styles.round}>
          <p className={styles.roundTitle}>Vous préparez le {ordinal(nextRound)} tour.</p>
          <ul>
            {declared.map((r) => (
              <li key={r.id}>
                {ordinal(r.round_number)} tour {realInterviewKindInSentence[r.kind]} le{' '}
                {formatDate(r.date)} : {realInterviewOutcomeLabels[r.outcome].toLowerCase()}
              </li>
            ))}
          </ul>
        </div>
      )}

      <section className={styles.micTest} aria-labelledby="mic-test-title">
        <h3 id="mic-test-title" className={styles.micTitle}>
          <MicIcon /> Test du micro
        </h3>
        {mic.status === 'idle' && (
          <>
            <p>
              Vérifiez que Hublot vous entend avant d'entrer dans la salle. Un casque évite que la
              voix du recruteur soit captée.
            </p>
            <Button variant="secondary" size="sm" onClick={() => void mic.start()}>
              Tester mon micro
            </Button>
          </>
        )}
        {mic.status === 'requesting' && (
          <p role="status">Autorisez l'accès au micro dans la fenêtre du navigateur…</p>
        )}
        {mic.status === 'ready' && (
          <>
            <LevelMeter getLevel={mic.getLevel} active tone="light" />
            <p role="status">Parlez : les barres doivent bouger avec votre voix.</p>
            <Button variant="ghost" size="sm" onClick={mic.stop}>
              Arrêter le test
            </Button>
          </>
        )}
        {mic.status === 'denied' && (
          <p role="alert">
            L'accès au micro a été refusé : vous répondrez par écrit. Vous pouvez l'autoriser dans
            les réglages du navigateur, puis relancer le test.
          </p>
        )}
        {mic.status === 'unavailable' && (
          <p role="status">Aucun micro utilisable : vous répondrez par écrit.</p>
        )}
      </section>

      <ChoiceCards<AnswerMode>
        legend="Vos réponses"
        name="answer-mode"
        value={effectiveMode}
        onChange={setMode}
        columns={2}
        options={[
          {
            value: 'voice',
            label: 'À voix haute',
            description: 'Comme un vrai entretien.',
            disabled: micBlocked,
          },
          { value: 'text', label: 'Par écrit', description: 'Quand parler n’est pas possible.' },
        ]}
      />

      {start.isError && <AiErrorNotice error={start.error} onRetry={submit} />}

      <div className={styles.formActions}>
        <Button type="submit" size="lg" loading={start.isPending}>
          Entrer dans la salle
        </Button>
        <AiKeyStatus />
      </div>
    </form>
  );
}
