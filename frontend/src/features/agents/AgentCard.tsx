/**
 * Un agent qui a accès au compte : d'où il vient, ses derniers passages, ses droits, et
 * de quoi lui couper l'accès. Jamais « en ligne » : un agent passe, puis repart.
 */
import { type FormEvent, useId, useState } from 'react';
import {
  useRemoveAgent,
  useRevokeAgent,
  useSearchProposals,
  useUpdateAgent,
} from '../../api/agents';
import type { Agent } from '../../api/types';
import { Button } from '../../design/components/Button';
import { ConfirmDialog } from '../../design/components/ConfirmDialog';
import { Field, TextInput } from '../../design/components/Field';
import { InfoTip } from '../../design/components/InfoTip';
import { useToast } from '../../design/components/toastContext';
import { formatDate, formatSince } from '../../lib/dates';
import { errorMessage } from '../../lib/errors';
import { ofFr } from '../../lib/typography';
import settings from '../settings/Settings.module.css';
import { NAME_MAX } from './AccessKey';
import { AgentRights } from './AgentRights';
import styles from './Agents.module.css';
import { ProposalRows } from './ProposalRows';
import proposalStyles from './Proposals.module.css';
import { momentText, visitSummary, visitTime } from './visits';

/** Au-delà, une liste de passages n'apprend plus rien. */
const VISITS_SHOWN = 3;
/** De quoi retrouver un réglage récent sans dérouler tout l'historique. */
const CHANGES_SHOWN = 5;

interface AgentCardProps {
  agent: Agent;
  /** Le seul agent relié : ses réglages sont déjà ouverts. */
  alone: boolean;
}

export function AgentCard({ agent, alone }: AgentCardProps) {
  return agent.revoked_at ? (
    <RevokedAgent agent={agent} revokedAt={agent.revoked_at} />
  ) : (
    <ConnectedAgent agent={agent} alone={alone} />
  );
}

function originOf({ host, created_at }: Agent): string {
  const date = formatDate(created_at);
  if (host === null) return `Entre avec une clé d'accès, créée le ${date}.`;
  if (host === 'localhost') return `Programme installé sur un ordinateur, accepté le ${date}.`;
  return `Demande venue de ${host}, acceptée le ${date}.`;
}

function ConnectedAgent({ agent, alone }: AgentCardProps) {
  const [chosen, setChosen] = useState<boolean | null>(null);
  const [cutting, setCutting] = useState(false);
  const revoke = useRevokeAgent();
  const toast = useToast();
  const detailsId = useId();
  const opened = alone || (chosen ?? false);
  const [last] = agent.visits;

  const cut = () =>
    revoke.mutate(agent.id, {
      onSuccess: () => toast.success(`L'accès ${ofFr(agent.name)} est coupé.`),
      onError: (error) => toast.error(errorMessage(error)),
      onSettled: () => setCutting(false),
    });

  return (
    <li className={styles.card}>
      <div className={styles.head}>
        <div>
          <h3 className={styles.name}>{agent.name}</h3>
          <p className={styles.hint}>{originOf(agent)}</p>
          {!opened && (
            <p className={styles.hint}>
              {last ? `Dernier passage : ${formatSince(last.started_at)}.` : 'Pas encore passé.'}
            </p>
          )}
        </div>
        <div className={styles.buttons}>
          {!alone && (
            <Button
              variant="ghost"
              size="sm"
              aria-expanded={opened}
              aria-controls={detailsId}
              onClick={() => setChosen(!opened)}
            >
              {opened ? 'Fermer' : 'Régler'} <span className="visually-hidden">{agent.name}</span>
            </Button>
          )}
          <Button variant="secondary" size="sm" onClick={() => setCutting(true)}>
            Couper l'accès <span className="visually-hidden">{ofFr(agent.name)}</span>
          </Button>
        </div>
      </div>

      <div id={detailsId} hidden={!opened} className={styles.details}>
        <Visits agent={agent} />
        <Rights agent={agent} />
        <Changes agent={agent} />
        <Rename agent={agent} key={agent.name} />
      </div>

      <ConfirmDialog
        open={cutting}
        title={`Couper l'accès ${ofFr(agent.name)} ?`}
        confirmLabel="Couper l'accès"
        loading={revoke.isPending}
        onCancel={() => setCutting(false)}
        onConfirm={cut}
      >
        Il ne pourra plus rien lire ni laisser dans Hublot, tout de suite.
        {agent.words > 0 && ' Les mots déjà laissés restent.'} Pour le laisser revenir, il faudra le
        relier de nouveau.
      </ConfirmDialog>
    </li>
  );
}

