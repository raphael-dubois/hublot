/**
 * Import d'un CV en PDF : l'IA le lit, le formulaire du profil se complète et la
 * personne relit. Utilisé à l'inscription et dans les paramètres, toujours à
 * l'intérieur du formulaire du profil.
 *
 * Rien n'est enregistré ici. Quitter la page ou l'étape annule la lecture.
 */
import { useMutation } from '@tanstack/react-query';
import { type DragEvent, useEffect, useId, useRef, useState } from 'react';
import { useFormContext } from 'react-hook-form';
import { useAiSettings } from '../../api/ai';
import { queryKeys } from '../../api/keys';
import { importCv } from '../../api/profile';
import { AiErrorNotice } from '../../components/AiErrorNotice';
import { Button } from '../../design/components/Button';
import { InfoTip } from '../../design/components/InfoTip';
import styles from './CvImport.module.css';
import { describeAdditions, isEmptyDraft, mergeCv } from './cvMerge';
import type { OnboardingValues } from './schema';

/** Taille maximale d'un CV, la même que celle de l'API. */
const MAX_CV_BYTES = 5 * 1024 * 1024;

type Step = 'no_key' | 'idle' | 'reading' | 'done';

const MESSAGES: Record<Exclude<Step, 'done'>, string> = {
  no_key: 'Gemini pourra le lire dès que vous aurez ajouté votre clé.',
  idle: "Gemini le lit et complète votre profil\u00a0; vous relisez avant d'enregistrer.",
  reading: 'Lecture de votre CV… Comptez 5 à 30 secondes.',
};

const ACTIONS: Record<Step, string> = {
  no_key: 'Ajouter ma clé Gemini',
  idle: 'Choisir mon CV',
  reading: 'Annuler',
  done: 'Choisir un autre CV',
};

/**
 * Refuse un fichier que l'API refuserait, avant de l'envoyer. Comme elle, on
 * regarde son contenu : son nom ne prouve rien.
 */
async function checkFile(file: File): Promise<void> {
  // Un dossier déposé, ou un fichier supprimé entre-temps, ne se lit pas.
  const start = await file
    .slice(0, 1024)
    .text()
    .catch(() => '');
  if (!start.includes('%PDF-'))
    throw new Error("Ce fichier n'est pas un PDF. Exportez votre CV en PDF, puis réessayez.");
  if (file.size > MAX_CV_BYTES)
    throw new Error('Ce PDF dépasse 5 Mo. Exportez-le en qualité réduite, puis réessayez.');
}

interface CvImportProps {
  /** Mène à l'endroit où s'ajoute la clé Gemini. */
  onOpenKey: () => void;
}

