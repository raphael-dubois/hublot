//! Simulations d'entretien : limites, personnages, notation et déroulé.
//!
//! - [`engine`] : création, réponse (audio ou texte), fin et évaluation ;
//! - [`personas`] : personnages fictifs et leurs voix ;
//! - [`scoring`] : grille fixe, score global et verdict ;
//! - [`wav`] : vérification des réponses audio et emballage de la voix TTS.

pub mod engine;
pub mod personas;
pub mod scoring;
pub mod wav;

/// Durée maximale d'une réponse orale (contrat : `interview.max_answer_seconds`).
pub const MAX_ANSWER_SECONDS: u32 = 180;
/// Taille maximale d'un fichier audio de réponse (10 Mio).
pub const MAX_AUDIO_BYTES: usize = 10 * 1024 * 1024;
/// Nombre minimal de questions par simulation.
pub const MIN_QUESTIONS: i32 = 3;
/// Nombre maximal de questions par simulation.
pub const MAX_QUESTIONS: i32 = 12;
