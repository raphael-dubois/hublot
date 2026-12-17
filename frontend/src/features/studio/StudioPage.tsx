/**
 * Le Studio : atelier interne, présent seulement en développement (ou avec
 * `VITE_STUDIO=true` pour une prévisualisation), jamais dans le build de
 * production. On y compare le logo, l'orbe et leurs variantes, état par état.
 *
 * `/studio?solo=1` n'affiche que l'orbe, pour les enregistrements vidéo.
 */
import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { LogoMark } from '../../components/Logo';
import { useDocumentTitle } from '../../lib/useDocumentTitle';
import { OrbStage } from './OrbStage';
import { STUDIO_SECTIONS } from './sections';
import styles from './Studio.module.css';
import { StudioSection } from './StudioSection';
import { readStudioParams } from './studioParams';
import { useOrbTour } from './useOrbTour';
import { useStudioLevel } from './useStudioLevel';

function SoloOrb() {
  const [searchParams] = useSearchParams();
  const [params] = useState(() => readStudioParams(searchParams));
  const state = useOrbTour(params.tour, params.state);
  const getLevel = useStudioLevel(params.voice || params.tour, params.level);
  return (
    <main className={styles.solo} data-surface={params.tone}>
      <OrbStage
        state={state}
        variant={params.variant}
        tone={params.tone}
        size={params.size}
        getLevel={getLevel}
        solo
      />
    </main>
  );
}

export function StudioPage() {
  useDocumentTitle('Studio');
  const [searchParams] = useSearchParams();
  if (searchParams.get('solo') === '1') return <SoloOrb />;

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <div className={styles.title}>
          <LogoMark size={32} />
          <h1>Studio</h1>
        </div>
        <p>
          Atelier interne, présent seulement en développement : le logo, l'orbe et ses variantes,
          état par état.
        </p>
        <nav aria-label="Sections du Studio">
          <ul className={styles.toc}>
            {STUDIO_SECTIONS.map((section) => (
              <li key={section.id}>
                <a href={`#${section.id}`}>{section.title}</a>
              </li>
            ))}
          </ul>
        </nav>
      </header>
      <main className={styles.main}>
        {STUDIO_SECTIONS.map(({ id, title, Component }) => (
          <StudioSection key={id} id={id} title={title}>
            <Component />
          </StudioSection>
        ))}
      </main>
    </div>
  );
}
