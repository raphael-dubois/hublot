/**
 * Détail d'une candidature (`/app/applications/:id`) : l'analyse IA de
 * l'offre, les messages à envoyer, l'offre elle-même, le suivi, les notes et les
 * entretiens réels liés, et le raccourci « M'entraîner pour cette offre ».
 */
import { useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import { useAgentWords } from '../../api/agents';
import { useApplication, useDeleteApplication, useUpdateApplication } from '../../api/applications';
import { isApiError } from '../../api/client';
import { useRealInterviews } from '../../api/interviews';
import { useNotes } from '../../api/notes';
import type { ApplicationStatus, Note, RealInterview } from '../../api/types';
import { Button, ButtonLink } from '../../design/components/Button';
import { ConfirmDialog } from '../../design/components/ConfirmDialog';
import { Field, Select } from '../../design/components/Field';
import {
  ArrowLeftIcon,
  CompareIcon,
  ExternalIcon,
  LockIcon,
  MicIcon,
  PencilIcon,
  PlusIcon,
  TrashIcon,
} from '../../design/components/icons';
import { PageHeader } from '../../design/components/PageHeader';
import { EmptyState, ErrorState, LoadingState } from '../../design/components/States';
import { errorMessage } from '../../lib/errors';
import { useToast } from '../../design/components/toastContext';
import { formatDate } from '../../lib/dates';
import { APPLICATION_STATUSES } from '../../lib/enums';
import {
  applicationSourceLabels,
  applicationStatusLabels,
  contractTypeLabels,
  noteKindLabels,
  remotePolicyLabels,
} from '../../lib/labels';
import { useDocumentTitle } from '../../lib/useDocumentTitle';
import { LeftWords } from '../agents/LeftWords';
import { wordsOnApplication } from '../agents/words';
import { RealInterviewList } from '../interviews/InterviewsPage';
import { RealInterviewDrawer } from '../interviews/RealInterviewDrawer';
import { NoteEditorDrawer } from '../journal/NoteEditorDrawer';
import { ApplicationFormDrawer } from './ApplicationFormDrawer';
import { statusSideEffects } from './applicationForm';
import styles from './Applications.module.css';
import { Messages } from './messages/Messages';
import { OfferAnalysis } from './OfferAnalysis';

export function ApplicationDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  // Retour à la liste avec les filtres qu'elle avait.
  const { state } = useLocation() as { state: { search?: string } | null };
  const list = `/app/applications${state?.search ?? ''}`;
  const application = useApplication(id);
  const notes = useNotes({ application_id: id });
  const agentWords = useAgentWords();
  const realInterviews = useRealInterviews(id ?? null, { forApplication: true });
  const [realDrawer, setRealDrawer] = useState<{ interview: RealInterview | null } | null>(null);
  const update = useUpdateApplication();
  const remove = useDeleteApplication();
  const toast = useToast();
  const [editing, setEditing] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [noteDrawer, setNoteDrawer] = useState<{ note: Note | null } | null>(null);
  useDocumentTitle(
    application.data ? `${application.data.company}, ${application.data.job_title}` : 'Candidature',
  );

  const back = (
    <Link to={list} className={styles.back}>
      <ArrowLeftIcon size={16} />
      Candidatures
    </Link>
  );

  if (application.isPending) return <LoadingState label="Chargement de la candidature…" />;
  if (application.isError) {
    return (
      <>
        <div className={styles.backRow}>{back}</div>
        {isApiError(application.error, 'NOT_FOUND') ? (
          <EmptyState title="Cette candidature est introuvable." hour="dusk">
            Elle a peut-être été supprimée. Retrouvez les autres dans{' '}
            <Link to="/app/applications">vos candidatures</Link>.
          </EmptyState>
        ) : (
          <ErrorState
            message={errorMessage(application.error)}
            onRetry={() => void application.refetch()}
          />
        )}
      </>
    );
  }

  const app = application.data;
  const changeStatus = (status: ApplicationStatus) =>
    update.mutate(
      { id: app.id, patch: { status, ...statusSideEffects(app, status) } },
      {
        onSuccess: () => toast.success(`Statut mis à jour : ${applicationStatusLabels[status]}.`),
        onError: (error) => toast.error(errorMessage(error)),
      },
    );

  const facts: [string, string | null][] = [
    ['Contrat', app.contract_type ? contractTypeLabels[app.contract_type] : null],
    ['Lieu', app.location],
    ['Télétravail', app.remote_policy ? remotePolicyLabels[app.remote_policy] : null],
    ['Salaire', app.salary],
    ['Source', app.source ? applicationSourceLabels[app.source] : null],
    ['Candidature envoyée le', app.applied_at ? formatDate(app.applied_at) : null],
    ['Relance prévue le', app.follow_up_at ? formatDate(app.follow_up_at) : null],
    ['Ajoutée le', formatDate(app.created_at)],
  ];

  return (
    <>
      <PageHeader
        back={back}
        title={app.company}
        description={app.job_title}
        actions={
          <>
            <ButtonLink to={`/app/interviews?application=${app.id}`} icon={<MicIcon />}>
              M'entraîner pour cette offre
            </ButtonLink>
            <Button variant="secondary" icon={<PencilIcon />} onClick={() => setEditing(true)}>
              Modifier
            </Button>
            <ButtonLink
              variant="ghost"
              icon={<CompareIcon />}
              to={`/app/applications/compare?first=${app.id}`}
              state={state}
            >
              Comparer
            </ButtonLink>
            <Button variant="ghost" icon={<TrashIcon />} onClick={() => setConfirmDelete(true)}>
              Supprimer
            </Button>
          </>
        }
      />

      <div className={styles.detail}>
        <div className={styles.detailMain}>
          <LeftWords words={wordsOnApplication(agentWords.data?.items ?? [], app.id)} />
          <OfferAnalysis application={app} />
          <Messages application={app} />

          <section className={styles.section} aria-labelledby="offer-title">
            <h2 id="offer-title" className={styles.sectionTitle}>
              L'offre
            </h2>
            {app.offer_url && (
              <p>
                <a
                  href={app.offer_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={styles.external}
                >
                  Voir l'annonce en ligne
                  <ExternalIcon size={16} />
                  <span className="visually-hidden"> (nouvel onglet)</span>
                </a>
              </p>
            )}
            {app.offer_text ? (
              <div className={styles.offerText}>{app.offer_text}</div>
            ) : (
              <p className={styles.quiet}>
                Collez le texte de l'annonce pour garder l'offre sous la main et permettre son
                analyse.{' '}
                <button
                  type="button"
                  className={styles.linkButton}
                  onClick={() => setEditing(true)}
                >
                  Ajouter le texte de l'offre
                </button>
              </p>
            )}
          </section>

          <section className={styles.section} aria-labelledby="notes-title">
            <div className={styles.sectionHead}>
              <h2 id="notes-title" className={styles.sectionTitle}>
                Notes liées
              </h2>
              <Button
                variant="secondary"
                size="sm"
                icon={<PlusIcon />}
                onClick={() => setNoteDrawer({ note: null })}
              >
                Ajouter une note
              </Button>
            </div>
            {notes.isPending && <LoadingState />}
            {notes.isError && (
              <ErrorState
                message={errorMessage(notes.error)}
                onRetry={() => void notes.refetch()}
              />
            )}
            {notes.isSuccess && notes.data.items.length === 0 && (
              <p className={styles.quiet}>
                Aucune note pour cette candidature : préparation, questions à poser, ressenti…
              </p>
            )}
            {notes.isSuccess && notes.data.items.length > 0 && (
              <ul className={styles.noteList}>
                {notes.data.items.map((note) => (
                  <li key={note.id}>
                    <button
                      type="button"
                      className={styles.noteItem}
                      onClick={() => setNoteDrawer({ note })}
                    >
                      <span className={styles.noteTitle}>
                        {note.title}
                        {note.is_private && <LockIcon size={14} aria-label="Note privée" />}
                      </span>
                      <span className={styles.quiet}>
                        {noteKindLabels[note.kind]}, modifiée le {formatDate(note.updated_at)}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
          <section className={styles.section} aria-labelledby="real-interviews-title">
            <div className={styles.sectionHead}>
              <h2 id="real-interviews-title" className={styles.sectionTitle}>
                Entretiens réels
              </h2>
              <Button
                variant="secondary"
                size="sm"
                icon={<PlusIcon />}
                onClick={() => setRealDrawer({ interview: null })}
              >
                Déclarer un entretien
              </Button>
            </div>
            {realInterviews.isPending && <LoadingState />}
            {realInterviews.isError && (
              <ErrorState
                message={errorMessage(realInterviews.error)}
                onRetry={() => void realInterviews.refetch()}
              />
            )}
            {realInterviews.isSuccess && realInterviews.data.items.length === 0 && (
              <p className={styles.quiet}>
                Aucun entretien déclaré. Notez chaque tour : vos simulations viseront le suivant.
              </p>
            )}
            {realInterviews.isSuccess && realInterviews.data.items.length > 0 && (
              <RealInterviewList
                items={realInterviews.data.items}
                onEdit={(interview) => setRealDrawer({ interview })}
              />
            )}
          </section>
        </div>

        <aside className={styles.detailAside} aria-label="Suivi de la candidature">
          <Field label="Statut">
            {(c) => (
              <Select
                {...c}
                value={app.status}
                onChange={(event) => changeStatus(event.target.value as ApplicationStatus)}
              >
                {APPLICATION_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {applicationStatusLabels[s]}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <dl className={styles.facts}>
            {facts.map(([label, value]) => (
              <div key={label} className={styles.fact}>
                <dt>{label}</dt>
                <dd>{value ?? <span className={styles.quiet}>Non renseigné</span>}</dd>
              </div>
            ))}
          </dl>
          {app.notes && (
            <div className={styles.freeNotes}>
              <h2 className={styles.asideTitle}>Notes</h2>
              <p>{app.notes}</p>
            </div>
          )}
        </aside>
      </div>

      <ApplicationFormDrawer open={editing} onClose={() => setEditing(false)} application={app} />
      <RealInterviewDrawer
        open={realDrawer !== null}
        interview={realDrawer?.interview ?? null}
        applicationId={app.id}
        onClose={() => setRealDrawer(null)}
      />
      <NoteEditorDrawer
        open={noteDrawer !== null}
        note={noteDrawer?.note ?? null}
        defaults={{ kind: 'application', application_id: app.id }}
        onClose={() => setNoteDrawer(null)}
      />
      <ConfirmDialog
        open={confirmDelete}
        title="Supprimer cette candidature ?"
        confirmLabel="Supprimer la candidature"
        loading={remove.isPending}
        onCancel={() => setConfirmDelete(false)}
        onConfirm={() =>
          remove.mutate(app.id, {
            onSuccess: () => {
              toast.success(`Candidature ${app.company} supprimée.`);
              void navigate(list, { replace: true });
            },
            onError: (error) => toast.error(errorMessage(error)),
          })
        }
      >
        Les notes et les entretiens liés sont conservés, mais ils ne seront plus rattachés à cette
        candidature.
      </ConfirmDialog>
    </>
  );
}
