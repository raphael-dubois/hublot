//! Envoi par un serveur de courrier (SMTP), avec la bibliothèque `lettre`.
//!
//! Le chiffrement est obligatoire et le certificat toujours vérifié : le mot de passe
//! ne part jamais en clair, même si le serveur dit ne rien savoir faire d'autre.

use std::time::Duration;

use async_trait::async_trait;
pub use lettre::message::Mailbox;
use lettre::message::MultiPart;
use lettre::transport::smtp::authentication::Credentials;
use lettre::transport::smtp::client::{Tls, TlsParameters, TlsParametersBuilder};
use lettre::transport::smtp::extension::ClientId;
use lettre::{AsyncSmtpTransport, AsyncTransport, Message, Tokio1Executor};
use uuid::Uuid;

use super::{Mail, MailError, Mailer};

/// Port chiffré dès le premier octet. Sur les autres (587 en général), la connexion
/// commence en clair et passe au chiffré avant tout échange (`STARTTLS`).
pub const TLS_PORT: u16 = 465;
/// Attente de chaque réponse du serveur.
const TIMEOUT: Duration = Duration::from_secs(10);

/// Compte chez un hébergeur de courrier (`SMTP_*` et `MAIL_FROM`).
#[derive(Clone)]
pub struct SmtpSettings {
    pub host: String,
    pub port: u16,
    pub username: String,
    pub password: String,
    /// Adresse d'où partent les messages.
    pub from: Mailbox,
}

/// Envoie par ce compte, une connexion par message.
pub struct SmtpMailer {
    transport: AsyncSmtpTransport<Tokio1Executor>,
    from: Mailbox,
}

impl SmtpMailer {
    pub fn new(settings: &SmtpSettings) -> Self {
        let tls = TlsParameters::builder(settings.host.clone());
        Self::with(settings, tls, settings.port == TLS_PORT)
    }

    fn with(
        settings: &SmtpSettings,
        tls: TlsParametersBuilder,
        encrypted_from_start: bool,
    ) -> Self {
        let tls = tls
            .build()
            .expect("the certificates of the system are readable");
        let tls = if encrypted_from_start {
            Tls::Wrapper(tls)
        } else {
            // Sans `STARTTLS` en face, l'envoi échoue avant le mot de passe.
            Tls::Required(tls)
        };
        let credentials = Credentials::new(settings.username.clone(), settings.password.clone());
        let transport = AsyncSmtpTransport::<Tokio1Executor>::builder_dangerous(&settings.host)
            .port(settings.port)
            .tls(tls)
            .credentials(credentials)
            .hello_name(ClientId::Domain(settings.from.email.domain().to_owned()))
            .timeout(Some(TIMEOUT))
            .build();
        Self {
            transport,
            from: settings.from.clone(),
        }
    }

    fn message(&self, mail: &Mail) -> Result<Message, MailError> {
        let to = mail
            .to
            .parse()
            .map_err(|_| MailError("the recipient address is unusable".to_owned()))?;
        // Sans identifiant, beaucoup de filtres prennent un message pour du courrier
        // indésirable.
        let id = format!("<{}@{}>", Uuid::new_v4(), self.from.email.domain());
        Message::builder()
            .message_id(Some(id))
            .from(self.from.clone())
            .to(Mailbox::new(None, to))
            .subject(&mail.subject)
            .multipart(MultiPart::alternative_plain_html(
                mail.text.clone(),
                mail.html.clone(),
            ))
            .map_err(|_| MailError("the message cannot be written".to_owned()))
    }
}

#[async_trait]
impl Mailer for SmtpMailer {
    async fn send(&self, mail: &Mail) -> Result<(), MailError> {
        let message = self.message(mail)?;
        match self.transport.send(message).await {
            Ok(_) => Ok(()),
            Err(err) => Err(reason(&err)),
        }
    }
}