export function CvImport({ onOpenKey }: CvImportProps) {
  const { getValues, reset } = useFormContext<OnboardingValues>();
  const { data: ai } = useAiSettings();
  const input = useRef<HTMLInputElement>(null);
  const request = useRef<AbortController | null>(null);
  const [dragging, setDragging] = useState(false);
  const titleId = useId();

  /** Lit le CV, complète le formulaire et renvoie ce qui a été ajouté. */
  const reading = useMutation({
    mutationKey: queryKeys.cvImport,
    mutationFn: async (file: File) => {
      const { signal } = (request.current = new AbortController());
      await checkFile(file);
      const draft = await importCv(file, signal);
      if (isEmptyDraft(draft))
        throw new Error('Ce PDF ne ressemble pas à un CV. Choisissez-en un autre.');
      const { values, added } = mergeCv(getValues(), draft);
      reset(values, { keepDefaultValues: true });
      return describeAdditions(added);
    },
  });
  useEffect(() => () => request.current?.abort(), []);

  const needsKey = ai !== undefined && !ai.has_own_key && !ai.mock_mode;
  let step: Step = 'idle';
  if (needsKey) step = 'no_key';
  else if (reading.isPending) step = 'reading';
  else if (reading.isSuccess) step = 'done';
  const accepts = step === 'idle' || step === 'done';

  const read = (file: File | undefined) => {
    if (file && accepts) reading.mutate(file);
  };
  const act = () => {
    if (step === 'no_key') onOpenKey();
    else if (step === 'reading') {
      request.current?.abort();
      reading.reset();
    } else input.current?.click();
  };

  // Lâché à côté de la zone, le PDF s'ouvrirait à la place de Hublot.
  useEffect(() => {
    const ignore = (event: globalThis.DragEvent) => {
      if (event.defaultPrevented || !event.dataTransfer?.types.includes('Files')) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = 'none';
    };
    window.addEventListener('dragover', ignore);
    window.addEventListener('drop', ignore);
    return () => {
      window.removeEventListener('dragover', ignore);
      window.removeEventListener('drop', ignore);
    };
  }, []);

  return (
    <section
      className={styles.panel}
      aria-labelledby={titleId}
      data-dragging={dragging || undefined}
      onDragOver={(event: DragEvent) => {
        if (!accepts || !event.dataTransfer.types.includes('Files')) return;
        event.preventDefault();
        setDragging(true);
      }}
      onDragLeave={(event: DragEvent) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false);
      }}
      onDrop={(event: DragEvent) => {
        if (!dragging) return;
        event.preventDefault();
        setDragging(false);
        read(event.dataTransfer.files[0]);
      }}
    >
      <CvSheet step={step} />
      <div className={styles.body}>
        <div className={styles.titleRow}>
          <h2 id={titleId} className={styles.title}>
            Partez de votre CV
          </h2>
          <InfoTip label="Ce que devient votre CV">
            Hublot AI envoie le fichier à Gemini, l'IA de Google, avec votre clé, et n'en garde
            aucune copie. Avec l'offre gratuite de Google, il peut servir à améliorer ses produits.
          </InfoTip>
        </div>
        <p className={styles.message} role="status">
          {step !== 'done' ? (
            MESSAGES[step]
          ) : reading.data ? (
            <>
              <strong>{reading.data}</strong> Relisez avant d'enregistrer.
            </>
          ) : (
            <strong>Rien à ajouter : ce CV est déjà dans votre profil.</strong>
          )}
        </p>
        {reading.isError && (
          <AiErrorNotice
            error={reading.error}
            onRetry={() => read(reading.variables)}
            onOpenKey={onOpenKey}
          />
        )}
        <div className={styles.actions}>
          {/* Un seul bouton, qui change de rôle : il garde le focus. */}
          <Button
            variant={step === 'idle' || step === 'no_key' ? 'primary' : 'secondary'}
            onClick={act}
          >
            {ACTIONS[step]}
          </Button>
          {step === 'idle' && (
            <span className={styles.hint}>
              <span className={styles.mouseOnly}>ou déposez-le ici. </span>PDF, 5&nbsp;Mo au plus.
            </span>
          )}
          {reading.variables && !reading.isError && (
            <span className={styles.hint}>{reading.variables.name}</span>
          )}
        </div>
      </div>
      <input
        ref={input}
        type="file"
        accept="application/pdf,.pdf"
        hidden
        onChange={(event) => {
          read(event.target.files?.[0]);
          // Permet de choisir deux fois de suite le même fichier.
          event.target.value = '';
        }}
      />
    </section>
  );
}

/**
 * La feuille du CV, traversée par l'horizon comme le hublot. Pendant la lecture,
 * la mer monte et descend ; ensuite, elle s'est retirée. Décorative : la phrase
 * à côté dit tout.
 */
function CvSheet({ step }: { step: Step }) {
  return (
    <svg
      className={styles.sheet}
      data-step={step}
      viewBox="0 0 72 84"
      aria-hidden="true"
      focusable="false"
    >
      <rect className={styles.paper} x="11" y="4" width="50" height="76" rx="6" />
      <circle className={styles.portrait} cx="25" cy="19" r="6.5" />
      <path
        className={styles.lines}
        d="M37 16h15M37 23h9M20 37h32M20 45h25M20 53h32M20 61h20M20 69h28"
      />
      {/* Ce cadre intérieur coupe la mer aux bords de la feuille. */}
      <svg x="12" y="5" width="48" height="74">
        <rect className={`${styles.sea} ${styles.tide}`} width="48" height="74" />
      </svg>
      <path className={`${styles.horizon} ${styles.tide}`} d="M3 5h66" />
      <rect className={styles.frame} x="11" y="4" width="50" height="76" rx="6" />
    </svg>
  );
}
