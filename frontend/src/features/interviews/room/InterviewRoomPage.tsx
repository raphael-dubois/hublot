/**
 * Salle d'entretien (`/app/interviews/:id`) : la pièce maîtresse.
 *
 * Plein écran, mode nuit, une question à la fois. Le recruteur parle (audio
 * du backend ou synthèse vocale), puis la personne répond au micro (WAV mono
 * 16 kHz) ou par écrit. Les appels réseau partent des gestes de la personne,
 * jamais d'un effet : un double rendu en mode strict ne peut pas envoyer deux
 * fois la même réponse.
 */
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { Link, Navigate, useLocation, useNavigate, useParams } from 'react-router';
import { ApiError, isApiError } from '../../../api/client';
import {
  type AnswerPayload,
  sendAnswer,
  useFinishMockInterview,
  useMockInterview,
} from '../../../api/interviews';
import { useConfig } from '../../../api/system';
import type { MockInterviewDetail, Turn } from '../../../api/types';
import { Button } from '../../../design/components/Button';
import { ConfirmDialog } from '../../../design/components/ConfirmDialog';
import { Spinner } from '../../../design/components/Spinner';
import { useToast } from '../../../design/components/toastContext';
import { errorMessage } from '../../../lib/errors';
import { mockKindLabels } from '../../../lib/labels';
import { canSpeak } from '../../../lib/speech';
import { listFr, quoteFr } from '../../../lib/typography';
import { useDocumentTitle } from '../../../lib/useDocumentTitle';
import { usePrefersReducedMotion } from '../../../motion/usePrefersReducedMotion';
import { platform } from '../../../platform';
import { type PlaybackHandle, playQuestion } from '../audio/playback';
import { AnswerRecorder, MicrophoneError } from '../audio/recorder';
import { DEFAULT_MAX_AUDIO_BYTES, oversizedAnswerError } from '../audio/sizeLimit';
import { LevelMeter } from '../LevelMeter';
import styles from './InterviewRoom.module.css';
import { RecruiterOrb } from './RecruiterOrb';
import { recruiterOrbFor } from './recruiterOrb';
import { type AnswerMode, initialRoomState, roomReducer } from './roomMachine';
import { roomOrbView } from './roomOrb';
import { useRecruiterLevel } from './useRecruiterLevel';

/** Temps laissé à la coche « Bilan prêt » avant d'ouvrir les résultats (ms). */
const DONE_HOLD_MS = 1300;
const DONE_HOLD_REDUCED_MS = 500;

interface RoomLocationState {
  /** Première question renvoyée par `POST /api/mock-interviews`, avec son audio. */
  firstTurn?: Turn;
  mode?: AnswerMode;
}

export function InterviewRoomPage() {
  const { id } = useParams();
  const location = useLocation();
  const detail = useMockInterview(id);
  const { data: config } = useConfig();
  useDocumentTitle("Salle d'entretien");

  if (detail.isPending) {
    return (
      <div className={styles.room}>
        <div className={styles.center} role="status">
          <Spinner />
          <p>Préparation de la salle…</p>
        </div>
      </div>
    );
  }
  if (detail.isError) {
    return (
      <div className={styles.room}>
        <div className={styles.center}>
          <p className={styles.bigLine}>
            {isApiError(detail.error, 'NOT_FOUND')
              ? 'Cet entretien est introuvable.'
              : errorMessage(detail.error)}
          </p>
          <Link to="/app/interviews" className={styles.lightLink}>
            Revenir aux entretiens
          </Link>
        </div>
      </div>
    );
  }

  const interview = detail.data;
  if (interview.status === 'completed')
    return <Navigate to={`/app/interviews/${interview.id}/results`} replace />;
  if (interview.status === 'abandoned') return <Navigate to="/app/interviews" replace />;

  const state = (location.state ?? {}) as RoomLocationState;
  const fromServer = interview.turns.find((t) => t.index === interview.current_index);
  const turn =
    state.firstTurn && state.firstTurn.index === interview.current_index
      ? state.firstTurn
      : (fromServer ?? null);
  if (!turn) return <Navigate to="/app/interviews" replace />;

  const mode: AnswerMode = state.mode ?? (platform.supportsVoiceCapture ? 'voice' : 'text');
  return (
    <Room
      key={interview.id}
      interview={interview}
      initialTurn={turn}
      initialMode={mode}
      maxAnswerSeconds={config?.interview.max_answer_seconds ?? 180}
      maxAudioBytes={config?.interview.max_audio_bytes ?? DEFAULT_MAX_AUDIO_BYTES}
    />
  );
}

