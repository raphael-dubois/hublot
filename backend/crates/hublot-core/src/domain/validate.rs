//! Fonctions de nettoyage et de validation des saisies utilisateur.
//!
//! Elles enregistrent leurs erreurs dans un [`Validator`] (toutes les erreurs
//! sont renvoyées d'un coup) et renvoient la valeur nettoyée (espaces retirés,
//! chaîne vide transformée en `None`, doublons supprimés…).

use crate::error::Validator;
use crate::messages::field as msg;

/// Longueur maximale d'un texte court (titre, entreprise, lieu…).
pub const SHORT_TEXT_MAX: usize = 200;
/// Longueur maximale d'un texte moyen (résumé, commentaire…).
pub const MEDIUM_TEXT_MAX: usize = 5_000;
/// Longueur maximale d'un texte long (offre d'emploi, note du journal).
pub const LONG_TEXT_MAX: usize = 50_000;
/// Longueur maximale d'une URL.
pub const URL_MAX: usize = 2_048;

/// Texte obligatoire : retire les espaces, vérifie qu'il est non vide et pas trop long.
pub fn required_text(
    validator: &mut Validator,
    field: &str,
    value: Option<String>,
    max_chars: usize,
) -> String {
    let value = value.map(|v| v.trim().to_owned()).unwrap_or_default();
    if value.is_empty() {
        validator.add(field, msg::REQUIRED);
    } else if value.chars().count() > max_chars {
        validator.add(field, msg::TEXT_TOO_LONG);
    }
    value
}

/// Texte facultatif : vide après nettoyage → `None`.
pub fn optional_text(
    validator: &mut Validator,
    field: &str,
    value: Option<String>,
    max_chars: usize,
) -> Option<String> {
    let value = value
        .map(|v| v.trim().to_owned())
        .filter(|v| !v.is_empty())?;
    if value.chars().count() > max_chars {
        validator.add(field, msg::TEXT_TOO_LONG);
    }
    Some(value)
}

/// Liste de libellés (compétences, tags) : nettoyée, sans doublon (casse ignorée).
pub fn text_list(
    validator: &mut Validator,
    field: &str,
    values: Vec<String>,
    max_items: usize,
    max_chars: usize,
) -> Vec<String> {
    let mut cleaned: Vec<String> = Vec::new();
    for value in values {
        let value = value.trim().to_owned();
        if value.is_empty() {
            continue;
        }
        if value.chars().count() > max_chars {
            validator.add(field, msg::TEXT_TOO_LONG);
            continue;
        }
        if !cleaned.iter().any(|v| v.eq_ignore_ascii_case(&value)) {
            cleaned.push(value);
        }
    }
    if cleaned.len() > max_items {
        validator.add(field, msg::TOO_MANY_ITEMS);
    }
    cleaned
}

/// URL facultative en `http://` ou `https://`.
pub fn optional_url(
    validator: &mut Validator,
    field: &str,
    value: Option<String>,
) -> Option<String> {
    let value = optional_text(validator, field, value, URL_MAX)?;
    if !is_valid_http_url(&value) {
        validator.add(field, msg::INVALID_URL);
    }
    Some(value)
}

/// Vérification volontairement simple d'une adresse e-mail : `local@domaine.tld`,
/// sans espace. La vraie preuve d'existence viendrait d'un e-mail de confirmation.
pub fn is_valid_email(email: &str) -> bool {
    if email.len() > 254 || email.chars().any(char::is_whitespace) {
        return false;
    }
    let Some((local, domain)) = email.split_once('@') else {
        return false;
    };
    !local.is_empty()
        && !domain.contains('@')
        && domain.contains('.')
        && !domain.starts_with('.')
        && !domain.ends_with('.')
}

/// URL absolue en `http(s)://` avec un hôte non vide.
pub fn is_valid_http_url(url: &str) -> bool {
    let rest = url
        .strip_prefix("https://")
        .or_else(|| url.strip_prefix("http://"));
    match rest {
        Some(rest) => {
            let host = rest.split(['/', '?', '#']).next().unwrap_or_default();
            !host.is_empty() && !url.chars().any(char::is_whitespace)
        }
        None => false,
    }
}

/// Mois au format `AAAA-MM` (expériences, emploi actuel).
pub fn is_valid_month(value: &str) -> bool {
    let bytes = value.as_bytes();
    if bytes.len() != 7 || bytes[4] != b'-' {
        return false;
    }
    let digits = |range: std::ops::Range<usize>| bytes[range].iter().all(u8::is_ascii_digit);
    if !digits(0..4) || !digits(5..7) {
        return false;
    }
    matches!(value[5..7].parse::<u32>(), Ok(1..=12))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn email_validation_accepts_common_addresses_only() {
        assert!(is_valid_email("alex@example.com"));
        assert!(is_valid_email("a.b+tag@sub.example.fr"));
        assert!(!is_valid_email("alex@example"));
        assert!(!is_valid_email("alex example.com"));
        assert!(!is_valid_email("@example.com"));
        assert!(!is_valid_email("a@b@example.com"));
    }

    #[test]
    fn month_format_is_strict() {
        assert!(is_valid_month("2025-03"));
        assert!(!is_valid_month("2025-13"));
        assert!(!is_valid_month("2025-3"));
        assert!(!is_valid_month("25-03-01"));
    }

    #[test]
    fn url_requires_http_scheme_and_host() {
        assert!(is_valid_http_url("https://example.com/jobs/42"));
        assert!(!is_valid_http_url("ftp://example.com"));
        assert!(!is_valid_http_url("https://"));
        assert!(!is_valid_http_url("javascript:alert(1)"));
    }

    #[test]
    fn text_list_trims_and_deduplicates() {
        let mut validator = Validator::new();
        let list = text_list(
            &mut validator,
            "skills",
            vec![" Rust ".into(), "rust".into(), "".into(), "SQL".into()],
            10,
            20,
        );
        assert_eq!(list, vec!["Rust".to_owned(), "SQL".to_owned()]);
        assert!(validator.is_valid());
    }
}
