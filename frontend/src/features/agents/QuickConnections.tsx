/**
 * « Connexions rapides » : une ligne par agent connu, un seul bouton, puis ce qu'il
 * reste à faire. Le bouton fait tout ce que l'agent permet (`connections.ts`), et la
 * ligne dit d'avance combien d'étapes suivent : aucune promesse qu'il ne tient pas.
 */
import { type ReactNode, useEffect, useRef, useState } from 'react';
import type { Agent } from '../../api/types';
import { Button } from '../../design/components/Button';
import buttonStyles from '../../design/components/Button.module.css';
import { CopyText } from '../../design/components/CopyText';
import { ExternalIcon } from '../../design/components/icons';
import { Step, Steps } from '../../design/components/Steps';
import { useToast } from '../../design/components/toastContext';
import { copyText } from '../../lib/clipboard';
import settings from '../settings/Settings.module.css';
import styles from './Agents.module.css';
import { addToClaudeUrl, CHATGPT_PLUGINS_URL, isConnected, isOnline } from './connections';

type Opened = 'claude' | 'chatgpt' | 'other' | null;

interface QuickConnectionsProps {
  agents: Agent[];
  serverUrl: string;
  /** La clé de Muse est en route. */
  preparing: boolean;
  onPrepareMuse: () => void;
  onAskKey: () => void;
}

export function QuickConnections({
  agents,
  serverUrl,
  preparing,
  onPrepareMuse,
  onAskKey,
}: QuickConnectionsProps) {
  const [opened, setOpened] = useState<Opened>(null);
  const toast = useToast();
  const online = isOnline(serverUrl);
  const address = <CopyText value={serverUrl} what="l'adresse" />;

  return (
    <div>
      <h3 className={settings.subTitle}>Connexions rapides</h3>
      {!online && (
        <p className={styles.offline}>
          Claude, ChatGPT et Muse passent par Internet : ils ne peuvent pas ouvrir ce Hublot, qui
          n'est pas en ligne en HTTPS. Un agent installé sur votre ordinateur, lui, le peut.
        </p>
      )}
      <ul className={styles.quick}>
        {online && (
          <>
            <Quick
              name="Claude"
              text="Sa fenêtre s'ouvre déjà remplie. Il reste deux étapes : confirmer chez lui, puis l'accepter ici."
              connected={isConnected(agents, 'claude')}
              opened={opened === 'claude'}
              action={
                <Outside href={addToClaudeUrl(serverUrl)} onOpen={() => setOpened('claude')}>
                  Ajouter à Claude
                </Outside>
              }
            >
              <Steps label="Relier Claude">
                <Step number={1} state="current" title="Confirmez dans Claude">
                  <p>
                    Le nom et l'adresse de votre Hublot y sont déjà. Vérifiez-les, ajoutez le
                    connecteur, puis connectez-le.
                  </p>
                </Step>
                <AcceptStep number={2} />
              </Steps>
              <p className={styles.hint}>
                Avec un compte Claude d'entreprise, un responsable doit d'abord ajouter le
                connecteur pour tout le monde.
              </p>
            </Quick>

            <Quick
              name="ChatGPT"
              text="Hublot copie votre adresse et ouvre la bonne page. Il reste quatre étapes, sur un ordinateur."
              connected={isConnected(agents, 'chatgpt')}
              opened={opened === 'chatgpt'}
              action={
                <Outside
                  href={CHATGPT_PLUGINS_URL}
                  onOpen={() => {
                    setOpened('chatgpt');
                    // En cas de refus, l'adresse reste à copier à la première étape.
                    void copyText(serverUrl).then((done) => {
                      if (done) toast.success('Adresse copiée.');
                    });
                  }}
                >
                  Copier et ouvrir ChatGPT
                </Outside>
              }
            >
              <Steps label="Relier ChatGPT">
                <Step number={1} state="current" title="Ajoutez un serveur MCP">
                  <p>
                    Dans la page Plugins de ChatGPT, c'est le bouton +. Nommez-le Hublot et collez
                    l'adresse.
                  </p>
                  {address}
                </Step>
                <Step number={2} state="todo" title="Choisissez OAuth">
                  <p>
                    C'est ainsi que ChatGPT ouvre la page d'accord de Hublot, sans clé à copier.
                  </p>
                </Step>
                <Step number={3} state="todo" title="Créez le plugin, puis installez-le">
                  <p>ChatGPT montre d'abord un avertissement. Lisez-le avant de confirmer.</p>
                </Step>
                <AcceptStep number={4} />
              </Steps>
            </Quick>

            <Quick
              name="Muse"
              text="Muse se règle dans une conversation. Hublot prépare le message et la clé, et il reste deux étapes."
              connected={isConnected(agents, 'muse')}
              action={
                <Button variant="secondary" size="sm" loading={preparing} onClick={onPrepareMuse}>
                  Préparer pour Muse
                </Button>
              }
            />
          </>
        )}

        <Quick
          name="Un autre agent"
          text="Tout programme qui parle à un serveur MCP. Il lui faut l'adresse de votre Hublot."
          opened={opened === 'other'}
          action={
            <Button
              variant={opened === 'other' ? 'ghost' : 'secondary'}
              size="sm"
              aria-expanded={opened === 'other'}
              onClick={() => setOpened(opened === 'other' ? null : 'other')}
            >
              {opened === 'other' ? 'Fermer' : "Voir l'adresse"}
            </Button>
          }
        >
          <Steps label="Relier un autre agent">
            <Step number={1} state="current" title="Copiez l'adresse de votre Hublot">
              <p>La même pour tous vos agents.</p>
              {address}
            </Step>
            <Step number={2} state="todo" title="Donnez-la à votre agent">
              <p>
                Dans ses réglages, là où il ajoute un connecteur, un plugin ou un serveur MCP : le
                nom change d'un agent à l'autre.
              </p>
            </Step>
            <AcceptStep number={3} />
          </Steps>
          <p>
            Votre agent demande une clé au lieu d'ouvrir une page ?{' '}
            <button type="button" className={styles.link} onClick={onAskKey}>
              Créer une clé d'accès
            </button>
          </p>
        </Quick>
      </ul>
    </div>
  );
}

