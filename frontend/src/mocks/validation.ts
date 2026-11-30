/**
 * Petit validateur des corps de requête du backend simulé. Il accumule les
 * messages par champ, au format `details` des erreurs `VALIDATION_ERROR`.
 */
import { isOneOf } from '../lib/enums';

const DATE_ONLY = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const MONTH_ONLY = /^\d{4}-(0[1-9]|1[0-2])$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export class Validator {
  readonly details: Record<string, string> = {};
  private readonly body: Record<string, unknown>;

  constructor(body: Record<string, unknown>) {
    this.body = body;
  }

  get ok(): boolean {
    return Object.keys(this.details).length === 0;
  }

  /** Vrai si la clé est présente dans le corps (même avec `null`). */
  has(key: string): boolean {
    return Object.prototype.hasOwnProperty.call(this.body, key);
  }

  fail(key: string, message: string): void {
    this.details[key] ??= message;
  }

  /** Chaîne obligatoire, non vide après `trim`. */
  requiredString(key: string, message: string, max = 200): string {
    const value = this.body[key];
    if (typeof value !== 'string' || value.trim().length === 0) {
      this.fail(key, message);
      return '';
    }
    if (value.trim().length > max) this.fail(key, `${max} caractères au maximum.`);
    return value.trim();
  }

  /** Chaîne facultative : `undefined` si absente, `null` si vide. */
  optionalString(key: string, max = 2000): string | null | undefined {
    if (!this.has(key)) return undefined;
    const value = this.body[key];
    if (value === null) return null;
    if (typeof value !== 'string') {
      this.fail(key, 'Texte attendu.');
      return undefined;
    }
    const trimmed = value.trim();
    if (trimmed.length > max) this.fail(key, `${max} caractères au maximum.`);
    return trimmed.length === 0 ? null : trimmed;
  }

  /** Valeur d'énumération facultative (`null` accepté si `nullable`). */
  enumValue<T extends string>(
    key: string,
    list: readonly T[],
    options: { required?: boolean; nullable?: boolean } = {},
  ): T | null | undefined {
    if (!this.has(key) || this.body[key] === undefined) {
      if (options.required) this.fail(key, 'Ce champ est obligatoire.');
      return undefined;
    }
    const value = this.body[key];
    if (value === null && options.nullable) return null;
    if (!isOneOf(list, value)) {
      this.fail(key, 'Valeur non reconnue.');
      return undefined;
    }
    return value;
  }

  /** Date seule `YYYY-MM-DD` facultative. */
  optionalDate(key: string, options: { required?: boolean } = {}): string | null | undefined {
    if (!this.has(key)) {
      if (options.required) this.fail(key, 'La date est obligatoire.');
      return undefined;
    }
    const value = this.body[key];
    if (value === null && !options.required) return null;
    if (typeof value !== 'string' || !DATE_ONLY.test(value)) {
      this.fail(
        key,
        options.required ? 'La date est obligatoire.' : 'Date invalide (format AAAA-MM-JJ).',
      );
      return undefined;
    }
    return value;
  }

  /** Booléen facultatif. */
  optionalBoolean(key: string): boolean | undefined {
    if (!this.has(key)) return undefined;
    const value = this.body[key];
    if (typeof value !== 'boolean') {
      this.fail(key, 'Valeur oui/non attendue.');
      return undefined;
    }
    return value;
  }

  /** Entier facultatif borné (`null` accepté si `nullable`). */
  optionalInt(
    key: string,
    min: number,
    max: number,
    options: { nullable?: boolean } = {},
  ): number | null | undefined {
    if (!this.has(key)) return undefined;
    const value = this.body[key];
    if (value === null && options.nullable) return null;
    if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) {
      this.fail(key, `Nombre entier entre ${min} et ${max} attendu.`);
      return undefined;
    }
    return value;
  }

  /** Liste de chaînes facultative. */
  optionalStringList(key: string, maxItems = 30, maxLength = 60): string[] | undefined {
    if (!this.has(key)) return undefined;
    const value = this.body[key];
    if (!Array.isArray(value) || value.some((v) => typeof v !== 'string')) {
      this.fail(key, 'Liste de textes attendue.');
      return undefined;
    }
    const cleaned = Array.from(new Set((value as string[]).map((v) => v.trim()).filter(Boolean)));
    if (cleaned.length > maxItems) this.fail(key, `${maxItems} éléments au maximum.`);
    if (cleaned.some((v) => v.length > maxLength))
      this.fail(key, `${maxLength} caractères au maximum par élément.`);
    return cleaned;
  }

  /** URL http(s) facultative. */
  optionalUrl(key: string): string | null | undefined {
    const value = this.optionalString(key, 2000);
    if (value === undefined || value === null) return value;
    try {
      const url = new URL(value);
      if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error('protocol');
      return value;
    } catch {
      this.fail(key, 'Adresse web invalide (elle doit commencer par https://).');
      return undefined;
    }
  }

  /** Valeur brute (sous-objets validés par l'appelant). */
  raw(key: string): unknown {
    return this.body[key];
  }
}

export function isEmail(value: string): boolean {
  return EMAIL.test(value);
}

export function isMonth(value: unknown): value is string {
  return typeof value === 'string' && MONTH_ONLY.test(value);
}

/** Minuscules sans accents, pour la recherche plein texte. */
export function searchable(text: string | null | undefined): string {
  return (text ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
}
