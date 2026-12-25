/**
 * Courbe de progression des scores (SVG fait main) et moyennes par critère.
 * La courbe est doublée d'un tableau masqué pour les lecteurs d'écran.
 */
import type { ProgressInterview } from '../../api/types';
import { formatDate, parseDate } from '../../lib/dates';
import { mockKindLabels } from '../../lib/labels';
import styles from './Interviews.module.css';

const WIDTH = 640;
const HEIGHT = 220;
const PAD = { top: 16, right: 20, bottom: 30, left: 36 };
const shortDate = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short' });

export function ProgressChart({ points }: { points: ProgressInterview[] }) {
  const innerWidth = WIDTH - PAD.left - PAD.right;
  const innerHeight = HEIGHT - PAD.top - PAD.bottom;
  const x = (i: number) =>
    PAD.left + (points.length === 1 ? innerWidth / 2 : (i / (points.length - 1)) * innerWidth);
  const y = (score: number) => PAD.top + (1 - score / 100) * innerHeight;
  const line = points
    .map((p, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)} ${y(p.overall_score).toFixed(1)}`)
    .join('');
  const area = `${line}L${x(points.length - 1).toFixed(1)} ${y(0)}L${x(0).toFixed(1)} ${y(0)}Z`;
  const last = points[points.length - 1];
  const first = points[0];
  const summary =
    first && last
      ? `Scores de ${points.length} entretien${points.length > 1 ? 's' : ''}, de ${first.overall_score} à ${last.overall_score} sur 100.`
      : 'Aucun score.';

  return (
    <figure className={styles.chart}>
      <svg
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        role="img"
        aria-label={summary}
        className={styles.chartSvg}
      >
        {[0, 25, 50, 75, 100].map((tick) => (
          <g key={tick}>
            <line
              x1={PAD.left}
              x2={WIDTH - PAD.right}
              y1={y(tick)}
              y2={y(tick)}
              className={tick === 0 ? styles.axis : styles.grid}
            />
            {tick % 50 === 0 && (
              <text
                x={PAD.left - 8}
                y={y(tick)}
                className={styles.tick}
                textAnchor="end"
                dominantBaseline="middle"
              >
                {tick}
              </text>
            )}
          </g>
        ))}
        {points.length > 1 && <path d={area} className={styles.area} />}
        {points.length > 1 && <path d={line} className={styles.line} />}
        {points.map((p, i) => (
          <circle
            key={p.id}
            cx={x(i)}
            cy={y(p.overall_score)}
            r={i === points.length - 1 ? 6 : 4}
            className={i === points.length - 1 ? styles.lastDot : styles.dot}
          />
        ))}
        {last && (
          <text
            x={x(points.length - 1)}
            y={y(last.overall_score) - 14}
            textAnchor="middle"
            className={styles.lastLabel}
          >
            {last.overall_score}
          </text>
        )}
        {first && (
          <text
            x={x(0)}
            y={HEIGHT - 8}
            textAnchor={points.length === 1 ? 'middle' : 'start'}
            className={styles.tick}
          >
            {shortDate.format(parseDate(first.ended_at))}
          </text>
        )}
        {last && points.length > 1 && (
          <text x={x(points.length - 1)} y={HEIGHT - 8} textAnchor="end" className={styles.tick}>
            {shortDate.format(parseDate(last.ended_at))}
          </text>
        )}
      </svg>
      {/* Un tableau ignore la largeur de `visually-hidden` : son cadre, lui, la tient. */}
      <div className="visually-hidden">
        <table>
          <caption>Scores des entretiens simulés terminés</caption>
          <thead>
            <tr>
              <th scope="col">Date</th>
              <th scope="col">Type</th>
              <th scope="col">Score</th>
            </tr>
          </thead>
          <tbody>
            {points.map((p) => (
              <tr key={p.id}>
                <td>{formatDate(p.ended_at)}</td>
                <td>{mockKindLabels[p.kind]}</td>
                <td>{p.overall_score}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </figure>
  );
}

export function CriteriaBars({
  items,
}: {
  items: { key: string; label: string; value: number; comment?: string }[];
}) {
  return (
    <ul className={styles.criteria}>
      {items.map((item) => (
        <li key={item.key} className={styles.criterion}>
          <div className={styles.criterionHead}>
            <span className={styles.criterionLabel}>{item.label}</span>
            <span className={`${styles.criterionValue} tabular`}>{Math.round(item.value)}</span>
          </div>
          <div className={styles.criterionTrack} aria-hidden="true">
            <span style={{ width: `${Math.max(0, Math.min(100, item.value))}%` }} />
          </div>
          {item.comment && <p className={styles.criterionComment}>{item.comment}</p>}
        </li>
      ))}
    </ul>
  );
}
