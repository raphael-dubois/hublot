/**
 * Coller l'annonce, première étape d'une nouvelle candidature : Hublot la lit et
 * remplit les champs. Au-dessus de l'horizon, l'annonce telle qu'elle est ; en
 * dessous, la candidature que la personne relit et enregistre.
 *
 * - Un texte collé est lu tout seul, sauf si l'IA automatique est coupée : un
 *   bouton prend alors le relais. L'appel part toujours d'un geste, jamais d'un
 *   effet React.
 * - Le formulaire reste utilisable pendant la lecture. Un échec ne perd rien :
 *   le texte reste dans son champ, et part avec la candidature.
 */
import { type ChangeEvent, useEffect, useId, useRef, useState } from 'react';
import type { UseFormRegister } from 'react-hook-form';
import { useReadOffer } from '../../api/offerReading';
import type { ExtractedOffer } from '../../api/types';
import { AiErrorNotice } from '../../components/AiErrorNotice';
import { SpeechMark } from '../../components/SpeechMark';
import { Button } from '../../design/components/Button';
import { Field, TextArea } from '../../design/components/Field';
import { SparkIcon } from '../../design/components/icons';
import { InfoTip } from '../../design/components/InfoTip';
import { focusOnOpen } from '../../design/components/useModalDialog';
import type { OrbState } from '../../motion/orb/types';
import {
  type ApplicationFormValues,
  arrivedAtOnce,
  isLink,
  offerTextError,
} from './applicationForm';
import styles from './OfferReader.module.css';

/** En dessous, ce qui est collé est un nom ou un titre, pas une annonce. */
const OFFER_MIN_LENGTH = 80;

function filledSentence(count: number): string {
  if (count === 0) return 'Rien de plus à remplir dans cette annonce.';
  if (count === 1) return "1 champ rempli. Relisez-le avant d'enregistrer.";
  return `${count} champs remplis. Relisez-les avant d'enregistrer.`;
}

interface OfferReaderProps {
  register: UseFormRegister<ApplicationFormValues>;
  /** Contenu actuel du champ. */
  text: string;
  error?: string;
  /** Lire sans clic (réglage « IA automatique »). */
  automatic: boolean;
  /** Remplit le formulaire et renvoie le nombre de champs remplis. */
  onRead: (offer: ExtractedOffer) => number;
  /** Range un lien collé à la place de l'annonce ; faux s'il y en a déjà un. */
  onLink: (url: string) => boolean;
}

export function OfferReader({
  register,
  text,
  error,
  automatic,
  onRead,
  onLink,
}: OfferReaderProps) {
  const reading = useReadOffer();
  const [filledCount, setFilledCount] = useState(0);
  const [linkMoved, setLinkMoved] = useState(false);
  const statusId = useId();
  const field = useRef<HTMLTextAreaElement | null>(null);

  // Il n'y a plus qu'à coller : le champ prend le focus, tout de suite si le
  // panneau est déjà ouvert. Sinon, `showModal()` le donne à l'élément
  // `autofocus`, un attribut que React n'écrit pas dans la page. Quelqu'un qui
  // écrit déjà dans un autre champ du formulaire garde son curseur.
  useEffect(() => {
    focusOnOpen(field.current);
    if (!field.current?.form?.contains(document.activeElement)) field.current?.focus();
  }, []);

  const read = (offer: string) =>
    reading.mutate(offer.trim(), { onSuccess: (found) => setFilledCount(onRead(found)) });

  const { ref, ...control } = register('offer_text', {
    onChange: ({ target }: ChangeEvent<HTMLTextAreaElement>) => {
      const next = target.value;
      const arrived = arrivedAtOnce(text, next);
      const moved = arrived > 1 && isLink(next) && onLink(next.trim());
      setLinkMoved(moved);
      if (moved || arrived < OFFER_MIN_LENGTH) return;
      // L'entreprise et le poste sont en haut de l'annonce : on montre son début.
      window.requestAnimationFrame(() => {
        target.scrollTop = 0;
      });
      if (automatic && !offerTextError(next)) read(next);
    },
  });

  const offer = text.trim();
  const tooLong = offerTextError(text);
  const upToDate = reading.isSuccess && reading.variables === offer;
  let state: OrbState = 'idle';
  let sentence = "Collez l'annonce, Hublot AI remplit la suite.";
  if (reading.isPending) {
    state = 'thinking';
    sentence = "Hublot AI lit l'annonce…";
  } else if (reading.isError) {
    state = 'error';
    sentence = 'Vous pouvez aussi remplir à la main.';
  } else if (linkMoved) {
    sentence = "Lien ajouté. Collez aussi le texte de l'annonce.";
  } else if (tooLong) {
    sentence = "Gardez seulement le texte de l'annonce.";
  } else if (offer !== '' && upToDate) {
    state = 'done';
    sentence = filledSentence(filledCount);
  } else if (offer !== '') {
    sentence = 'Hublot AI peut la lire.';
  }
  const canRead = offer !== '' && !tooLong && !upToDate && !reading.isPending && !reading.isError;

  return (
    <div className={styles.reader}>
      <Field
        label="Texte de l'offre"
        info={
          <InfoTip label="La lecture de l'annonce">
            Le texte part chez Google, avec votre clé Gemini. Ni votre profil ni vos notes ne
            l'accompagnent. Hublot AI remplit seulement les champs restés vides.
          </InfoTip>
        }
        error={tooLong ?? error}
      >
        {(c) => (
          <TextArea
            {...c}
            {...control}
            ref={(node) => {
              ref(node);
              field.current = node;
            }}
            aria-describedby={[statusId, c['aria-describedby']].filter(Boolean).join(' ')}
            rows={4}
          />
        )}
      </Field>
      {reading.isError && <AiErrorNotice error={reading.error} onRetry={() => read(text)} />}
      <div className={styles.status}>
        <SpeechMark state={state} size={52} className={styles.mark} />
        <p id={statusId} role="status" className={styles.voice}>
          {sentence}
        </p>
        {canRead && (
          <Button variant="secondary" icon={<SparkIcon />} onClick={() => read(text)}>
            Remplir le formulaire
          </Button>
        )}
      </div>
    </div>
  );
}
