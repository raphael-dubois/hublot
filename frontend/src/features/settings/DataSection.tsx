/**
 * Section « Données » des paramètres : fichier Excel à montrer à un conseiller,
 * export JSON de toutes les données (RGPD), et suppression définitive du compte
 * après saisie de « SUPPRIMER ».
 */
import { useId, useState } from 'react';
import { useNavigate } from 'react-router';
import { useDeleteAccount, useExportAccount } from '../../api/account';
import { Button } from '../../design/components/Button';
import { Field, FormAlert, TextInput } from '../../design/components/Field';
import { InfoTip } from '../../design/components/InfoTip';
import { useModalDialog } from '../../design/components/useModalDialog';
import { useToast } from '../../design/components/toastContext';
import { errorMessage } from '../../lib/errors';
import { saveFile } from '../../platform';
import { ExcelExportButton } from '../skills/ExcelExportButton';
import styles from './Settings.module.css';

const CONFIRMATION = 'SUPPRIMER';

export function DataSection() {
  const exportAccount = useExportAccount();
  const toast = useToast();
  const [deleting, setDeleting] = useState(false);

  return (
    <div className={styles.stack}>
      <section className={styles.subForm} aria-labelledby="data-excel-title">
        <div className={styles.subTitleRow}>
          <h3 id="data-excel-title" className={styles.subTitle}>
            Exporter pour un conseiller
          </h3>
          <InfoTip label="Le fichier Excel">
            Il s'ouvre avec Excel, LibreOffice ou Google Sheets. Vos notes n'y sont pas, ni les
            réalisations tirées d'une note devenue privée, ni ce que vous avez écarté.
          </InfoTip>
        </div>
        <p>Un fichier Excel : compétences, réalisations, certifications et candidatures.</p>
        <div>
          <ExcelExportButton variant="secondary" />
        </div>
      </section>

      <section className={styles.subForm} aria-labelledby="data-export-title">
        <h3 id="data-export-title" className={styles.subTitle}>
          Exporter toutes mes données
        </h3>
        <p>
          Un fichier JSON avec tout votre compte, journal et entretiens compris. Il ne contient ni
          mot de passe ni clé d'IA.
        </p>
        <div>
          <Button
            variant="secondary"
            loading={exportAccount.isPending}
            onClick={() =>
              exportAccount.mutate(undefined, {
                onSuccess: ({ blob, filename }) => {
                  saveFile(blob, filename);
                  toast.success('Export téléchargé.');
                },
                onError: (error) => toast.error(errorMessage(error)),
              })
            }
          >
            Télécharger mes données
          </Button>
        </div>
      </section>

      <section className={`${styles.subForm} ${styles.danger}`} aria-labelledby="data-delete-title">
        <h3 id="data-delete-title" className={styles.subTitle}>
          Supprimer mon compte
        </h3>
        <p>
          Toutes vos données sont effacées définitivement : profil, candidatures, journal, mémoire
          de carrière et entretiens. Cette action est irréversible.
        </p>
        <div>
          <Button variant="danger" onClick={() => setDeleting(true)}>
            Supprimer mon compte
          </Button>
        </div>
      </section>

      <DeleteAccountDialog open={deleting} onClose={() => setDeleting(false)} />
    </div>
  );
}

export function DeleteAccountDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const ref = useModalDialog(open);
  const titleId = useId();
  return (
    <dialog
      ref={ref}
      className={styles.dialog}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      {open && <DeleteAccountForm titleId={titleId} onClose={onClose} />}
    </dialog>
  );
}

function DeleteAccountForm({ titleId, onClose }: { titleId: string; onClose: () => void }) {
  const remove = useDeleteAccount();
  const navigate = useNavigate();
  const toast = useToast();
  const [typed, setTyped] = useState('');
  const [error, setError] = useState<string | null>(null);
  const confirmed = typed.trim() === CONFIRMATION;

  return (
    <form
      className={styles.dialogContent}
      onSubmit={(event) => {
        event.preventDefault();
        if (!confirmed) return;
        setError(null);
        remove.mutate(undefined, {
          onSuccess: () => {
            toast.success('Compte supprimé. Toutes vos données ont été effacées.');
            void navigate('/', { replace: true });
          },
          onError: (e) => setError(errorMessage(e)),
        });
      }}
    >
      <h2 id={titleId} className={styles.dialogTitle}>
        Supprimer définitivement votre compte ?
      </h2>
      <p>Pour confirmer, saisissez {CONFIRMATION} en majuscules.</p>
      <FormAlert>{error}</FormAlert>
      <Field label="Confirmation">
        {(c) => (
          <TextInput
            {...c}
            value={typed}
            onChange={(event) => setTyped(event.target.value)}
            autoComplete="off"
            spellCheck={false}
            autoFocus
          />
        )}
      </Field>
      <div className={styles.dialogActions}>
        <Button variant="secondary" onClick={onClose}>
          Annuler
        </Button>
        <Button type="submit" variant="danger" disabled={!confirmed} loading={remove.isPending}>
          Supprimer mon compte
        </Button>
      </div>
    </form>
  );
}
