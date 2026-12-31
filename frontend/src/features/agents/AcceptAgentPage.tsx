/**
 * « Laisser entrer Claude ? » (`/app/agents/accept?request=…`, contrat section 4.18) : la
 * page qu'un agent ouvre pour demander l'accès. La demande est signée par le serveur et
 * vaut une demi-heure. Rien n'est enregistré avant la réponse.
 *
 * Le nom est choisi par l'agent et ne prouve rien : ce qui compte est le site où part la
 * réponse, donc c'est lui qui est mis en avant.
 */
import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { useAcceptAgent, useAgentRequest, useRefuseAgent } from '../../api/agents';
import { useMe } from '../../api/auth';
import { isApiError } from '../../api/client';
import type { AgentRequest } from '../../api/types';
import { FullPageLoader } from '../../components/FullPageLoader';
import styles from '../../components/FullPageStates.module.css';
import { LogoScene } from '../../components/LogoScene';
import { Button, ButtonLink } from '../../design/components/Button';
import { Field, FormAlert, TextInput } from '../../design/components/Field';
import { InfoTip } from '../../design/components/InfoTip';
import { errorMessage } from '../../lib/errors';
import { leaveTo } from '../../lib/navigation';
import { useDocumentTitle } from '../../lib/useDocumentTitle';
import { AuthLayout } from '../auth/AuthLayout';
import { NAME_MAX } from './AccessKey';
import { AgentLimits, AgentRights, type Rights } from './AgentRights';
import { AgentSign } from './AgentSign';
import agentStyles from './Agents.module.css';

const SETTINGS_AGENTS = '/app/settings?section=agents';

export function AcceptAgentPage() {
  useDocumentTitle('Laisser entrer un agent');
  const [params] = useSearchParams();
  const request = params.get('request') ?? '';
  const asked = useAgentRequest(request);

  if (request === '')
    return (
      <Closed title="Cette page s'ouvre depuis votre agent.">
        Donnez-lui l'adresse de votre Hublot : il vous enverra ici pour demander votre accord.
      </Closed>
    );
  if (asked.isPending) return <FullPageLoader label="Lecture de la demande…" />;
  if (asked.isError)
    return isApiError(asked.error, 'VALIDATION_ERROR') ? (
      <Closed title="Cette demande n'est plus valable.">
        Elle ne vaut qu'une demi-heure. Recommencez depuis votre agent.
      </Closed>
    ) : (
      <Closed title="Impossible de lire cette demande." onRetry={() => void asked.refetch()}>
        {errorMessage(asked.error)}
      </Closed>
    );
  return <Question request={request} asked={asked.data} />;
}

