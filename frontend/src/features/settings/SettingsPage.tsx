/**
 * Paramètres (`/app/settings`) : profil, IA, agents, alertes, apparence, compte et
 * données personnelles.
 * Un lien `/app/settings?section=ai` ouvre directement la section Hublot AI (par
 * exemple depuis le message « Ajouter ma clé Gemini »).
 */
import { useEffect } from 'react';
import { useSearchParams } from 'react-router';
import { useAgents } from '../../api/agents';
import { useMe } from '../../api/auth';
import { useProfile } from '../../api/profile';
import { SpeechMark } from '../../components/SpeechMark';
import { PageHeader } from '../../design/components/PageHeader';
import { ErrorState, LoadingState } from '../../design/components/States';
import { errorMessage } from '../../lib/errors';
import { useDocumentTitle } from '../../lib/useDocumentTitle';
import { AgentSign } from '../agents/AgentSign';
import { AgentsSection } from '../agents/AgentsSection';
import { AutoAnalysisSetting } from '../ai/AutoAnalysisSetting';
import { GeminiKeyGuide } from '../ai/GeminiKeyGuide';
import { AccountSection } from './AccountSection';
import { AlertsSection } from './AlertsSection';
import { AppearanceSection } from './AppearanceSection';
import { DataSection } from './DataSection';
import { ProfileSection } from './ProfileSection';
import styles from './Settings.module.css';
import { useCurrentSection } from './useCurrentSection';

const SECTIONS = [
  { id: 'profile', label: 'Profil' },
  { id: 'ai', label: 'Hublot AI' },
  { id: 'agents', label: 'Agents' },
  { id: 'alerts', label: 'Alertes' },
  { id: 'appearance', label: 'Apparence' },
  { id: 'account', label: 'Compte' },
  { id: 'data', label: 'Données' },
] as const;
const SECTION_IDS = SECTIONS.map(({ id }) => id);

/** Fait défiler jusqu'à une section et y place le focus. */
function openSection(id: string) {
  const heading = document.getElementById(`settings-${id}`);
  heading?.scrollIntoView({ block: 'start' });
  heading?.focus({ preventScroll: true });
}

export function SettingsPage() {
  useDocumentTitle('Paramètres');
  const [params] = useSearchParams();
  const requested = params.get('section');
  const { data: user } = useMe();
  const profile = useProfile();
  const agents = useAgents();
  const visited = agents.data?.items.some((agent) => agent.revoked_at === null) ?? false;
  const current = useCurrentSection(SECTION_IDS);

  // Ouvre la section demandée dans l'URL.
  useEffect(() => {
    if (requested) openSection(requested);
  }, [requested, profile.isSuccess]);

  return (
    <>
      <PageHeader
        title="Paramètres"
        description="Votre profil, votre IA, vos agents, vos alertes, l'apparence, votre compte et vos données."
      />
      <div className={styles.layout}>
        <nav aria-label="Sections des paramètres" className={styles.nav}>
          <ul>
            {SECTIONS.map((section) => (
              <li key={section.id}>
                <a
                  href={`#settings-${section.id}`}
                  aria-current={current === section.id || undefined}
                >
                  {section.label}
                </a>
              </li>
            ))}
          </ul>
        </nav>
        <div className={styles.sections}>
          <section className={styles.section} aria-labelledby="settings-profile">
            <h2 id="settings-profile" tabIndex={-1} className={styles.sectionTitle}>
              Profil
            </h2>
            <p className={styles.sectionIntro}>
              Ces informations personnalisent les questions du recruteur IA et l'analyse des offres.
            </p>
            {profile.isPending && <LoadingState />}
            {profile.isError && (
              <ErrorState
                message={errorMessage(profile.error)}
                onRetry={() => void profile.refetch()}
              />
            )}
            {profile.isSuccess && user && (
              <ProfileSection
                profile={profile.data}
                user={user}
                onOpenKey={() => openSection('ai')}
              />
            )}
          </section>

          <section className={styles.section} aria-labelledby="settings-ai">
            {/* Deux signes, pour deux IA : celle du site répond, un agent passe. */}
            <h2 id="settings-ai" tabIndex={-1} className={styles.sectionTitle} data-signed="">
              <SpeechMark size={36} />
              Hublot AI
            </h2>
            <p className={styles.sectionIntro}>
              Hublot AI travaille avec Gemini, l'IA de Google, et votre propre clé.
            </p>
            <GeminiKeyGuide />
            <AutoAnalysisSetting />
          </section>

          <section className={styles.section} aria-labelledby="settings-agents">
            <h2 id="settings-agents" tabIndex={-1} className={styles.sectionTitle} data-signed="">
              <AgentSign size={36} lit={visited} />
              Agents
            </h2>
            <p className={styles.sectionIntro}>
              Des assistants d'ailleurs, que vous laissez entrer : ChatGPT, Claude ou tout autre
              agent qui parle à un serveur MCP. Ils travaillent avec leur propre IA, sans votre clé
              Gemini.
            </p>
            <AgentsSection />
          </section>

          <section className={styles.section} aria-labelledby="settings-alerts">
            <h2 id="settings-alerts" tabIndex={-1} className={styles.sectionTitle}>
              Alertes
            </h2>
            <AlertsSection />
          </section>

          <section className={styles.section} aria-labelledby="settings-appearance">
            <h2 id="settings-appearance" tabIndex={-1} className={styles.sectionTitle}>
              Apparence
            </h2>
            <p className={styles.sectionIntro}>Le thème de Hublot sur cet appareil.</p>
            <AppearanceSection />
          </section>

          <section className={styles.section} aria-labelledby="settings-account">
            <h2 id="settings-account" tabIndex={-1} className={styles.sectionTitle}>
              Compte
            </h2>
            {user && <AccountSection user={user} />}
          </section>

          <section className={styles.section} aria-labelledby="settings-data">
            <h2 id="settings-data" tabIndex={-1} className={styles.sectionTitle}>
              Données
            </h2>
            <DataSection />
          </section>
        </div>
      </div>
    </>
  );
}