function Visits({ agent }: { agent: Agent }) {
  return (
    <section className={styles.block}>
      <div className={settings.subTitleRow}>
        <h4>Ses derniers passages</h4>
        <InfoTip label="Les passages">
          Hublot note quand votre agent est venu, combien d'offres il a lues et combien de mots il a
          laissés. Il ne sait pas quand il reviendra : un agent passe quand vous le lui demandez, ou
          à ses heures si vous l'avez réglé ainsi chez lui.
        </InfoTip>
      </div>
      {agent.visits.length === 0 ? (
        <p>Pas encore passé. Demandez-lui de regarder vos nouvelles offres.</p>
      ) : (
        <dl className={styles.visits}>
          {agent.visits.slice(0, VISITS_SHOWN).map((visit) => (
            <div key={visit.started_at}>
              <dt>{visitTime(visit)}</dt>
              <dd>{visitSummary(visit)}</dd>
            </div>
          ))}
        </dl>
      )}
    </section>
  );
}

function Rights({ agent }: { agent: Agent }) {
  const update = useUpdateAgent(agent.id);
  const toast = useToast();
  // L'interrupteur suit le geste ; en cas d'échec, il revient avec un message.
  const rights = update.isPending ? { ...agent, ...update.variables } : agent;
  return (
    <section className={styles.block}>
      <h4>Ce qu'il peut faire</h4>
      <AgentRights
        rights={rights}
        disabled={update.isPending}
        onChange={(change) =>
          update.mutate(change, { onError: (error) => toast.error(errorMessage(error)) })
        }
      />
    </section>
  );
}

/** Ce que la personne a accepté de lui : l'avant reste lisible, pour pouvoir y revenir. */
function Changes({ agent }: { agent: Agent }) {
  const proposals = useSearchProposals();
  const accepted = (proposals.data?.items ?? []).filter(
    ({ agent_id, state }) => agent_id === agent.id && state === 'accepted',
  );
  if (accepted.length === 0) return null;
  return (
    <section className={styles.block}>
      <div className={settings.subTitleRow}>
        <h4>Les recherches qu'il a réglées</h4>
        <InfoTip label="Les recherches réglées">
          Seulement ce que vous avez accepté, avec les critères d'avant. Pour y revenir, modifiez la
          recherche sur la page Offres.
        </InfoTip>
      </div>
      <ul className={proposalStyles.answered}>
        {accepted.slice(0, CHANGES_SHOWN).map((proposal) => (
          <li key={proposal.id}>
            <p className={styles.hint}>
              {proposal.before ? 'Changement accepté' : 'Nouvelle recherche acceptée'}{' '}
              {momentText(proposal.answered_at ?? proposal.proposed_at)}
            </p>
            <ProposalRows proposal={proposal} />
          </li>
        ))}
      </ul>
    </section>
  );
}

function Rename({ agent }: { agent: Agent }) {
  const update = useUpdateAgent(agent.id);
  const toast = useToast();
  const [name, setName] = useState(agent.name);
  const trimmed = name.trim();

  const submit = (event: FormEvent) => {
    event.preventDefault();
    update.mutate({ name: trimmed }, { onSuccess: () => toast.success('Nom enregistré.') });
  };

  return (
    <form className={styles.block} onSubmit={submit} noValidate>
      <Field
        label="Son nom dans Hublot"
        className={styles.field}
        error={update.error ? errorMessage(update.error) : undefined}
      >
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
      {trimmed !== '' && trimmed !== agent.name && (
        <Button type="submit" variant="secondary" size="sm" loading={update.isPending}>
          Renommer
        </Button>
      )}
    </form>
  );
}

function RevokedAgent({ agent, revokedAt }: { agent: Agent; revokedAt: string }) {
  const remove = useRemoveAgent();
  const toast = useToast();
  return (
    <li className={styles.card}>
      <div className={styles.head}>
        <div>
          <h3 className={styles.name}>{agent.name} n'a plus accès à votre compte.</h3>
          <p className={styles.hint}>
            Coupé le {formatDate(revokedAt)}.
            {agent.words > 0 && ' Ses mots restent dans Hublot tant que vous ne le retirez pas.'}
          </p>
        </div>
        <Button
          variant="ghost"
          size="sm"
          loading={remove.isPending}
          onClick={() =>
            remove.mutate(agent.id, { onError: (error) => toast.error(errorMessage(error)) })
          }
        >
          Retirer de la liste <span className="visually-hidden">: {agent.name}</span>
        </Button>
      </div>
    </li>
  );
}
