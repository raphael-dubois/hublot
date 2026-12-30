/**
 * L'IA automatique : lit les annonces ajoutées ou modifiées pendant que la
 * personne utilise Hublot, une à la fois et dans un seul onglet.
 *
 * Rien n'est à retenir : `analysis_todo` dit ce qui reste à lire. Un onglet
 * fermé, une panne ou une annonce plus ancienne se rattrapent donc tout seuls à
 * la visite suivante. Le rythme et l'abandon sont dans `readingRules.ts`.
 */
import { useQueryClient } from '@tanstack/react-query';
import { type ReactNode, useEffect, useEffectEvent, useRef, useState } from 'react';
import { useMatch, useSearchParams } from 'react-router';
import { useAiSettings } from '../../api/ai';
import {
  fetchOffersToRead,
  invalidateInsights,
  isAnalyzing,
  type OfferToRead,
  useAnalyzeApplication,
  useOffersToRead,
} from '../../api/applications';
import { isApiError } from '../../api/client';
import { queryKeys } from '../../api/keys';
import { AutoReadingContext } from './autoReadingContext';
import {
  FAILURE_PAUSE_MS,
  forgetAttempts,
  loadAttempts,
  MAX_FAILURES_IN_A_ROW,
  nextOffer,
  offerVersion,
  PAUSE_MS,
  readable,
  recordAttempt,
  stopsReading,
} from './readingRules';
import { onlyOneTab, wait } from './tabLock';

const NO_OFFER: readonly OfferToRead[] = [];

export function AutoReadingProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const { data: settings } = useAiSettings();
  const available = settings !== undefined && (settings.has_own_key || settings.mock_mode);
  const automatic = available && settings.auto_analysis;
  const { data: offers = NO_OFFER, isSuccess } = useOffersToRead(available);
  const { mutateAsync: analyze } = useAnalyzeApplication();
  const openId = useMatch('/app/applications/:id')?.params.id;
  const [search] = useSearchParams();
  /** La candidature ouverte, ou les deux que l'on compare : elles passent d'abord. */
  const viewed = openId === 'compare' ? [search.get('first'), search.get('second')] : [openId];

  const [attempts, setAttempts] = useState(loadAttempts);
  /** Annonces que la personne a demandé de lire, l'automatisme étant coupé. */
  const [requested, setRequested] = useState<readonly string[]>([]);
  const [reading, setReading] = useState<OfferToRead | null>(null);
  const [hasRead, setHasRead] = useState(false);
  /** Pourquoi la lecture s'est arrêtée, et avec quelle clé. */
  const [stop, setStop] = useState<{ error: unknown; key: string | null } | null>(null);
  const failuresInARow = useRef(0);

  const isWanted = (offer: OfferToRead) =>
    available && (automatic || requested.includes(offerVersion(offer)));
  const waiting = readable(offers.filter(isWanted), attempts);
  // Une nouvelle clé relance ce qu'une clé refusée avait arrêté.
  const stopped = stop !== null && stop.key === (settings?.key_last4 ?? null);
  const active = waiting.length > 0 && !stopped;
  const current = active ? (reading ?? nextOffer(waiting, attempts, viewed) ?? null) : null;

  /** Lit une annonce, puis attend. Renvoie `false` quand il faut s'arrêter. */
  const readNext = useEffectEvent(async (signal: AbortSignal): Promise<boolean> => {
    let offer: OfferToRead | undefined;
    try {
      const fresh = await fetchOffersToRead();
      if (signal.aborted) return false;
      queryClient.setQueryData(queryKeys.applications.toRead, fresh);
      // Un autre onglet en a lu une : cet écran se met à jour aussi.
      if (offers.some(({ id }) => !fresh.some((left) => left.id === id))) {
        void queryClient.invalidateQueries({ queryKey: queryKeys.applications.all });
        invalidateInsights(queryClient);
      }
      // Les essais des autres onglets comptent.
      const known = loadAttempts();
      setAttempts(known);
      const left = readable(fresh.filter(isWanted), known);
      if (left.length === 0) return false;
      // Sauf celles que la personne vient de faire analyser elle-même.
      const free = left.filter(({ id }) => !isAnalyzing(queryClient, id));
      offer = nextOffer(free, known, viewed);
      if (offer) {
        setReading(offer);
        await analyze(offer.id);
        setAttempts(recordAttempt(offer));
        setHasRead(true);
      }
      failuresInARow.current = 0;
    } catch (error) {
      const blocked = stopsReading(error);
      failuresInARow.current += 1;
      // Une clé refusée ou un réseau coupé : l'annonce n'y est pour rien.
      if (offer && !blocked && !isApiError(error, 'NETWORK_ERROR')) {
        setAttempts(recordAttempt(offer));
      }
      if (blocked || failuresInARow.current >= MAX_FAILURES_IN_A_ROW) {
        setStop({ error, key: settings?.key_last4 ?? null });
        return false;
      }
    } finally {
      setReading(null);
    }
    await wait(failuresInARow.current * FAILURE_PAUSE_MS || PAUSE_MS, signal);
    return true;
  });

  useEffect(() => {
    if (!active) return undefined;
    const controller = new AbortController();
    const { signal } = controller;
    const readAll = async () => {
      let more: boolean | undefined = true;
      while (more && !signal.aborted) more = await onlyOneTab(signal, () => readNext(signal));
    };
    void readAll();
    return () => controller.abort();
  }, [active]);

  const start = () => {
    failuresInARow.current = 0;
    setStop(null);
    setAttempts(forgetAttempts());
    if (!automatic) setRequested(offers.map(offerVersion));
  };

  let announcement = '';
  if (current) announcement = 'Hublot AI lit vos annonces.';
  else if (stopped) announcement = 'La lecture de vos annonces est arrêtée.';
  else if (hasRead) announcement = 'Vos annonces sont lues.';

  return (
    <AutoReadingContext
      value={{
        ready: settings !== undefined && (isSuccess || !available),
        available,
        automatic,
        current,
        waiting: active ? waiting : NO_OFFER,
        unread: offers,
        error: stopped ? stop.error : null,
        start,
      }}
    >
      {children}
      <p className="visually-hidden" role="status">
        {announcement}
      </p>
    </AutoReadingContext>
  );
}
