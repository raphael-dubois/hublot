/**
 * Les conseils de Hublot : cinq certifications au plus, de la plus utile à la
 * moins utile, chacune avec sa raison et trois gestes.
 */
import { useEffect, useId, useRef } from 'react';
import { Link } from 'react-router';
import { useAiSettings } from '../../api/ai';
import { type CertificationChoice, useRecommendCertifications } from '../../api/certifications';
import { useSkills } from '../../api/skills';
import type { CertificationsOverview, UserCertification } from '../../api/types';
import { AiErrorNotice } from '../../components/AiErrorNotice';
import { AiKeyStatus } from '../../components/AiKeyStatus';
import { Button } from '../../design/components/Button';
import { SparkIcon } from '../../design/components/icons';
import { LoadingState } from '../../design/components/States';
import { certificationGroupLabels } from '../../lib/labels';
import { frenchSpacing } from '../../lib/typography';
import { useCertificationChoices } from './certificationChoices';
import { CertificationSource } from './CertificationDetails';
import styles from './Certifications.module.css';

const CHOICES: readonly { status: CertificationChoice; label: string }[] = [
  { status: 'planned', label: 'Je la prévois' },
  { status: 'passed', label: "Je l'ai déjà" },
  { status: 'dismissed', label: 'Écarter' },
];

export function CertificationAdvice({ overview }: { overview: CertificationsOverview }) {
  const titleId = useId();
  const title = useRef<HTMLHeadingElement>(null);
  const recommend = useRecommendCertifications();
  const { choose, forget, pendingId } = useCertificationChoices();
  const { data: ai } = useAiSettings();
  const { data: skills } = useSkills();
  const { mutate: advise } = recommend;

  // Les conseils périmés se refont seuls, une fois les annonces lues : ce sont
  // elles qui disent quoi prouver. Une seule fois par visite, même après un échec.
  const automatic = ai !== undefined && ai.auto_analysis && (ai.has_own_key || ai.mock_mode);
  const isDue = overview.outdated && automatic && skills?.offers_todo === 0;
  const advised = useRef(false);
  useEffect(() => {
    if (!isDue || advised.current) return;
    advised.current = true;
    advise();
  }, [isDue, advise]);
  const isSearching = recommend.isPending || (isDue && recommend.isIdle);
  // Sans poste ni compétence, le serveur n'a rien à étudier.
  const isUnknown = recommend.data?.outdated && skills?.total === 0;

  const having = (status: UserCertification['status']) =>
    overview.items.filter((item) => item.status === status);
  const advice = having('suggested');
  const dismissed = having('dismissed');

  // La certification quitte la liste avec le bouton qui avait le focus.
  const decide = async (id: string, status: CertificationChoice) => {
    if (await choose(id, status)) title.current?.focus();
  };

  return (
    <section aria-labelledby={titleId} className={styles.advice}>
      <div className={styles.groupHead}>
        <h3 id={titleId} ref={title} tabIndex={-1} className={styles.groupTitle}>
          {certificationGroupLabels.suggested}
        </h3>
        {advice.length > 0 && !isSearching && (
          <Button variant="ghost" size="sm" icon={<SparkIcon />} onClick={() => advise()}>
            Actualiser
          </Button>
        )}
      </div>

      {isSearching && (
        <LoadingState label="Hublot AI cherche des certifications utiles à votre profil…" />
      )}
      {recommend.isError && <AiErrorNotice error={recommend.error} onRetry={() => advise()} />}
      {overview.outdated && advice.length > 0 && !isSearching && (
        <p className={styles.quiet}>Ces conseils ne sont plus à jour.</p>
      )}

      {advice.length > 0 && (
        <ol className={styles.adviceList}>
          {advice.map((item) => (
            <Advice
              key={item.certification.id}
              item={item}
              busy={pendingId === item.certification.id}
              onChoose={(status) => void decide(item.certification.id, status)}
            />
          ))}
        </ol>
      )}

      {advice.length === 0 && !isSearching && !recommend.isError && (
        <div className={styles.empty}>
          {!overview.outdated && (
            <p>
              Rien d'autre à conseiller pour l'instant. Une nouvelle annonce ou une compétence à
              développer peut tout changer.
            </p>
          )}
          {overview.outdated && isUnknown && (
            <p>
              Hublot AI ne connaît pas encore votre cap. Indiquez le poste visé dans{' '}
              <Link to="/app/settings?section=profile">votre profil</Link>.
            </p>
          )}
          {overview.outdated && !isUnknown && (
            <p>Cinq au plus, choisies pour vos compétences à développer et le poste visé.</p>
          )}
          <Button variant="secondary" icon={<SparkIcon />} onClick={() => advise()}>
            {overview.outdated ? 'Me conseiller' : 'Chercher encore'}
          </Button>
          <AiKeyStatus />
        </div>
      )}

      {dismissed.length > 0 && (
        <details className={styles.dismissed}>
          <summary>
            {dismissed.length > 1
              ? `${dismissed.length} certifications écartées`
              : 'Une certification écartée'}
          </summary>
          <ul>
            {dismissed.map(({ certification }) => (
              <li key={certification.id}>
                <span>{certification.title}</span>
                <Button
                  variant="ghost"
                  size="sm"
                  loading={pendingId === certification.id}
                  onClick={() => void forget(certification.id)}
                >
                  Ne plus écarter
                  <span className="visually-hidden"> : {certification.title}</span>
                </Button>
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}

function Advice({
  item: { certification, reason, skills },
  busy,
  onChoose,
}: {
  item: UserCertification;
  busy: boolean;
  onChoose: (status: CertificationChoice) => void;
}) {
  return (
    <li>
      <h4 className={styles.name}>{certification.title}</h4>
      <CertificationSource certification={certification} />
      {reason && <p className={styles.reason}>{frenchSpacing(reason)}</p>}
      {skills.length > 0 && (
        <ul className={styles.skills} aria-label="Compétences prouvées">
          {skills.map((skill) => (
            <li key={skill}>{skill}</li>
          ))}
        </ul>
      )}
      <div className={styles.actions}>
        {CHOICES.map(({ status, label }) => (
          <Button
            key={status}
            variant={status === 'planned' ? 'secondary' : 'ghost'}
            size="sm"
            disabled={busy}
            onClick={() => onChoose(status)}
          >
            {label}
            <span className="visually-hidden"> : {certification.title}</span>
          </Button>
        ))}
      </div>
    </li>
  );
}