/// Raison d'un échec, sans la réponse du serveur : elle cite souvent l'adresse.
fn reason(err: &lettre::transport::smtp::Error) -> MailError {
    MailError(if let Some(code) = err.status() {
        // 535 : identifiants refusés ; 550 : adresse refusée ; 4xx : plus tard.
        format!("the mail server answered {code}")
    } else if err.is_timeout() {
        "the mail server does not answer".to_owned()
    } else if err.is_tls() {
        "the mail server certificate or encryption was refused".to_owned()
    } else if err.is_client() {
        "the mail server offers no encryption or no known login".to_owned()
    } else {
        "the mail server is unreachable".to_owned()
    })
}

#[cfg(test)]
mod tests {
    use lettre::transport::smtp::client::Certificate;
    use tokio::io::{AsyncRead, AsyncWrite, AsyncWriteExt};

    use super::*;
    use crate::test_tls::{TestServer, read_until};

    const HOST: &str = "localhost";

    fn mail() -> Mail {
        Mail {
            to: "alex@example.com".to_owned(),
            subject: "5 nouvelles offres pour vos recherches".to_owned(),
            text: "Comptable chez Acme".to_owned(),
            html: "<p>Comptable chez Acme</p>".to_owned(),
        }
    }

    fn settings(port: u16) -> SmtpSettings {
        SmtpSettings {
            host: HOST.to_owned(),
            port,
            username: "alertes@example.com".to_owned(),
            password: "a-long-password".to_owned(),
            from: "Hublot <alertes@example.com>".parse().unwrap(),
        }
    }

    /// Prépare l'envoi vers le faux serveur, dont le certificat est connu ou non.
    fn mailer(server: &TestServer, encrypted_from_start: bool, trusted: bool) -> SmtpMailer {
        let settings = settings(server.address.port());
        let mut tls = TlsParameters::builder(HOST.to_owned());
        if trusted {
            let certificate = Certificate::from_der(server.certificate.to_vec()).unwrap();
            tls = tls.add_root_certificate(certificate);
        }
        SmtpMailer::with(&settings, tls, encrypted_from_start)
    }

    /// Tient la conversation d'un serveur de courrier et rend tout ce qu'il a reçu.
    /// `recipient` est sa réponse au destinataire.
    async fn converse<S: AsyncRead + AsyncWrite + Unpin>(
        stream: &mut S,
        recipient: &str,
    ) -> String {
        let mut received = String::new();
        for (expected, answer) in [
            ("EHLO ", "250-test\r\n250 AUTH PLAIN LOGIN\r\n"),
            ("AUTH PLAIN ", "235 welcome\r\n"),
            ("MAIL FROM:", "250 ok\r\n"),
            ("RCPT TO:", recipient),
            ("DATA", "354 go on\r\n"),
        ] {
            let line = read_until(stream, "\r\n").await;
            assert!(line.starts_with(expected), "{expected}: {line}");
            received += &line;
            stream.write_all(answer.as_bytes()).await.unwrap();
            if !answer.starts_with(['2', '3']) {
                return received;
            }
        }
        received += &read_until(stream, "\r\n.\r\n").await;
        stream.write_all(b"250 queued\r\n").await.unwrap();
        received
    }

    #[tokio::test]
    async fn a_message_leaves_encrypted_with_its_two_versions() {
        let server = TestServer::start(HOST).await;
        let mailer = mailer(&server, true, true);
        let conversation = tokio::spawn(async move {
            let mut stream = server.accept_tls().await;
            stream.write_all(b"220 test ESMTP\r\n").await.unwrap();
            converse(&mut stream, "250 ok\r\n").await
        });
        mailer.send(&mail()).await.unwrap();
        let received = conversation.await.unwrap();
        for expected in [
            "EHLO example.com\r\n",
            "MAIL FROM:<alertes@example.com>",
            "RCPT TO:<alex@example.com>",
            "From: Hublot <alertes@example.com>\r\n",
            "Subject: 5 nouvelles offres pour vos recherches\r\n",
            "Message-ID: <",
            "Date: ",
            "Content-Type: multipart/alternative",
            "text/plain; charset=utf-8",
            "<p>Comptable chez Acme</p>",
        ] {
            assert!(received.contains(expected), "{expected} in {received}");
        }
    }

