/**
 * Où chercher : une commune et une distance, ou un texte libre (« Bretagne »,
 * « télétravail »). Le champ change tout le lieu d'un coup : son texte, la commune et la
 * distance vont ensemble. Hublot dit ce qu'il a compris sur la ligne du libellé : le
 * département de la commune, ou « texte libre ».
 */
import { useEffect, useEffectEvent, useId, useState } from 'react';
import { useTowns } from '../../api/towns';
import type { JobCriteria, Town } from '../../api/types';
import { Field, Select } from '../../design/components/Field';
import { InfoTip } from '../../design/components/InfoTip';
import { DEFAULT_RADIUS_KM, RADII_KM } from '../../lib/enums';
import { radiusLabel } from '../../lib/labels';
import { plainTownName } from '../../lib/townName';
import styles from './Offers.module.css';
import { TownInput } from './TownInput';

export type SearchPlace = Pick<JobCriteria, 'place' | 'town_code' | 'radius_km'>;

interface PlaceFieldProps {
  value: SearchPlace;
  error: string | undefined;
  onChange: (place: SearchPlace) => void;
}

/**
 * De petites communes portent le nom d'une région ou d'un département. Écrit en entier,
 * il désigne plutôt celui-ci, comme pour le serveur ; elles se choisissent dans la liste.
 */
const WIDER_PLACE =
  /^(bretagne|la reunion|allier|aube|correze|creuse|doubs|indre|landes|loire|vaucluse)$/;

/**
 * Commune écrite en entier, avec ou sans son code postal, comme le serveur la
 * reconnaîtrait : « st malo », « 69003 Lyon », « Lyon, Rhône-Alpes ».
 */
function writtenTown(text: string, towns: readonly Town[] | null): Town | undefined {
  const best = towns?.[0];
  if (!best || WIDER_PLACE.test(plainTownName(text))) return undefined;
  const code = /\b\d{5}\b/.exec(text)?.[0] ?? '';
  const typed = plainTownName(text.replace(code, ''));
  const name = plainTownName(best.name);
  // Un code postal suffit, ou précise l'arrondissement de la ville.
  const city = code && name.replace(/ \d+$/, '');
  const isWritten = typed ? [name, city].includes(typed) || typed.startsWith(`${name} `) : code;
  return isWritten ? best : undefined;
}

export function PlaceField({ value, error, onChange }: PlaceFieldProps) {
  const { place, town_code: code } = value;
  // Elle suit le lieu même sans commune : en changer ne la perd pas, et le serveur
  // l'applique à la commune qu'il reconnaît.
  const radius = value.radius_km ?? DEFAULT_RADIUS_KM;
  const text = place ?? '';
  const { towns, shown } = useTowns(text);
  const [typing, setTyping] = useState(false);
  const understoodId = useId();

  const choose = (town: Town) =>
    onChange({ place: town.name, town_code: town.code, radius_km: radius });

  // Quitter le champ ne perd rien : une commune écrite en entier est reconnue, comme
  // celle du profil à l'ouverture.
  const written = typing || code ? undefined : writtenTown(text, towns);
  const recognise = useEffectEvent(choose);
  useEffect(() => {
    if (written) recognise(written);
  }, [written]);

  const town = shown.find((known) => known.code === code);
  const isFree = !typing && !code && !written && towns !== null && text.trim() !== '';
  const understood = town?.department ?? (isFree ? 'texte libre' : null);

  return (
    <Field
      label="Lieu"
      error={error}
      className={styles.place}
      info={
        <>
          <InfoTip label="La commune et la distance">
            Une commune ou un code postal se cherche avec une distance, à vol d'oiseau. Une région,
            plusieurs villes ou « télétravail » restent un texte libre, sans distance.
          </InfoTip>
          <span id={understoodId} className={styles.understood}>
            {understood}
          </span>
        </>
      }
    >
      {({ 'aria-describedby': describedBy, ...control }) => (
        <div className={styles.placeControl} data-town={code ? true : undefined}>
          <TownInput
            {...control}
            aria-describedby={[describedBy, understoodId].filter(Boolean).join(' ')}
            placeholder="Toute la France"
            value={text}
            towns={shown}
            unknown={towns?.length === 0 && text.trim().length > 1}
            onText={(typed) => onChange({ place: typed, town_code: null, radius_km: radius })}
            onTown={choose}
            onTyping={setTyping}
          />
          {code && (
            <Select
              aria-label={`Distance autour de ${text}`}
              className={styles.distance}
              value={radius}
              onChange={(event) =>
                onChange({ place, town_code: code, radius_km: Number(event.target.value) })
              }
            >
              {RADII_KM.map((km) => (
                <option key={km} value={km}>
                  {radiusLabel(km)}
                </option>
              ))}
            </Select>
          )}
        </div>
      )}
    </Field>
  );
}
