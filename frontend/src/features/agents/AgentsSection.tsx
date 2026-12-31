/**
 * Section « Agents » des paramètres (contrat, section 4.18) : les IA d'ailleurs que la
 * personne laisse entrer. Sans agent, les connexions rapides sont déjà là ; ensuite,
 * chaque agent a sa carte, et les couper l'un après l'autre ne touche pas les autres.
 */
import { useState } from 'react';
import { useAgents, useCreateAgent } from '../../api/agents';
import { isApiError } from '../../api/client';
import type { IssuedKey } from '../../api/types';
import { Button } from '../../design/components/Button';
import { ErrorState, LoadingState } from '../../design/components/States';
import { useToast } from '../../design/components/toastContext';
import { errorMessage } from '../../lib/errors';
import { KeyForm, NewKey } from './AccessKey';
import { AgentCard } from './AgentCard';
import { AgentLimits } from './AgentRights';
import styles from './Agents.module.css';
import { MUSE } from './connections';
import { QuickConnections } from './QuickConnections';

/** Ce que la section montre au-dessus des agents. */
type View = 'list' | 'connect' | 'key';

export function AgentsSection() {
  const agents = useAgents();
  const create = useCreateAgent();
  const toast = useToast();
  const [view, setView] = useState<View>('list');
  // La clé ne vit qu'ici : ni dans le cache, ni après un changement de page.
  const [issued, setIssued] = useState<(IssuedKey & { forMuse: boolean }) | null>(null);

  if (agents.isPending) return <LoadingState label="Chargement de vos agents…" />;
  if (agents.isError)
    return (
      <ErrorState message={errorMessage(agents.error)} onRetry={() => void agents.refetch()} />
    );

  const { items, server_url: serverUrl } = agents.data;
  const connected = items.filter((agent) => agent.revoked_at === null).length;

  const askKey = (name: string, forMuse: boolean) =>
    create.mutate(
      // Le reste s'ouvre ensuite, sur la carte de l'agent, si la personne le veut.
      { name, can_write: true, can_read_profile: false, can_propose_searches: false },
      {
        onSuccess: (key) => {
          setIssued({ ...key, forMuse });
          setView('list');
        },
        // Dans le formulaire, l'erreur s'écrit sous le nom.
        onError: (error) => {
          if (forMuse) toast.error(problemOf(error));
        },
      },
    );

  const list = items.length > 0 && (
    <ul className={styles.cards}>
      {items.map((agent) => (
        <AgentCard key={agent.id} agent={agent} alone={connected === 1} />
      ))}
    </ul>
  );

  if (issued)
    return (
      <div className={styles.section}>
        <NewKey
          issued={issued}
          serverUrl={serverUrl}
          forMuse={issued.forMuse}
          onDone={() => setIssued(null)}
        />
        {list}
      </div>
    );

  if (view === 'key')
    return (
      <div className={styles.section}>
        <KeyForm
          creating={create.isPending}
          error={create.error ? problemOf(create.error) : undefined}
          onCreate={(name) => askKey(name, false)}
          onCancel={() => {
            create.reset();
            setView('connect');
          }}
        />
        {list}
      </div>
    );

  const connections = (
    <QuickConnections
      agents={items}
      serverUrl={serverUrl}
      preparing={create.isPending}
      onPrepareMuse={() => askKey(MUSE, true)}
      onAskKey={() => setView('key')}
    />
  );

  if (connected === 0)
    return (
      <div className={styles.section}>
        {list || (
          <div className={styles.card}>
            <h3 className={styles.name}>Aucun agent n'a accès à votre compte.</h3>
            <p className={styles.hint}>
              Vous utilisez ChatGPT, Claude ou un autre assistant ? Il peut lire vos nouvelles
              offres et vous dire lesquelles valent le détour.
            </p>
          </div>
        )}
        {connections}
        <AgentLimits />
      </div>
    );

  return (
    <div className={styles.section}>
      {view === 'connect' && (
        <>
          {connections}
          <Button variant="ghost" size="sm" onClick={() => setView('list')}>
            Fermer les connexions
          </Button>
        </>
      )}
      {list}
      {view === 'list' && (
        <Button variant="secondary" size="sm" onClick={() => setView('connect')}>
          Connecter un autre agent
        </Button>
      )}
      <AgentLimits />
    </div>
  );
}

/** Dix agents au plus : le serveur le dit sur le nom. */
function problemOf(error: Error): string {
  if (isApiError(error, 'VALIDATION_ERROR') && error.details?.name) return error.details.name;
  return errorMessage(error);
}
