//! Combien d'essais un compte laisse à ses agents.
//!
//! freehire est gratuit : un agent qui s'emballe ne doit pas le déranger sans fin. Chaque
//! essai compte pour une ou deux demandes chez lui. La limite vaut pour tous les agents du
//! compte ensemble. Elle est en mémoire : un redémarrage du serveur l'oublie, sans danger.

use std::collections::HashMap;
use std::sync::{Mutex, PoisonError};

use time::{Duration, OffsetDateTime};
use uuid::Uuid;

/// Essais par heure et par compte : de quoi régler deux recherches, pas en essayer cent.
pub const TRIES_PER_HOUR: usize = 15;
const WINDOW: Duration = Duration::hours(1);

/// Essais de la dernière heure, par compte.
#[derive(Debug, Default)]
pub struct Tries(Mutex<HashMap<Uuid, Vec<OffsetDateTime>>>);

impl Tries {
    /// Compte un essai. Au-delà de la limite, l'essai n'a pas lieu : renvoie dans combien
    /// de minutes le prochain sera possible.
    pub fn take(&self, user_id: Uuid, now: OffsetDateTime) -> Result<(), i64> {
        let mut tries = self.0.lock().unwrap_or_else(PoisonError::into_inner);
        // Rien n'est gardé des comptes sans essai récent.
        tries.retain(|_, times| {
            times.retain(|at| now - *at < WINDOW);
            !times.is_empty()
        });
        let times = tries.entry(user_id).or_default();
        if times.len() >= TRIES_PER_HOUR {
            let wait = times[0] + WINDOW - now;
            return Err((wait.whole_seconds() + 59) / 60);
        }
        times.push(now);
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_account_tries_fifteen_searches_an_hour() {
        let tries = Tries::default();
        let (alex, sam) = (Uuid::from_u128(1), Uuid::from_u128(2));
        let start = OffsetDateTime::UNIX_EPOCH;
        for minute in 0..15 {
            assert_eq!(tries.take(alex, start + Duration::minutes(minute)), Ok(()));
        }
        assert_eq!(tries.take(alex, start + Duration::minutes(20)), Err(40));
        // Un autre compte n'en pâtit pas, et un essai refusé ne compte pas.
        assert_eq!(tries.take(sam, start + Duration::minutes(20)), Ok(()));
        assert_eq!(tries.take(alex, start + Duration::minutes(60)), Ok(()));
        assert_eq!(tries.take(alex, start + Duration::minutes(60)), Err(1));
        assert_eq!(tries.take(alex, start + Duration::minutes(61)), Ok(()));
    }
}
