//! File d'attente devant les opérations coûteuses.
//!
//! Vérifier un mot de passe avec Argon2 occupe environ 19 Mio et un cœur, et
//! c'est voulu. Exporter un compte charge toutes ses données en mémoire, et
//! envoyer un CV à Gemini en garde plusieurs copies. Une [`Gate`] n'en laisse
//! passer que quelques-unes à la fois, les autres attendent leur tour : la
//! mémoire prise par ces opérations ne dépend pas du nombre de visiteurs.

use std::sync::Arc;
use std::time::Duration;

use hublot_core::{CoreError, CoreResult};
use tokio::sync::{OwnedSemaphorePermit, Semaphore};

/// Calculs Argon2 menés en même temps. Deux suffisent à connecter une salle de
/// classe en quelques secondes, et laissent des cœurs libres au Raspberry Pi.
pub const PASSWORD_PLACES: usize = 2;
/// Exports préparés en même temps, en JSON ou en Excel. Un compte plein de
/// candidatures presque vides, le pire cas, occupe 95 Mo le temps d'un fichier
/// Excel ; un gros compte ordinaire, une vingtaine.
pub const EXPORT_PLACES: usize = 2;
/// CV lus en même temps par Gemini. Un CV de 5 Mo en occupe environ 20 pendant
/// l'appel (le fichier, sa copie en base64, la requête) : huit restent sous
/// 160 Mo. C'est assez pour une classe entière : une lecture dure de 5 à 30 s, et
/// chacun commence quand sa clé est prête.
pub const CV_PLACES: usize = 8;
/// Recherches d'offres menées en même temps, chacune en une ou deux demandes d'une
/// seconde : le serveur reste sous les 300 demandes par minute du service, et une
/// réponse occupe rarement plus de 1 Mo.
pub const JOB_SEARCH_PLACES: usize = 2;
/// E-mails et premières notifications envoyés en même temps à la demande des personnes,
/// chacun en quelques secondes. Le facteur, lui, envoie un message après l'autre.
pub const ALERT_PLACES: usize = 4;
/// Outils d'agents en cours. Lire les offres d'un compte charge leurs textes, 2 Mo au
/// plus par recherche.
pub const AGENT_PLACES: usize = 4;
/// Fiches d'agents lues en même temps sur leurs sites, en cinq secondes au plus.
pub const AGENT_IDENTITY_PLACES: usize = 4;
/// Attente maximale d'une place, avant `429 RATE_LIMITED`.
pub const MAX_WAIT: Duration = Duration::from_secs(10);

/// Nombre limité de places, partagé par tous les clones.
#[derive(Debug, Clone)]
pub struct Gate {
    places: Arc<Semaphore>,
    max_wait: Duration,
}

impl Gate {
    pub fn new(places: usize, max_wait: Duration) -> Self {
        Self {
            places: Arc::new(Semaphore::new(places)),
            max_wait,
        }
    }

    /// Attend une place, dans l'ordre d'arrivée. Elle se libère quand la valeur
    /// renvoyée est détruite.
    pub async fn enter(&self) -> CoreResult<OwnedSemaphorePermit> {
        let place = Arc::clone(&self.places).acquire_owned();
        match tokio::time::timeout(self.max_wait, place).await {
            Ok(Ok(place)) => Ok(place),
            Ok(Err(closed)) => Err(CoreError::Internal(format!("gate closed: {closed}"))),
            Err(_too_long) => Err(CoreError::RateLimited),
        }
    }

    /// Exécute un calcul long quand une place se libère ([`run_in_place`]).
    pub async fn run_blocking<T, F>(&self, task: F) -> CoreResult<T>
    where
        T: Send + 'static,
        F: FnOnce() -> CoreResult<T> + Send + 'static,
    {
        run_in_place(self.enter().await?, task).await
    }
}

/// Exécute un calcul long hors de la boucle asynchrone, dans une place déjà
/// obtenue.
///
/// La place part **avec** le calcul : `spawn_blocking` va toujours jusqu'au
/// bout, même si la personne ferme la connexion entre-temps. La garder dans
/// la requête permettrait de dépasser la limite en coupant les connexions.
pub async fn run_in_place<T, F>(place: OwnedSemaphorePermit, task: F) -> CoreResult<T>
where
    T: Send + 'static,
    F: FnOnce() -> CoreResult<T> + Send + 'static,
{
    tokio::task::spawn_blocking(move || {
        let _place = place;
        task()
    })
    .await
    .map_err(|err| CoreError::Internal(format!("blocking task failed: {err}")))?
}

#[cfg(test)]
mod tests {
    use std::sync::atomic::{AtomicUsize, Ordering};

    use super::*;

    /// Compte les calculs en cours et retient le maximum observé.
    #[derive(Default)]
    struct Meter {
        running: AtomicUsize,
        peak: AtomicUsize,
    }

    impl Meter {
        fn work(&self) {
            let running = self.running.fetch_add(1, Ordering::SeqCst) + 1;
            self.peak.fetch_max(running, Ordering::SeqCst);
            std::thread::sleep(Duration::from_millis(20));
            self.running.fetch_sub(1, Ordering::SeqCst);
        }
    }

    #[tokio::test]
    async fn never_runs_more_tasks_than_places() {
        let gate = Gate::new(2, MAX_WAIT);
        let meter = Arc::new(Meter::default());
        let tasks: Vec<_> = (0..12)
            .map(|_| {
                let (gate, meter) = (gate.clone(), Arc::clone(&meter));
                tokio::spawn(async move {
                    gate.run_blocking(move || {
                        meter.work();
                        Ok(())
                    })
                    .await
                })
            })
            .collect();
        for task in tasks {
            task.await.unwrap().unwrap();
        }
        assert_eq!(meter.peak.load(Ordering::SeqCst), 2);
    }

    #[tokio::test]
    async fn an_abandoned_request_keeps_its_place_until_the_task_ends() {
        let gate = Gate::new(1, Duration::from_millis(20));
        let (started_tx, started_rx) = tokio::sync::oneshot::channel();
        let (finish_tx, finish_rx) = std::sync::mpsc::channel::<()>();
        let request = tokio::spawn({
            let gate = gate.clone();
            async move {
                gate.run_blocking(move || {
                    let _ = started_tx.send(());
                    let _ = finish_rx.recv();
                    Ok(())
                })
                .await
            }
        });
        started_rx.await.unwrap();

        // La personne ferme sa connexion : la requête s'arrête, pas le calcul.
        request.abort();
        assert!(request.await.unwrap_err().is_cancelled());
        assert!(matches!(gate.enter().await, Err(CoreError::RateLimited)));

        finish_tx.send(()).unwrap();
        let freed = tokio::time::timeout(Duration::from_secs(5), async {
            while gate.enter().await.is_err() {}
        });
        assert!(freed.await.is_ok(), "the place is given back at the end");
    }
}
