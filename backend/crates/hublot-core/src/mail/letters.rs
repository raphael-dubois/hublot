//! Les deux e-mails de Hublot : le code qui demande l'accord de la personne, et les
//! nouvelles du matin.
//!
//! Aucune image et aucune couleur : le logiciel de courrier choisit les siennes, claires
//! ou sombres, et rien ne dit à Hublot si le message a été ouvert. Tout texte venu d'une
//! annonce est échappé.

use std::fmt::Write;

use super::Mail;
use crate::domain::alert_settings::ALERT_SETTINGS_LINK;
use crate::domain::notification::News;
use crate::messages::mail as msg;

/// Le code à recopier dans Hublot. L'adresse n'a encore rien accepté : le message ne
/// contient rien que la personne ait pu écrire elle-même.
pub fn code(to: &str, code: &str) -> Mail {
    let html = format!(
        "<p>{}</p><p style=\"font-size:28px;font-weight:bold;letter-spacing:4px\">{code}</p>\
         <p>{}</p>",
        msg::CODE_INTRO,
        msg::CODE_NOTE
    );
    Mail {
        to: to.to_owned(),
        subject: format!("{} : {code}", msg::CODE_SUBJECT),
        text: format!("{}\n\n{code}\n\n{}\n", msg::CODE_INTRO, msg::CODE_NOTE),
        html: page(&html),
    }
}

/// Les nouvelles du matin, chacune avec son lien. `site` est l'adresse de Hublot.
pub fn morning(to: &str, news: &[News], site: &str) -> Mail {
    let subject = match news {
        [only] => only.title.clone(),
        _ => msg::new_offers_subject(news.iter().map(|item| item.count).sum()),
    };
    let settings = format!("{site}{ALERT_SETTINGS_LINK}");
    let mut text = String::new();
    let mut html = String::new();
    // Écrire dans une chaîne n'échoue jamais.
    for item in news {
        let link = format!("{site}{}", item.link);
        let _ = write!(text, "{}\n{}\n{link}\n\n", item.title, item.body);
        let _ = write!(
            html,
            "<p style=\"font-size:18px;margin:0 0 4px\"><a href=\"{}\"><b>{}</b></a></p>\
             <p style=\"margin:0 0 24px\">{}</p>",
            escape(&link),
            escape(&item.title),
            escape(&item.body)
        );
    }
    let _ = write!(text, "{}\n{} : {settings}\n", msg::WHY, msg::STOP);
    let _ = write!(
        html,
        "<p style=\"font-size:14px\">{} <a href=\"{}\">{}</a></p>",
        msg::WHY,
        escape(&settings),
        msg::STOP
    );
    Mail {
        to: to.to_owned(),
        subject,
        text,
        html: page(&html),
    }
}

/// Une colonne étroite, lisible sur un téléphone.
fn page(content: &str) -> String {
    format!(
        "<!doctype html><html lang=\"fr\"><head><meta charset=\"utf-8\">\
         <meta name=\"viewport\" content=\"width=device-width, initial-scale=1\"></head>\
         <body style=\"margin:0;padding:24px 16px\">\
         <div style=\"max-width:560px;margin:0 auto;font-family:sans-serif;font-size:16px;\
         line-height:1.5\">{content}</div></body></html>"
    )
}

/// Texte sans danger dans une page HTML, entre des balises comme dans un attribut.
fn escape(text: &str) -> String {
    text.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
}

#[cfg(test)]
mod tests {
    use uuid::Uuid;

    use super::*;
    use crate::domain::NotificationKind;

    const SITE: &str = "https://hublot.example";

    fn news(title: &str, body: &str, count: i32) -> News {
        News {
            id: Uuid::new_v4(),
            user_id: Uuid::new_v4(),
            kind: NotificationKind::NewOffers,
            title: title.to_owned(),
            body: body.to_owned(),
            link: "/app/offers?search=1".to_owned(),
            count,
            created_at: time::OffsetDateTime::now_utc(),
        }
    }

    #[test]
    fn the_subject_says_the_essential() {
        let one = [news(
            "3 nouvelles offres pour « Comptable »",
            "Chez Acme.",
            3,
        )];
        let mail = morning("alex@example.com", &one, SITE);
        assert_eq!(mail.subject, "3 nouvelles offres pour « Comptable »");

        let several = [
            one[0].clone(),
            news("2 nouvelles offres pour « Paie »", "Chez Nova.", 2),
        ];
        let mail = morning("alex@example.com", &several, SITE);
        assert_eq!(mail.subject, "5 nouvelles offres pour vos recherches");
        for version in [&mail.text, &mail.html] {
            assert!(version.contains("https://hublot.example/app/offers?search=1"));
            assert!(version.contains("https://hublot.example/app/settings?section=alerts"));
            assert!(version.contains("Chez Acme."));
            assert!(version.contains("2 nouvelles offres pour « Paie »"));
        }
    }

    #[test]
    fn an_offer_cannot_write_html() {
        let trap = news(
            "<img src=\"https://example.com/pixel\">",
            "R&D <script>alert(1)</script>",
            1,
        );
        let mail = morning("alex@example.com", &[trap], SITE);
        assert!(!mail.html.contains("<img") && !mail.html.contains("<script"));
        assert!(mail.html.contains("R&amp;D &lt;script&gt;"));
        assert!(mail.html.contains("&quot;https://example.com/pixel&quot;"));
        // La version texte, elle, n'est pas du HTML.
        assert!(mail.text.contains("R&D <script>alert(1)</script>"));
    }

    #[test]
    fn the_code_is_easy_to_find() {
        let mail = code("alex@example.com", "012345");
        assert_eq!(mail.subject, "Votre code Hublot : 012345");
        assert!(mail.text.contains("\n012345\n"));
        assert!(mail.html.contains(">012345<"));
    }
}
