/**
 * Les lignes du tableau. Ce qui sépare les deux annonces vient d'abord, face à
 * face ; ce qu'elles ont en commun ensuite, en retrait, dans une seule cellule.
 */
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { useLastAnalysis } from '../../../api/applications';
import type { Application, OfferSkill } from '../../../api/types';
import { AtWork } from '../../../components/AtWork';
import { ScoreLevel } from '../../../components/ScoreLevel';
import { contractTypeLabels, remotePolicyLabels } from '../../../lib/labels';
import { useAutoReading } from '../../ai/autoReadingContext';
import { SkillChips } from '../../skills/SkillChips';
import { useChipSkills } from '../useChipSkills';
import styles from './Comparison.module.css';
import { sameText, skillsKnown, splitSkills } from './comparison';

interface Row {
  label: string;
  /** Une valeur par annonce, ou une seule qui vaut pour les deux. */
  values: ReactNode[];
}

export function ComparisonRows({ first, second }: { first: Application; second: Application }) {
  const toChip = useChipSkills();
  const apart: Row[] = [];
  const common: Row[] = [];

  const scores = [first, second].map((offer) => offer.match_analysis?.score);
  if (scores[0] !== undefined && scores[0] === scores[1])
    common.push({ label: 'Compatibilité', values: [<ScoreLevel key="both" score={scores[0]} />] });
  else
    apart.push({
      label: 'Compatibilité',
      values: [<Score key="first" offer={first} />, <Score key="second" offer={second} />],
    });

  const facts: [label: string, first: string | null, second: string | null][] = [
    ['Salaire', first.salary, second.salary],
    ['Contrat', contractOf(first), contractOf(second)],
    ['Lieu', first.location, second.location],
    ['Télétravail', remoteOf(first), remoteOf(second)],
  ];
  for (const [label, a, b] of facts) {
    if (sameText(a, b)) common.push({ label, values: [a ?? unknown] });
    else apart.push({ label, values: [a ?? unknown, b ?? unknown] });
  }

  if (skillsKnown(first) && skillsKnown(second)) {
    const skills = splitSkills(
      first.match_analysis?.skills ?? [],
      second.match_analysis?.skills ?? [],
    );
    for (const [label, acquired] of [
      ['À développer', false],
      ['Vous les avez', true],
    ] as const) {
      const chips = (list: OfferSkill[]) => {
        const kept = list.map(toChip).filter(({ status }) => (status === 'acquired') === acquired);
        return kept.length > 0 ? <SkillChips key={label} label={label} skills={kept} /> : null;
      };
      const [a, b, both] = [chips(skills.first), chips(skills.second), chips(skills.both)];
      if (a || b) apart.push({ label, values: [a ?? none, b ?? none] });
      if (both) common.push({ label, values: [both] });
    }
  } else {
    apart.push({ label: 'Compétences', values: [skillsLater] });
  }

  return (
    <>
      <tbody>{apart.map(line)}</tbody>
      {common.length > 0 && (
        <tbody className={styles.common}>
          <tr>
            <th scope="rowgroup" colSpan={3}>
              En commun
            </th>
          </tr>
          {common.map(line)}
        </tbody>
      )}
    </>
  );
}

function line({ label, values }: Row) {
  return (
    <tr key={label}>
      <th scope="row">{label}</th>
      {values.map((value, index) => (
        <td key={index} colSpan={values.length === 1 ? 2 : undefined}>
          {value}
        </td>
      ))}
    </tr>
  );
}

const contractOf = ({ contract_type }: Application) =>
  contract_type && contractTypeLabels[contract_type];
const remoteOf = ({ remote_policy }: Application) =>
  remote_policy && remotePolicyLabels[remote_policy];

const quiet = (content: ReactNode) => <span className={styles.quiet}>{content}</span>;
const unknown = quiet('Non renseigné');
const none = quiet('Aucune');
const skillsLater = quiet('Visibles une fois les deux annonces analysées.');

/** Compatibilité, ou ce qui l'empêche encore de s'afficher. */
function Score({ offer }: { offer: Application }) {
  const last = useLastAnalysis(offer.id);
  const { waiting } = useAutoReading();
  if (offer.match_analysis) return <ScoreLevel score={offer.match_analysis.score} size="lg" />;
  if (last?.status === 'pending') return quiet(<AtWork>Hublot AI lit cette annonce…</AtWork>);
  if (waiting.some(({ id }) => id === offer.id)) return quiet('Hublot AI la lira dans un instant.');
  // Sans texte, Hublot n'a rien à lire : la suite dépend de la personne.
  if (!offer.offer_text)
    return quiet(<Link to={`/app/applications/${offer.id}`}>Ajouter le texte de l'annonce</Link>);
  return quiet('Pas encore analysée');
}
