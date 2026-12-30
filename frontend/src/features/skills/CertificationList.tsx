/**
 * Les certifications de la personne : celles qu'elle prévoit, et celles qu'elle
 * a. Hublot tient compte des secondes quand il lit une annonce.
 */
import { useId, useRef } from 'react';
import type { UserCertification } from '../../api/types';
import { Button } from '../../design/components/Button';
import { CheckIcon, PlusIcon } from '../../design/components/icons';
import { certificationGroupLabels } from '../../lib/labels';
import { useCertificationChoices } from './certificationChoices';
import { CertificationSource, RegistryNote } from './CertificationDetails';
import styles from './Certifications.module.css';

interface CertificationListProps {
  items: UserCertification[];
  onAdd: () => void;
}

export function CertificationList({ items, onAdd }: CertificationListProps) {
  const planned = items.filter(({ status }) => status === 'planned');
  const passed = items.filter(({ status }) => status === 'passed');
  return (
    <section aria-label="Vos certifications" className={styles.mine}>
      {planned.length > 0 && <Group status="planned" items={planned} />}
      {passed.length > 0 && <Group status="passed" items={passed} />}
      {planned.length + passed.length === 0 && (
        <p>Vous en avez déjà ? Ajoutez-les : Hublot AI en tiendra compte.</p>
      )}
      <Button variant="secondary" size="sm" icon={<PlusIcon />} onClick={onAdd}>
        Ajouter une certification
      </Button>
    </section>
  );
}

function Group({ status, items }: { status: 'planned' | 'passed'; items: UserCertification[] }) {
  const titleId = useId();
  const title = useRef<HTMLHeadingElement>(null);
  const { choose, forget, pendingId } = useCertificationChoices();

  // La certification quitte le groupe avec le bouton qui avait le focus.
  const leave = async (action: Promise<boolean>) => {
    if (await action) title.current?.focus();
  };

  return (
    <section aria-labelledby={titleId}>
      <h3 id={titleId} ref={title} tabIndex={-1} className={styles.groupTitle}>
        {certificationGroupLabels[status]}
      </h3>
      <ul className={styles.mineList}>
        {items.map(({ certification }) => (
          <li key={certification.id} data-status={status}>
            {status === 'passed' && <CheckIcon size={18} />}
            <div>
              <p className={styles.name}>{certification.title}</p>
              <CertificationSource certification={certification} />
              {status === 'planned' && <RegistryNote certification={certification} />}
              <div className={styles.actions}>
                {status === 'planned' && (
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={pendingId === certification.id}
                    onClick={() => void leave(choose(certification.id, 'passed'))}
                  >
                    Je l'ai obtenue
                    <span className="visually-hidden"> : {certification.title}</span>
                  </Button>
                )}
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={pendingId === certification.id}
                  onClick={() => void leave(forget(certification.id))}
                >
                  Retirer
                  <span className="visually-hidden"> : {certification.title}</span>
                </Button>
              </div>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
