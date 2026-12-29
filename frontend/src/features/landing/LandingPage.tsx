/**
 * Page d'accueil publique (`/`), « La ligne » : un seul trait part du titre, dessine
 * les sept étapes d'un parcours, de l'annonce repérée à la négociation de salaire,
 * et finit autour du bouton (voir `line/JourneyLine`).
 *
 * Les textes se suffisent à eux-mêmes : la ligne est décorative.
 */
import { useRef } from 'react';
import { Link } from 'react-router';
import { useMe } from '../../api/auth';
import { Logo } from '../../components/Logo';
import { ButtonLink } from '../../design/components/Button';
import { useDocumentTitle } from '../../lib/useDocumentTitle';
import styles from './LandingPage.module.css';
import type { DrawingName } from './line/drawings';
import { JourneyLine } from './line/JourneyLine';

interface Step {
  drawing: DrawingName;
  title: string;
  text: string;
}

const STEPS: readonly Step[] = [
  {
    drawing: 'offer',
    title: 'Une annonce vous plaît.',
    text: 'Collez-la. Hublot la lit, la compare à votre profil et vous dit ce qui vous manque.',
  },
  {
    drawing: 'application',
    title: 'Vous envoyez votre candidature.',
    text: 'Hublot écrit la lettre avec vous, garde la trace de chaque réponse et vous rappelle vos relances.',
  },
  {
    drawing: 'practice',
    title: 'Vous répétez à voix haute.',
    text: 'Un recruteur IA vous questionne, vous relance et vous note, critère par critère.',
  },
  {
    drawing: 'interview',
    title: "Vous passez l'entretien.",
    text: "Notez ce qu'on vous a demandé : la prochaine répétition en tiendra compte.",
  },
  {
    drawing: 'skills',
    title: 'Vous apprenez ce qui manquait.',
    text: 'Les compétences que vos annonces demandent, et un plan, étape par étape.',
  },
  {
    drawing: 'journal',
    title: 'Vous êtes en poste, et ça continue.',
    text: "Le journal de bord garde vos réussites. Une note privée n'est jamais envoyée à l'IA.",
  },
  {
    drawing: 'raise',
    title: 'Vous demandez ce que vous valez.',
    text: "Vos réussites sont prêtes, pour l'entretien annuel ou une négociation de salaire.",
  },
];

const DRAWINGS = STEPS.map((step) => step.drawing);

export function LandingPage() {
  useDocumentTitle(null);
  const { data: user } = useMe();
  const pageRef = useRef<HTMLDivElement>(null);
  const detoursRef = useRef<HTMLDivElement>(null);
  const stepsRef = useRef<(HTMLElement | null)[]>([]);
  const goalRef = useRef<HTMLSpanElement>(null);

  const start = (
    <ButtonLink to={user ? '/app' : '/register'} size="lg">
      {user ? 'Ouvrir mon espace' : 'Créer mon compte'}
    </ButtonLink>
  );
  const signIn = !user && (
    <Link to="/login" className={styles.quietLink}>
      J'ai déjà un compte
    </Link>
  );

  return (
    <div className={styles.page} ref={pageRef}>
      <a className="skip-link" href="#contenu">
        Aller au contenu
      </a>
      <JourneyLine
        pageRef={pageRef}
        detoursRef={detoursRef}
        stepsRef={stepsRef}
        goalRef={goalRef}
        drawings={DRAWINGS}
      />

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
              Votre parcours n'est pas une ligne droite.
            </h1>
            <p className={styles.lead}>
              Hublot le suit avec vous : l'annonce, la candidature, l'entretien, le poste, et ce qui
              vient après.
            </p>
            <div className={styles.actions}>
              {start}
              {signIn}
            </div>
          </div>
          <div className={styles.detours} ref={detoursRef} />
        </section>

        <ol className={styles.steps} aria-label="Votre parcours avec Hublot">
          {STEPS.map(({ drawing, title, text }, index) => (
            <li key={drawing} className={styles.step} data-step={drawing}>
              <div
                className={styles.drawing}
                ref={(element) => {
                  stepsRef.current[index] = element;
                }}
              />
              <div className={styles.stepText}>
                <h2 className={styles.stepTitle}>{title}</h2>
                <p>{text}</p>
              </div>
            </li>
          ))}
        </ol>

        <section className={styles.closing} aria-labelledby="closing-title">
          <h2 id="closing-title" className={styles.closingTitle}>
            Et maintenant, la suite.
          </h2>
          <span className={styles.goal} ref={goalRef}>
            {start}
          </span>
          {!user && (
            <p>
              L'inscription est gratuite. L'IA passe par votre propre clé Gemini, gratuite chez
              Google, et Hublot vous guide pour la créer.
            </p>
          )}
          {signIn}
        </section>
      </main>

      <footer className={styles.footer}>
        <p>Hublot vous accompagne en CDI, en CDD, en stage, en alternance ou en freelance.</p>
      </footer>
    </div>
  );
}