function AcceptStep({ number }: { number: number }) {
  return (
    <Step number={number} state="todo" title="Acceptez sa demande">
      <p>Il ouvre une page de Hublot, qui vous montre ce qu'il veut faire.</p>
    </Step>
  );
}

interface QuickProps {
  name: string;
  text: string;
  connected?: boolean;
  opened?: boolean;
  action: ReactNode;
  /** Ce qu'il reste à faire, une fois le bouton pressé. */
  children?: ReactNode;
}

function Quick({ name, text, connected = false, opened = false, action, children }: QuickProps) {
  const heading = useRef<HTMLHeadingElement>(null);
  const next = opened && !connected;
  // La suite s'ouvre sous le bouton : le lecteur d'écran repart du nom de l'agent.
  useEffect(() => {
    if (next) heading.current?.focus({ preventScroll: true });
  }, [next]);

  return (
    <li>
      <div className={styles.head}>
        <div>
          <h4 ref={heading} tabIndex={-1} className={styles.name}>
            {name}
          </h4>
          <p className={styles.hint}>{connected ? 'Déjà connecté.' : text}</p>
        </div>
        {!connected && action}
      </div>
      {next && <div className={styles.next}>{children}</div>}
    </li>
  );
}

/** Un bouton qui ouvre un autre site, dans un nouvel onglet. */
function Outside({
  href,
  onOpen,
  children,
}: {
  href: string;
  onOpen: () => void;
  children: ReactNode;
}) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className={buttonStyles.button}
      data-variant="secondary"
      data-size="sm"
      onClick={onOpen}
    >
      <ExternalIcon size={16} />
      <span>
        {children} <span className="visually-hidden">(nouvel onglet)</span>
      </span>
    </a>
  );
}
