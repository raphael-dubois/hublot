/**
 * Panneau des filtres : une ligne par critère et, derrière chaque choix, le
 * nombre de candidatures qu'il montrerait.
 *
 * Seules les lignes qui départagent les candidatures de la personne s'affichent.
 * Avec trois candidatures en CDI, « Contrat » n'apprendrait rien ; avec trois
 * cents, tous les critères sont là.
 */
import { type ReactNode, useState } from 'react';
import { useApplicationFacets } from '../../api/applications';
import type { ApplicationFacets } from '../../api/types';
import { ChipGroup } from '../../design/components/Choices';
import { TextInput } from '../../design/components/Field';
import { Segmented } from '../../design/components/Segmented';
import { ErrorState, LoadingState } from '../../design/components/States';
import { isDay } from '../../lib/dates';
import { FOLLOW_UP_FILTERS, isOneOf } from '../../lib/enums';
import { errorMessage } from '../../lib/errors';
import { followUpFilterLabels } from '../../lib/labels';
import styles from './Filters.module.css';
import {
  type ApplicationFilter,
  CHOICE_NAMES,
  choiceLabel,
  type ChoiceName,
  CHOICES,
  facetQuery,
} from './filters';
import { useDraft } from './useDraft';

const ROW_LABELS: Record<ChoiceName, string> = {
  status: 'Statut',
  contract_type: 'Contrat',
  remote_policy: 'Télétravail',
  source: 'Source',
};

/** Compétences montrées d'emblée, les plus demandées ; les autres se déplient. */
const SKILLS_SHOWN = 10;

/** Seuils proposés, les mêmes que ceux du bilan de la recherche. */
const SCORE_STEPS = ['40', '70'];

interface FilterPanelProps {
  filter: ApplicationFilter;
  onChange: (filter: ApplicationFilter) => void;
}

export function FilterPanel({ filter, onChange }: FilterPanelProps) {
  // Toutes les candidatures disent quels choix existent : rien ne bouge sous la
  // main. Les filtres en cours donnent les nombres.
  const all = useApplicationFacets('');
  const current = useApplicationFacets(facetQuery(filter));

  if (all.isError || current.isError)
    return (
      <ErrorState
        message={errorMessage(all.error ?? current.error)}
        onRetry={() => void Promise.all([all.refetch(), current.refetch()])}
      />
    );
  if (!all.data || !current.data) return <LoadingState label="Chargement des filtres…" />;

  const change = (patch: Partial<ApplicationFilter>) => onChange({ ...filter, ...patch });
  const rows = CHOICE_NAMES.map((name) => ({
    name,
    values: CHOICES[name].filter(
      (value) => countOf(all.data, name, value) > 0 || filter[name].includes(value),
    ),
  })).filter(({ name, values }) => values.length > 1 || filter[name].length > 0);
  const analyzed = all.data.skills.length > 0;
  const sent = CHOICES.status.some(
    (status) => status !== 'wishlist' && countOf(all.data, 'status', status) > 0,
  );

  if (rows.length === 0 && !analyzed && !sent)
    return (
      <p className={styles.quiet}>
        Les filtres utiles apparaîtront ici avec vos prochaines candidatures.
      </p>
    );

  return (
    <div className={styles.rows}>
      {rows.map(({ name, values }) => (
        <Row key={name} label={ROW_LABELS[name]}>
          <ChipGroup
            legend={ROW_LABELS[name]}
            hideLegend
            size="sm"
            values={filter[name]}
            onChange={(chosen) => change({ [name]: chosen })}
            options={values.map((value) =>
              option(
                value,
                choiceLabel(name, value),
                countOf(current.data, name, value),
                filter[name],
              ),
            )}
          />
        </Row>
      ))}
      {(analyzed || filter.skill.length > 0) && (
        <SkillRow
          skills={current.data.skills}
          chosen={filter.skill}
          onChange={(skill) => change({ skill })}
        />
      )}
      {(analyzed || filter.min_score !== null) && (
        <Row label="Compatibilité">
          <Segmented
            label="Compatibilité minimale"
            size="sm"
            name="filter-score"
            value={String(filter.min_score ?? '')}
            onChange={(score) => change({ min_score: score ? Number(score) : null })}
            options={[
              { value: '', label: 'Toutes' },
              ...SCORE_STEPS.map((step) => ({ value: step, label: `${step} et plus` })),
            ]}
          />
        </Row>
      )}
      {(sent || filter.follow_up) && (
        <Row label="Relance">
          <Segmented
            label="Relance"
            size="sm"
            name="filter-follow-up"
            value={filter.follow_up ?? ''}
            onChange={(value) =>
              change({ follow_up: isOneOf(FOLLOW_UP_FILTERS, value) ? value : null })
            }
            options={[
              { value: '', label: 'Toutes' },
              ...FOLLOW_UP_FILTERS.map((value) => ({ value, label: followUpFilterLabels[value] })),
            ]}
          />
        </Row>
      )}
      {(sent || filter.applied_from || filter.applied_to) && (
        <Row label="Envoi">
          <div className={styles.dates}>
            <DateField
              label="du"
              value={filter.applied_from}
              onChange={(applied_from) => change({ applied_from })}
            />
            <DateField
              label="au"
              value={filter.applied_to}
              onChange={(applied_to) => change({ applied_to })}
            />
          </div>
        </Row>
      )}
    </div>
  );
}