    #[tokio::test]
    async fn the_other_ports_switch_to_encryption_first() {
        let server = TestServer::start(HOST).await;
        let mailer = mailer(&server, false, true);
        let conversation = tokio::spawn(async move {
            let mut stream = server.accept().await;
            stream.write_all(b"220 test ESMTP\r\n").await.unwrap();
            assert!(read_until(&mut stream, "\r\n").await.starts_with("EHLO "));
            stream
                .write_all(b"250-test\r\n250 STARTTLS\r\n")
                .await
                .unwrap();
            assert_eq!(read_until(&mut stream, "\r\n").await, "STARTTLS\r\n");
            stream.write_all(b"220 ready\r\n").await.unwrap();
            let mut stream = server.encrypt(stream).await.unwrap();
            converse(&mut stream, "250 ok\r\n").await
        });
        mailer.send(&mail()).await.unwrap();
        assert!(conversation.await.unwrap().contains("Subject: 5 nouvelles"));
    }

    /// Un serveur qui n'offre pas le chiffrement ne reçoit ni mot de passe ni message.
    #[tokio::test]
    async fn nothing_leaves_without_encryption() {
        let server = TestServer::start(HOST).await;
        let mailer = mailer(&server, false, true);
        let conversation = tokio::spawn(async move {
            let mut stream = server.accept().await;
            stream.write_all(b"220 test ESMTP\r\n").await.unwrap();
            let mut received = read_until(&mut stream, "\r\n").await;
            stream
                .write_all(b"250-test\r\n250 AUTH PLAIN LOGIN\r\n")
                .await
                .unwrap();
            received += &read_until(&mut stream, "never sent").await;
            received
        });
        let error = mailer.send(&mail()).await.unwrap_err();
        assert!(error.to_string().contains("no encryption"), "{error}");
        drop(mailer);
        let received = conversation.await.unwrap();
        assert!(!received.contains("AUTH"), "{received}");
        assert!(!received.contains("MAIL FROM"), "{received}");
    }

    #[tokio::test]
    async fn an_unknown_certificate_is_refused() {
        let server = TestServer::start(HOST).await;
        let mailer = mailer(&server, true, false);
        let conversation = tokio::spawn(async move {
            let stream = server.accept().await;
            server.encrypt(stream).await.is_err()
        });
        assert!(mailer.send(&mail()).await.is_err());
        assert!(conversation.await.unwrap(), "the handshake must fail");
    }

    /// L'objet cite le nom d'une recherche, écrit par la personne : un retour à la ligne
    /// n'y glisse ni en-tête ni destinataire.
    #[test]
    fn a_subject_stays_on_one_line() {
        let mailer = SmtpMailer::new(&settings(TLS_PORT));
        for name in [
            "A\r\nBcc: other@example.com",
            "« A »\nBcc: other@example.com\n\nBody",
        ] {
            let subject = format!("Une nouvelle offre pour {name}");
            let message = mailer.message(&Mail { subject, ..mail() }).unwrap();
            assert_eq!(message.envelope().to().len(), 1);
            let sent = String::from_utf8(message.formatted()).unwrap();
            assert!(!sent.contains("\nBcc:"), "{sent}");
            // Les en-têtes ne s'arrêtent pas à l'objet.
            let (headers, _) = sent.split_once("\r\n\r\n").unwrap();
            assert!(headers.contains("\r\nMIME-Version: "), "{sent}");
        }
    }

    /// La réponse du serveur cite l'adresse : elle ne sort pas d'ici.
    #[tokio::test]
    async fn a_refusal_says_why_without_the_address() {
        let server = TestServer::start(HOST).await;
        let mailer = mailer(&server, true, true);
        let conversation = tokio::spawn(async move {
            let mut stream = server.accept_tls().await;
            stream.write_all(b"220 test ESMTP\r\n").await.unwrap();
            converse(
                &mut stream,
                "550 5.1.1 <alex@example.com>: user unknown\r\n",
            )
            .await
        });
        let error = mailer.send(&mail()).await.unwrap_err();
        assert_eq!(error.to_string(), "the mail server answered 550");
        conversation.await.unwrap();
    }
}