interface RoomProps {
  interview: MockInterviewDetail;
  initialTurn: Turn;
  initialMode: AnswerMode;
  maxAnswerSeconds: number;
  /** `config.interview.max_audio_bytes` : au-delà, la réponse n'est pas envoyée. */
  maxAudioBytes: number;
}

function Room({ interview, initialTurn, initialMode, maxAnswerSeconds, maxAudioBytes }: RoomProps) {
  const navigate = useNavigate();
  const toast = useToast();
  const finishMutation = useFinishMockInterview();
  const [state, dispatch] = useReducer(
    roomReducer,
    initialRoomState(
      initialTurn,
      initialMode,
      interview.turns.filter((t) => t.answer_transcript !== null).length,
    ),
  );
  const [subtitles, setSubtitles] = useState(true);
  const [text, setText] = useState('');
  const [remaining, setRemaining] = useState(maxAnswerSeconds);
  const [notice, setNotice] = useState<string | null>(null);
  const [confirmStop, setConfirmStop] = useState(false);
  const [finishError, setFinishError] = useState<unknown>(null);
  const [finished, setFinished] = useState(false);
  const reducedMotion = usePrefersReducedMotion();
  const playbackRef = useRef<PlaybackHandle | null>(null);
  const recorderRef = useRef<AnswerRecorder | null>(null);
  const primaryRef = useRef<HTMLButtonElement | null>(null);

  const { name, role } = interview.interviewer;
  const recruiterOrb = useMemo(() => recruiterOrbFor(interview.kind), [interview.kind]);
  const results = `/app/interviews/${interview.id}/results`;
  const voiceAvailable = platform.supportsVoiceCapture;

  // --- Lecture de la question (synchronisée avec la phase) ------------------
  useEffect(() => {
    if (state.phase !== 'speaking') return undefined;
    const handle = playQuestion(state.turn, interview.language);
    playbackRef.current = handle;
    let active = true;
    void handle.done.then(() => {
      if (active) dispatch({ type: 'questionEnded' });
    });
    return () => {
      active = false;
      handle.stop();
      playbackRef.current = null;
    };
  }, [state.phase, state.turn, interview.language]);

  // Le focus suit l'action principale pour la navigation au clavier.
  useEffect(() => {
    if (state.phase === 'ready' || state.phase === 'recording' || state.phase === 'review')
      primaryRef.current?.focus();
  }, [state.phase]);

  // Libère le micro et coupe la voix en quittant la salle.
  useEffect(
    () => () => {
      void recorderRef.current?.dispose();
      playbackRef.current?.stop();
    },
    [],
  );

  // --- Fin de l'entretien ----------------------------------------------------
  const finish = useCallback(async () => {
    setConfirmStop(false);
    setFinishError(null);
    dispatch({ type: 'finish' });
    playbackRef.current?.stop();
    await recorderRef.current?.dispose();
    recorderRef.current = null;
    try {
      const result = await finishMutation.mutateAsync(interview.id);
      if (!result.evaluation) {
        toast.info("Entretien arrêté avant la première réponse : il n'est pas noté.");
        await navigate('/app/interviews', { replace: true });
      } else {
        // L'orbe pose sa coche « Bilan prêt » un instant, puis les résultats s'ouvrent.
        setFinished(true);
        await new Promise((resolve) =>
          window.setTimeout(resolve, reducedMotion ? DONE_HOLD_REDUCED_MS : DONE_HOLD_MS),
        );
        await navigate(results, { replace: true });
      }
    } catch (error) {
      setFinishError(error);
    }
  }, [finishMutation, interview.id, navigate, reducedMotion, results, toast]);

  // --- Envoi d'une réponse ---------------------------------------------------
  const send = useCallback(
    async (answer: AnswerPayload | null, index: number) => {
      if (!answer) return;
      // Un fichier trop lourd n'est pas envoyé : même erreur que le `413` du serveur.
      const tooLarge = oversizedAnswerError(answer, maxAudioBytes);
      if (tooLarge) {
        dispatch({ type: 'failed', error: tooLarge });
        return;
      }
      try {
        const result = await sendAnswer(interview.id, index, answer);
        dispatch({ type: 'answered', result });
        setText('');
        if (!result.next_turn) void finish();
      } catch (error) {
        if (isApiError(error, 'INTERVIEW_FINISHED')) {
          await navigate(results, { replace: true });
          return;
        }
        dispatch({
          type: 'failed',
          error: isApiError(error) ? error : new ApiError(0, 'NETWORK_ERROR', errorMessage(error)),
        });
      }
    },
    [finish, interview.id, maxAudioBytes, navigate, results],
  );

  const submit = (answer: AnswerPayload) => {
    dispatch({ type: 'submit', answer });
    void send(answer, state.turn.index);
  };

  // --- Micro -----------------------------------------------------------------
  const startRecording = async () => {
    setNotice(null);
    const recorder = new AnswerRecorder();
    recorderRef.current = recorder;
    try {
      await recorder.start();
      setRemaining(maxAnswerSeconds);
      dispatch({ type: 'recordingStarted' });
    } catch (error) {
      await recorder.dispose();
      recorderRef.current = null;
      setNotice(
        error instanceof MicrophoneError && error.reason === 'denied'
          ? "L'accès au micro a été refusé : répondez par écrit, ou autorisez le micro dans votre navigateur."
          : "Le micro n'est pas disponible : répondez par écrit.",
      );
      dispatch({ type: 'setMode', mode: 'text' });
    }
  };

  const stopRecording = useCallback(async () => {
    const recorder = recorderRef.current;
    if (!recorder) return;
    recorderRef.current = null;
    const recorded = await recorder.stop();
    const answer: AnswerPayload = {
      kind: 'voice',
      blob: recorded.blob,
      durationMs: recorded.durationMs,
    };
    if (interview.difficulty === 'easy') {
      dispatch({ type: 'recordingStopped', answer, reviewable: true });
    } else {
      dispatch({ type: 'recordingStopped', answer, reviewable: false });
      void send(answer, state.turn.index);
    }
  }, [interview.difficulty, send, state.turn.index]);

  // Minuteur : arrêt automatique à `max_answer_seconds`.
  useEffect(() => {
    if (state.phase !== 'recording') return undefined;
    const timer = window.setInterval(() => {
      const elapsed = recorderRef.current?.elapsedMs() ?? 0;
      const left = Math.max(0, maxAnswerSeconds - Math.floor(elapsed / 1000));
      setRemaining(left);
      if (left === 0) void stopRecording();
    }, 250);
    return () => window.clearInterval(timer);
  }, [state.phase, maxAnswerSeconds, stopRecording]);

  // Barre d'espace : commencer ou terminer la réponse orale.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.code !== 'Space' && event.key !== ' ') return;
      const target = event.target as HTMLElement | null;
      if (target?.closest('input, textarea, select, button, a, [contenteditable="true"], dialog'))
        return;
      if (state.mode !== 'voice') return;
      if (state.phase === 'ready') {
        event.preventDefault();
        void startRecording();
      } else if (state.phase === 'recording') {
        event.preventDefault();
        void stopRecording();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  // --- Affichage -------------------------------------------------------------
  const orbView = roomOrbView({
    phase: state.phase,
    finished,
    finishFailed: finishError !== null,
  });
  const getLevel = useRecruiterLevel(state.phase, recruiterOrb.voiceSeed, playbackRef, recorderRef);
  const getMicLevel = useCallback(() => recorderRef.current?.getLevel() ?? 0, []);

  const statusText: Record<typeof state.phase, string> = {
    intro: '',
    speaking: `${name} parle`,
    ready:
      state.mode === 'voice'
        ? 'À vous : appuyez sur « Répondre » ou sur la barre d’espace.'
        : 'À vous : écrivez votre réponse.',
    recording: `${name} vous écoute`,
    review: 'Réécoutez votre réponse, puis envoyez-la ou recommencez.',
    sending: `${name} réfléchit…`,
    failed: "La réponse n'a pas pu être envoyée.",
    deliberating: `${name} délibère…`,
  };

  const progress = `${Math.min(state.answered + 1, interview.question_count)} sur ${interview.question_count}`;
  const minutes = Math.floor(remaining / 60);
  const seconds = String(remaining % 60).padStart(2, '0');

  if (state.phase === 'deliberating') {
    return (
      <div className={styles.room}>
        <div className={styles.center}>
          <RecruiterOrb
            className={styles.orbSmall}
            orb={recruiterOrb}
            state={orbView.state}
            caption={orbView.caption}
            size={176}
          />
          <p className={styles.bigLine} role="status" aria-live="polite">
            {finished ? 'Votre bilan est prêt.' : `${name} délibère…`}
          </p>
          <p className={styles.muted}>
            {finished
              ? 'Ouverture de vos résultats…'
              : 'Votre bilan arrive dans quelques secondes.'}
          </p>
          {finishError !== null && (
            <div className={styles.errorBox} role="alert">
              <p>{errorMessage(finishError)}</p>
              <Button className={styles.primary} onClick={() => void finish()}>
                Réessayer
              </Button>
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className={styles.room}>
      <header className={styles.top}>
        <Button
          variant="ghost"
          size="sm"
          className={styles.ghost}
          onClick={() => setConfirmStop(true)}
        >
          <BarLabel full="Arrêter l'entretien" short="Arrêter" />
        </Button>
        <p className={`${styles.progress} tabular`}>
          <BarLabel full={`Question ${progress}`} short={progress} />
        </p>
        <Button
          variant="ghost"
          size="sm"
          className={styles.ghost}
          aria-pressed={subtitles}
          onClick={() => setSubtitles((v) => !v)}
        >
          <BarLabel
            full={subtitles ? 'Masquer les sous-titres' : 'Afficher les sous-titres'}
            short="Sous-titres"
          />
        </Button>
      </header>

      <main className={styles.stage}>
        <RecruiterOrb
          className={styles.orb}
          orb={recruiterOrb}
          state={orbView.state}
          caption={orbView.caption}
          getLevel={getLevel}
        />
        <p className={styles.interviewer}>
          {name}, {role.charAt(0).toLowerCase() + role.slice(1)}
        </p>
        <p className={styles.status} role="status" aria-live="polite">
          {statusText[state.phase]}
        </p>

        {state.phase === 'intro' ? (
          <div className={styles.intro}>
            <h1 className={styles.introTitle}>
              {mockKindLabels[interview.kind]} avec {name}
            </h1>
            <p className={styles.muted}>
              {interview.question_count} questions, une à la fois.{' '}
              {state.mode === 'voice'
                ? 'Répondez à voix haute ; un casque évite que la voix du recruteur soit captée par le micro.'
                : 'Vous répondrez par écrit.'}
              {interview.target_round > 1 && ` Vous préparez le ${interview.target_round}ᵉ tour.`}
              {interview.focus_skills.length > 0 &&
                ` Au programme : ${listFr(interview.focus_skills)}.`}
            </p>
            {!canSpeak() && !initialTurn.question_audio && (
              <p className={styles.muted}>
                Ce navigateur ne lit pas les questions à voix haute : lisez les sous-titres.
              </p>
            )}
            <Button
              size="lg"
              className={styles.primary}
              onClick={() => dispatch({ type: 'start' })}
            >
              Commencer l'entretien
            </Button>
          </div>
        ) : (
          <>
            {(subtitles || !canSpeak()) && (
              <p className={styles.subtitle} lang={interview.language}>
                {interview.language === 'fr'
                  ? quoteFr(state.turn.question_text)
                  : `“${state.turn.question_text}”`}
              </p>
            )}

            <div className={styles.controls}>
              {state.phase === 'speaking' && (
                <Button
                  variant="secondary"
                  className={styles.secondary}
                  onClick={() => playbackRef.current?.stop()}
                >
                  Passer
                </Button>
              )}

              {state.phase === 'ready' && state.mode === 'voice' && (
                <>
                  <Button
                    ref={primaryRef}
                    size="lg"
                    className={styles.primary}
                    onClick={() => void startRecording()}
                  >
                    Répondre
                  </Button>
                  <p className={styles.hint}>ou barre d'espace</p>
                  <div className={styles.secondaryRow}>
                    <button
                      type="button"
                      className={styles.lightLink}
                      onClick={() => dispatch({ type: 'replay' })}
                    >
                      Réécouter la question
                    </button>
                  </div>
                </>
              )}

              {state.phase === 'recording' && (
                <>
                  <LevelMeter getLevel={getMicLevel} active />
                  <Button
                    ref={primaryRef}
                    size="lg"
                    className={styles.primary}
                    onClick={() => void stopRecording()}
                  >
                    J'ai terminé
                  </Button>
                  <p className={`${styles.hint} tabular`} aria-live="off">
                    {minutes} min {seconds} restantes
                  </p>
                </>
              )}

              {state.phase === 'review' && state.pending?.kind === 'voice' && (
                <>
                  <AnswerPreview blob={state.pending.blob} />
                  <div className={styles.secondaryRow}>
                    <Button
                      ref={primaryRef}
                      className={styles.primary}
                      onClick={() => {
                        dispatch({ type: 'submit' });
                        void send(state.pending, state.turn.index);
                      }}
                    >
                      Envoyer ma réponse
                    </Button>
                    <Button
                      variant="secondary"
                      className={styles.secondary}
                      onClick={() => dispatch({ type: 'retry' })}
                    >
                      Recommencer ma réponse
                    </Button>
                  </div>
                </>
              )}

              {state.phase === 'ready' && state.mode === 'text' && (
                <form
                  className={styles.textForm}
                  onSubmit={(event) => {
                    event.preventDefault();
                    if (text.trim()) submit({ kind: 'text', text: text.trim() });
                  }}
                >
                  <label htmlFor="written-answer" className={styles.textLabel}>
                    Votre réponse écrite
                  </label>
                  <textarea
                    id="written-answer"
                    className={styles.textarea}
                    rows={6}
                    value={text}
                    onChange={(event) => setText(event.target.value)}
                    placeholder="Situation, ce que vous avez fait, le résultat…"
                  />
                  <Button type="submit" className={styles.primary} disabled={!text.trim()}>
                    Envoyer ma réponse
                  </Button>
                </form>
              )}

              {state.phase === 'sending' && (
                <p className={styles.hint}>
                  <Spinner size="sm" /> Envoi de votre réponse…
                </p>
              )}

              {state.phase === 'failed' && (
                <div className={styles.errorBox} role="alert">
                  <p>{state.error?.message ?? "La réponse n'a pas pu être envoyée."}</p>
                  {state.error &&
                  (isApiError(state.error, 'PAYLOAD_TOO_LARGE') ||
                    isApiError(state.error, 'UNSUPPORTED_MEDIA')) ? (
                    <Button
                      className={styles.primary}
                      onClick={() => dispatch({ type: 'setMode', mode: 'text' })}
                    >
                      Répondre par écrit
                    </Button>
                  ) : (
                    <Button
                      className={styles.primary}
                      onClick={() => {
                        dispatch({ type: 'resend' });
                        void send(state.pending, state.turn.index);
                      }}
                    >
                      Renvoyer ma réponse
                    </Button>
                  )}
                </div>
              )}

              {notice && <p className={styles.notice}>{notice}</p>}

              {(state.phase === 'ready' ||
                state.phase === 'failed' ||
                state.phase === 'review') && (
                <div className={styles.secondaryRow}>
                  {state.mode === 'voice' ? (
                    <button
                      type="button"
                      className={styles.lightLink}
                      onClick={() => dispatch({ type: 'setMode', mode: 'text' })}
                    >
                      Répondre par écrit
                    </button>
                  ) : (
                    voiceAvailable && (
                      <button
                        type="button"
                        className={styles.lightLink}
                        onClick={() => dispatch({ type: 'setMode', mode: 'voice' })}
                      >
                        Répondre à voix haute
                      </button>
                    )
                  )}
                </div>
              )}
            </div>
          </>
        )}
      </main>

      <ConfirmDialog
        open={confirmStop}
        title="Arrêter l'entretien ?"
        confirmLabel="Arrêter et voir le bilan"
        tone="primary"
        onCancel={() => setConfirmStop(false)}
        onConfirm={() => void finish()}
      >
        {state.answered > 0
          ? `Vos ${state.answered} réponse${state.answered > 1 ? 's' : ''} seront évaluées.`
          : "Sans aucune réponse, l'entretien ne sera pas noté."}
      </ConfirmDialog>
    </div>
  );
}

/** Libellé de la barre du haut : sur un téléphone, on voit le court, et le complet reste lu. */
function BarLabel({ full, short }: { full: string; short: string }) {
  return (
    <>
      <span className={styles.full}>{full}</span>
      <span className={styles.short} aria-hidden="true">
        {short}
      </span>
    </>
  );
}

/** Lecteur de la réponse enregistrée (difficulté « easy », avant l'envoi). */
function AnswerPreview({ blob }: { blob: Blob }) {
  const url = useMemo(() => URL.createObjectURL(blob), [blob]);
  useEffect(() => () => URL.revokeObjectURL(url), [url]);
  return (
    <audio className={styles.preview} controls src={url} aria-label="Votre réponse enregistrée" />
  );
}