function countOf(facets: ApplicationFacets, name: ChoiceName, value: string): number {
  return (facets[name] as Record<string, number>)[value] ?? 0;
}

/** Puce d'un choix. Sans candidature derrière, elle ne se coche plus. */
function option(value: string, label: string, count: number, chosen: string[]) {
  return {
    value,
    label: (
      <>
        {label} <span className={`${styles.choiceCount} tabular`}>{count}</span>
      </>
    ),
    disabled: count === 0 && !chosen.includes(value),
  };
}

/** Ligne du panneau. Le groupe de choix porte lui-même sa légende, lue à part. */
function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className={styles.row}>
      <span className={styles.rowLabel} aria-hidden="true">
        {label}
      </span>
      <div>{children}</div>
    </div>
  );
}

function SkillRow({
  skills,
  chosen,
  onChange,
}: {
  skills: ApplicationFacets['skills'];
  chosen: string[];
  onChange: (skills: string[]) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  // Une compétence choisie dont aucune annonce ne parle avec les autres filtres.
  const lost = chosen
    .filter((key) => !skills.some((skill) => skill.key === key))
    .map((key) => ({ key, name: key, count: 0 }));
  const list = [...skills, ...lost];
  const shown = list.filter(
    (skill, i) => expanded || i < SKILLS_SHOWN || chosen.includes(skill.key),
  );
  const hidden = list.length - shown.length;
  return (
    <Row label="Compétences">
      <ChipGroup
        legend="Compétences demandées"
        hideLegend
        size="sm"
        values={chosen}
        onChange={onChange}
        options={shown.map((skill) => option(skill.key, skill.name, skill.count, chosen))}
      >
        {(hidden > 0 || expanded) && (
          <button
            type="button"
            className={styles.linkButton}
            aria-expanded={expanded}
            onClick={() => setExpanded(!expanded)}
          >
            {expanded ? 'Moins de compétences' : `${hidden} de plus`}
          </button>
        )}
      </ChipGroup>
    </Row>
  );
}

function DateField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string | null;
  onChange: (value: string | null) => void;
}) {
  const [draft, setDraft] = useDraft(value ?? '');
  return (
    <label className={styles.date}>
      <span className="visually-hidden">Envoi, </span>
      {label}
      <TextInput
        type="date"
        value={draft}
        onChange={(event) => {
          const day = event.target.value;
          setDraft(day);
          // Pendant la frappe de l'année, le navigateur donne « 0002 », « 0020 »…
          if (day === '') onChange(null);
          else if (isDay(day) && day >= '1970') onChange(day);
        }}
      />
    </label>
  );
}
