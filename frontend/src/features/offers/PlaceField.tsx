/**
 * Où chercher. Le champ change tout le lieu d'un coup : son texte, la commune
 * reconnue et la distance autour d'elle vont ensemble.
 */
import type { JobCriteria } from '../../api/types';
import { Field, TextInput } from '../../design/components/Field';
import styles from './Offers.module.css';

export type SearchPlace = Pick<JobCriteria, 'place' | 'town_code' | 'radius_km'>;

interface PlaceFieldProps {
  value: SearchPlace;
  error: string | undefined;
  onChange: (place: SearchPlace) => void;
}

export function PlaceField({ value, error, onChange }: PlaceFieldProps) {
  return (
    <Field label="Lieu" error={error} className={styles.place}>
      {(control) => (
        <TextInput
          {...control}
          maxLength={80}
          placeholder="Toute la France"
          value={value.place ?? ''}
          onChange={(event) =>
            onChange({ place: event.target.value, town_code: null, radius_km: null })
          }
        />
      )}
    </Field>
  );
}
