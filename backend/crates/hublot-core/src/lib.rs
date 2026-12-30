//! # hublot-core
//!
//! Cœur métier de Hublot, **indépendant du web** : aucun type d'Axum ici.
//! Cette bibliothèque est pensée pour être réutilisée telle quelle par la
//! future application desktop (Tauri 2), qui n'aura qu'à fournir sa propre
//! couche d'accès aux données (SQLite) et un fournisseur d'IA locale.
//!
//! Organisation :
//! - [`domain`] : objets du contrat, saisies validées, énumérations ;
//! - [`agents`] : les agents que la personne laisse entrer, et ce qu'ils peuvent faire ;
//! - [`account`] : export des données personnelles (RGPD) ;
//! - [`alert_settings`] : où la personne reçoit ses alertes, et avec quel accord ;
//! - [`ai`] : fournisseurs d'IA (Gemini, démo), contexte, prompts, quota ;
//! - [`crypto`] : chiffrement AES-256-GCM des clés API personnelles, signatures ;
//! - [`auth`] : hachage des mots de passe (Argon2id) et jetons de session ;
//! - [`error`] : l'erreur métier unique et ses codes du contrat ;
//! - [`excel`] : le fichier Excel à montrer à un conseiller ;
//! - [`job_search`] : la recherche d'offres d'emploi chez un service extérieur ;
//! - [`mail`] : l'envoi d'e-mails par un serveur de courrier ;
//! - [`messages`] : les textes français affichés à l'utilisateur ;
//! - [`push`] : les notifications sur le téléphone (Web Push) ;
//! - [`registry`] : le catalogue des certifications et sa mise à jour ;
//! - [`repo`] : l'accès à PostgreSQL, une fonction par requête ;
//! - [`interview`] : simulations d'entretien (limites, notation, déroulé).

pub mod account;
pub mod agents;
pub mod ai;
pub mod alert_settings;
pub mod auth;
pub mod crypto;
pub mod domain;
pub mod error;
pub mod excel;
pub mod interview;
pub mod job_search;
pub mod mail;
pub mod messages;
pub mod push;
pub mod registry;
pub mod repo;
#[cfg(test)]
mod test_tls;

pub use error::{CoreError, CoreResult, FieldErrors, Validator};