function Question({ request, asked }: { request: string; asked: AgentRequest }) {
  const { known } = asked;
  const { data: user } = useMe();
  const accept = useAcceptAgent(request);
  const refuse = useRefuseAgent(request);
  const [name, setName] = useState(known?.name ?? asked.name);
  // Ce que la personne avait choisi, sinon ce que l'agent demande.
  const current = known?.revoked_at === null ? known : null;
  const { can_write, can_read_profile } = current ?? asked;
  const [rights, setRights] = useState<Rights>({
    can_write,
    can_read_profile,
    // Ce droit-là ne s'allume que de la main de la personne, même si l'agent le demande.
    can_propose_searches: current?.can_propose_searches ?? false,
  });
  const [error, setError] = useState<string | null>(null);
  const answered = accept.data ?? refuse.data;
  const busy = accept.isPending || refuse.isPending;
  const local = asked.host === 'localhost';

  // La réponse part chez l'agent, qui attend le navigateur de la personne.
  const answer = {
    onSuccess: ({ redirect_to }: { redirect_to: string }) => leaveTo(redirect_to),
    onError: (e: Error) =>
      setError(
        isApiError(e, 'VALIDATION_ERROR')
          ? (Object.values(e.details ?? {})[0] ?? e.message)
          : errorMessage(e),
      ),
  };

  if (answered)
    return (
      <main className={styles.screen}>
        <h1 className={styles.title}>
          {accept.data ? `${name.trim() || asked.name} peut entrer.` : 'Demande refusée.'}
        </h1>
        <p className={styles.text}>
          {accept.data
            ? 'Vous retournez chez lui. Si rien ne se passe, cette page peut être fermée.'
            : "Il n'a rien vu de votre compte. Cette page peut être fermée."}
        </p>
        <div className={styles.actions}>
          <ButtonLink to={SETTINGS_AGENTS} variant="secondary">
            Voir mes agents
          </ButtonLink>
        </div>
      </main>
    );

  return (
    <AuthLayout
      title={`Laisser entrer ${asked.name} ?`}
      intro={`Cet agent veut lire vos offres${asked.can_write ? ' et vous laisser des mots' : ''}. Il travaille avec sa propre IA, pas avec votre clé Gemini.`}
      footer={<p>Vous coupez son accès quand vous voulez, dans Paramètres, Agents.</p>}
      home="/app"
      line="Il passe, laisse un mot, et repart."
      scene={
        <div className={agentStyles.visitor}>
          <LogoScene sunrise />
          <AgentSign size={84} />
        </div>
      }
    >
      <form
        className={agentStyles.asking}
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          setError(null);
          accept.mutate({ name: name.trim() || asked.name, ...rights }, answer);
        }}
      >
        <div className={agentStyles.origin}>
          {local ? (
            <>
              <p>Demande envoyée par un programme de cet ordinateur.</p>
              <p>
                Hublot ne peut pas vérifier lequel. Acceptez seulement si vous venez de le lancer.
              </p>
            </>
          ) : (
            <div className={agentStyles.originRow}>
              <p>
                Demande envoyée par <strong>{asked.host}</strong>
              </p>
              <InfoTip label="D'où vient la demande">
                Un agent choisit lui-même le nom qu'il annonce. L'adresse, elle, dit où ira la
                réponse. Refusez si vous ne la reconnaissez pas.
              </InfoTip>
            </div>
          )}
          {user && <p>Pour le compte {user.email}.</p>}
          {current && (
            <p>
              Vous l'avez déjà laissé entrer. Votre réponse remplace son nom et ses droits, partout
              où vous l'utilisez.
            </p>
          )}
        </div>

        <div>
          <h2>Ce qu'il pourra faire</h2>
          <AgentRights
            rights={rights}
            disabled={busy}
            onChange={(change) => setRights({ ...rights, ...change })}
          />
        </div>

        <Field label="Son nom dans Hublot" className={agentStyles.field}>
          {(c) => (
            <TextInput
              {...c}
              value={name}
              maxLength={NAME_MAX}
              autoComplete="off"
              onChange={(event) => setName(event.target.value)}
            />
          )}
        </Field>

        <AgentLimits />
        <FormAlert>{error}</FormAlert>
        <div className={agentStyles.actions}>
          <Button type="submit" loading={accept.isPending} disabled={busy}>
            Laisser entrer {asked.name}
          </Button>
          <Button
            variant="ghost"
            loading={refuse.isPending}
            disabled={busy}
            onClick={() => {
              setError(null);
              refuse.mutate(undefined, answer);
            }}
          >
            Refuser
          </Button>
        </div>
      </form>
    </AuthLayout>
  );
}

interface ClosedProps {
  title: string;
  children: string;
  onRetry?: () => void;
}

/** Il n'y a pas, ou plus, de demande à laquelle répondre. */
function Closed({ title, children, onRetry }: ClosedProps) {
  return (
    <main className={styles.screen}>
      <h1 className={styles.title}>{title}</h1>
      <p className={styles.text}>{children}</p>
      <div className={styles.actions}>
        {onRetry && <Button onClick={onRetry}>Réessayer</Button>}
        <ButtonLink to={SETTINGS_AGENTS} variant="secondary">
          Voir mes agents
        </ButtonLink>
      </div>
    </main>
  );
}
