//! Envoi d'e-mails. Le serveur de courrier est facultatif (`SMTP_HOST`) : sans lui,
//! rien n'est proposé à la personne, et tout le reste de Hublot fonctionne.

pub mod letters;
pub mod smtp;

use async_trait::async_trait;

/// E-mail à envoyer. Ses deux versions disent la même chose : le logiciel de courrier
/// choisit celle qu'il sait afficher.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Mail {
    pub to: String,
    pub subject: String,
    pub text: String,
    pub html: String,
}

/// L'envoi a échoué. La raison est en anglais, pour les journaux : jamais l'adresse,
/// le contenu ni le mot de passe.
#[derive(Debug, Clone, thiserror::Error)]
#[error("{0}")]
pub struct MailError(pub String);

/// Ce qui sait envoyer un e-mail.
#[async_trait]
pub trait Mailer: Send + Sync {
    async fn send(&self, mail: &Mail) -> Result<(), MailError>;
}
