/**
 * Page d'accueil publique (`/`) : la promesse, les trois temps du produit
 * (Chercher, Décrocher, Évoluer), un aperçu de la salle d'entretien et
 * l'appel à l'action. Le hublot du héros est une démonstration vivante :
 * il lit une vraie question à voix haute.
 */
import { Link } from 'react-router';
import { useMe } from '../../api/auth';
import { Logo } from '../../components/Logo';
import { Porthole, type PortholeHour } from '../../components/Porthole';
import { ButtonLink } from '../../design/components/Button';
import { useDocumentTitle } from '../../lib/useDocumentTitle';
import { HeroDemo } from './HeroDemo';
import styles from './LandingPage.module.css';
import { RoomPreview } from './RoomPreview';

interface Stage {
  title: string;
  text: string;
  /** Le soleil monte d'un temps à l'autre : la progression se lit sans numéro. */
  hour: PortholeHour;
}

const STAGES: Stage[] = [
  {
    title: 'Chercher',
    text: "Suivez chaque candidature, du premier repérage à l'offre. L'IA compare l'offre à votre profil et vous dit ce qu'on attendra de vous.",
    hour: 'morning',
  },
  {
    title: 'Décrocher',
    text: 'Répétez vos entretiens à voix haute face à un recruteur IA. Il écoute, relance, puis vous note critère par critère.',
    hour: 'afternoon',
  },
  {
    title: 'Évoluer',
    text: "En poste, notez vos réussites dans le journal de bord. Hublot en tire des réalisations prêtes pour l'entretien annuel ou une négociation de salaire.",
    hour: 'noon',
  },
];

export function LandingPage() {
  useDocumentTitle(null);
  const { data: user } = useMe();

  return (
    <div className={styles.page}>
      <a className="skip-link" href="#contenu">
        Aller au contenu
      </a>
      <header className={styles.header}>
        <Link to="/" className={styles.home} aria-label="Hublot, accueil">
          <Logo />
        </Link>
        <nav aria-label="Compte" className={styles.account}>
          {user ? (
            <ButtonLink to="/app" size="sm">
              Ouvrir mon espace
            </ButtonLink>
          ) : (
            <>
              <Link to="/login" className={styles.quietLink}>
                Se connecter
              </Link>
              <ButtonLink to="/register" size="sm">
                Créer un compte
              </ButtonLink>
            </>
          )}
        </nav>
      </header>

      <main id="contenu">
        <section className={styles.hero} aria-labelledby="hero-title">
          <div className={styles.heroText}>
            <h1 id="hero-title" className={styles.heroTitle}>
              Toutes vos opportunités, une seule fenêtre.
            </h1>
            <p className={styles.lead}>
              Hublot suit vos candidatures, vous fait répéter vos entretiens à voix haute face à un
              recruteur IA et garde la mémoire de vos réussites pour la suite.
            </p>
            <div className={styles.actions}>
              <ButtonLink to={user ? '/app' : '/register'} size="lg">
                {user ? 'Ouvrir mon espace' : 'Créer mon compte'}
              </ButtonLink>
              {!user && (
                <Link to="/login" className={styles.quietLink}>
                  J'ai déjà un compte
                </Link>
              )}
            </div>
          </div>
          <HeroDemo />
        </section>

        <div className={styles.horizon} aria-hidden="true" />

        <section className={styles.stages} aria-labelledby="stages-title">
          <h2 id="stages-title" className={styles.sectionTitle}>
            De la candidature au poste, et après
          </h2>
          <ol className={styles.stageList}>
            {STAGES.map((stage) => (
              <li key={stage.title} className={styles.stage}>
                <Porthole hour={stage.hour} className={styles.stagePorthole} />
                <h3 className={styles.stageTitle}>{stage.title}</h3>
                <p>{stage.text}</p>
              </li>
            ))}
          </ol>
        </section>

        <section className={styles.room} aria-labelledby="room-title">
          <div className={styles.roomInner}>
            <div className={styles.roomText}>
              <h2 id="room-title" className={styles.roomTitle}>
                La salle d'entretien
              </h2>
              <p>
                Une pièce calme, une question à la fois. Le recruteur vous parle, vous répondez à
                voix haute ; si le micro vous fait défaut, vous répondez par écrit.
              </p>
              <ul className={styles.roomList}>
                <li>Questions lues à voix haute, sous-titres toujours disponibles.</li>
                <li>Relances quand une réponse reste trop vague.</li>
                <li>Une note par critère et une réponse suggérée pour chaque question.</li>
              </ul>
            </div>
            <RoomPreview />
          </div>
        </section>

        <section className={styles.closing} aria-labelledby="closing-title">
          <h2 id="closing-title" className={styles.closingTitle}>
            Ouvrez votre hublot.
          </h2>
          <p className={styles.closingText}>
            Inscription gratuite, en une minute. Vos notes privées ne sont jamais envoyées à l'IA.
          </p>
          <ButtonLink to={user ? '/app' : '/register'} size="lg">
            {user ? 'Ouvrir mon espace' : 'Créer mon compte'}
          </ButtonLink>
        </section>
      </main>

      <footer className={styles.footer}>
        <Logo size={24} />
        <p>
          Hublot accompagne votre vie professionnelle, en CDI, en CDD, en stage, en alternance ou en
          freelance.
        </p>
      </footer>
    </div>
  );
}
