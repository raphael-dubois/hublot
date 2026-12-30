//! Filet de sécurité sur les réponses de Hublot AI, l'assistant.
//!
//! Le prompt système interdit déjà à l'assistant d'écrire un lien ou de
//! demander un secret. Mais ses données contiennent du texte copié par la
//! personne (offres d'emploi, pages web, notes) : une offre piégée peut tenter
//! de lui faire écrire une fausse adresse ou « recollez votre clé ici ». Ce
//! module repasse donc sur chaque phrase de la réponse, **avant** qu'elle
//! parte à l'écran et qu'elle soit enregistrée :
//!
//! - une adresse web (`https://…`, `www.…`, `exemple.com/…`) devient
//!   [`LINK_REMOVED`] ;
//! - une phrase qui demande une clé, un mot de passe ou un code est remplacée
//!   par [`SECRET_NOTICE`].
//!
//! La réponse arrive en morceaux : [`ReplyGuard`] garde le texte jusqu'à la
//! fin de la phrase en cours (ou jusqu'à [`MAX_PENDING`] caractères), pour
//! qu'une adresse coupée entre deux morceaux soit reconnue en entier.
//!
//! C'est une défense de dernier recours, volontairement simple : elle ne
//! remplace pas le prompt, elle rattrape ce qui lui échappe.

/// Texte mis à la place d'une adresse web.
pub const LINK_REMOVED: &str = "[lien retiré]";

/// Phrase mise à la place d'une demande de secret.
pub const SECRET_NOTICE: &str = "Hublot ne vous demandera jamais de clé, de mot de passe ni de code : \
votre clé Gemini s'ajoute seulement dans Paramètres.";

/// Au-delà de cette longueur sans fin de phrase, le texte part jusqu'au
/// dernier espace, pour que l'écran ne reste pas figé.
const MAX_PENDING: usize = 320;

/// Extensions de domaine reconnues sans `http://` ni `www.` devant.
const TLDS: &[&str] = &[
    "com", "fr", "net", "org", "io", "eu", "co", "app", "dev", "ai", "info", "biz", "me", "xyz",
    "ly", "gl", "gg", "sh", "to", "link", "site", "online", "page", "click", "top", "be", "ch",
    "ca", "de", "uk", "us", "es", "it", "nl", "lu", "pro", "tech", "cloud", "store", "shop",
    "live", "website", "space", "fun", "ru", "cn", "tk", "ml", "ga", "cf", "gq", "ws", "cc", "tv",
];

/// Verbes de demande, à l'impératif ou à l'infinitif (comparés en minuscules,
/// sans accents).
const ASK_VERBS: &[&str] = &[
    "collez",
    "coller",
    "recollez",
    "recoller",
    "copiez",
    "copier",
    "envoyez",
    "envoyer",
    "renvoyez",
    "renvoyer",
    "donnez",
    "donner",
    "redonnez",
    "indiquez",
    "indiquer",
    "saisissez",
    "saisir",
    "ressaisissez",
    "tapez",
    "taper",
    "entrez",
    "entrer",
    "partagez",
    "partager",
    "communiquez",
    "communiquer",
    "fournissez",
    "fournir",
    "transmettez",
    "transmettre",
    "renseignez",
    "renseigner",
    "ecrivez",
    "ecrire",
    "confirmez",
    "confirmer",
    "paste",
    "send",
    "share",
    "enter",
    "type",
    "provide",
    "give",
];

/// Expressions qui désignent un secret (en minuscules, sans accents).
const SECRETS: &[&str] = &[
    "votre cle",
    "vos cles",
    "ta cle",
    "cle api",
    "cle d'api",
    "cle gemini",
    "cle secrete",
    "mot de passe",
    "mots de passe",
    "code de verification",
    "code de validation",
    "code de connexion",
    "code recu",
    "code a usage unique",
    "identifiants",
    "jeton",
    "token",
    "password",
    "api key",
    "your key",
    "secret key",
];

/// Filtre une réponse qui arrive en morceaux.
#[derive(Debug, Default)]
pub struct ReplyGuard {
    pending: String,
    text: String,
}

impl ReplyGuard {
    /// Ajoute un morceau reçu de l'IA ; renvoie le texte prêt à partir
    /// (vide tant que la phrase en cours n'est pas finie).
    pub fn push(&mut self, piece: &str) -> String {
        self.pending.push_str(piece);
        let cut = sentence_end(&self.pending).or_else(|| {
            (self.pending.len() > MAX_PENDING)
                .then(|| last_space_end(&self.pending))
                .flatten()
        });
        match cut {
            Some(at) => {
                let ready: String = self.pending.drain(..at).collect();
                self.release(&ready)
            }
            None => String::new(),
        }
    }

    /// Fin de la réponse : renvoie ce qui restait en attente.
    pub fn finish(&mut self) -> String {
        let rest = std::mem::take(&mut self.pending);
        self.release(&rest)
    }

    /// Texte complet déjà envoyé (c'est lui qui est enregistré).
    pub fn text(&self) -> &str {
        &self.text
    }

    fn release(&mut self, ready: &str) -> String {
        let clean = clean_text(ready);
        self.text.push_str(&clean);
        clean
    }
}

/// Filtre un texte complet.
pub fn clean(text: &str) -> String {
    let mut guard = ReplyGuard::default();
    guard.push(text);
    guard.finish();
    guard.text
}

/// Texte court écrit par l'IA, prêt à enregistrer : sur une seule ligne, filtré
/// et borné.
///
/// Les `names` restent tels quels : une compétence peut s'appeler « Socket.io »,
/// une entreprise « Booking.com ». Un caractère réservé prend leur place pendant
/// le filtrage, pour que chaque phrase soit tout de même vérifiée en entier.
pub fn clean_line(text: &str, names: &[&str], max_chars: usize) -> String {
    let kept: Vec<(char, &str)> = ('\u{E000}'..)
        .zip(names.iter().copied().filter(|name| clean(name) != *name))
        .collect();
    let mut line = text.split_whitespace().collect::<Vec<_>>().join(" ");
    for (mark, name) in &kept {
        line = line.replace(name, &mark.to_string());
    }
    let mut safe = clean(&line);
    for (mark, name) in &kept {
        safe = safe.replace(*mark, name);
    }
    safe.chars().take(max_chars).collect()
}

/// Retire d'un message destiné à quelqu'un d'autre chaque phrase qui contient une
/// adresse web. [`clean`] n'y convient pas : ni « [lien retiré] », ni la phrase de
/// Hublot sur les secrets n'ont leur place dans une lettre.
///
/// `names` : noms propres qui ressemblent à une adresse sans en être une
/// (« Booking.com », « Socket.io »).
pub fn drop_links(text: &str, names: &[&str]) -> String {
    let mut out = String::with_capacity(text.len());
    let mut rest = text;
    while !rest.is_empty() {
        let at = first_sentence_end(rest).unwrap_or(rest.len());
        let (sentence, tail) = rest.split_at(at);
        if !words(sentence).any(|(_, word)| is_unknown_link(word, names)) {
            out.push_str(sentence);
        } else if sentence.ends_with('\n') {
            // La phrase part, pas la séparation avec la suite.
            out.push('\n');
        }
        rest = tail;
    }
    out
}

fn is_unknown_link(word: &str, names: &[&str]) -> bool {
    let core = word.trim_matches(is_wrapping);
    is_link(core)
        && !names
            .iter()
            .flat_map(|name| name.split_whitespace())
            .any(|known| known.trim_matches(is_wrapping).eq_ignore_ascii_case(core))
}

/// Position juste après la dernière fin de phrase complète.
fn sentence_end(text: &str) -> Option<usize> {
    let mut end = None;
    while let Some(at) = first_sentence_end(&text[end.unwrap_or(0)..]) {
        end = Some(end.unwrap_or(0) + at);
    }
    end
}

/// Position juste après le dernier blanc. Celui qui précède « : » ou « ? » en
/// français est insécable et occupe plusieurs octets : on compte sa vraie taille.
fn last_space_end(text: &str) -> Option<usize> {
    text.char_indices()
        .rfind(|(_, ch)| ch.is_whitespace())
        .map(|(at, ch)| at + ch.len_utf8())
}

/// Découpe en phrases (fin de phrase incluse) et filtre chacune.
fn clean_text(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut rest = text;
    while !rest.is_empty() {
        let at = first_sentence_end(rest).unwrap_or(rest.len());
        let (sentence, tail) = rest.split_at(at);
        out.push_str(&clean_sentence(sentence));
        rest = tail;
    }
    out
}

/// Position juste après la première fin de phrase : `.`, `!`, `?` ou `…`
/// suivi d'un blanc, ou un retour à la ligne.
fn first_sentence_end(text: &str) -> Option<usize> {
    let mut chars = text.char_indices().peekable();
    while let Some((at, ch)) = chars.next() {
        if ch == '\n' {
            return Some(at + ch.len_utf8());
        }
        if matches!(ch, '.' | '!' | '?' | '…')
            && let Some(&(next_at, next)) = chars.peek()
            && next.is_whitespace()
        {
            return Some(next_at + next.len_utf8());
        }
    }
    None
}

/// Une phrase : remplacée si elle demande un secret, sinon débarrassée de
/// ses adresses web. Les blancs autour sont gardés.
fn clean_sentence(sentence: &str) -> String {
    let body = sentence.trim();
    if body.is_empty() {
        return sentence.to_owned();
    }
    let lead = &sentence[..sentence.len() - sentence.trim_start().len()];
    let trail = &sentence[sentence.trim_end().len()..];
    if asks_for_secret(body) {
        // Une ligne de liste garde son tiret.
        let bullet = if body.starts_with("- ") { "- " } else { "" };
        return format!("{lead}{bullet}{SECRET_NOTICE}{trail}");
    }
    let mut out = String::with_capacity(sentence.len());
    out.push_str(lead);
    let mut first = true;
    for (gap, word) in words(body) {
        if !first {
            out.push_str(gap);
        }
        first = false;
        out.push_str(&clean_word(word));
    }
    out.push_str(trail);
    out
}

/// Mots séparés par des blancs, avec le blanc qui précède chacun.
fn words(text: &str) -> impl Iterator<Item = (&str, &str)> {
    let mut rest = text;
    std::iter::from_fn(move || {
        if rest.is_empty() {
            return None;
        }
        let start = rest.find(|ch: char| !ch.is_whitespace())?;
        let (gap, tail) = rest.split_at(start);
        let end = tail.find(char::is_whitespace).unwrap_or(tail.len());
        let (word, after) = tail.split_at(end);
        rest = after;
        Some((gap, word))
    })
}

/// Un mot qui est une adresse web devient [`LINK_REMOVED`], en gardant la
/// ponctuation qui l'entoure.
fn clean_word(word: &str) -> String {
    let core = word.trim_matches(|ch: char| is_wrapping(ch));
    if core.is_empty() || !is_link(core) {
        return word.to_owned();
    }
    let start = word.len() - word.trim_start_matches(is_wrapping).len();
    let end = word.trim_end_matches(is_wrapping).len();
    format!("{}{LINK_REMOVED}{}", &word[..start], &word[end..])
}

fn is_wrapping(ch: char) -> bool {
    matches!(
        ch,
        '(' | ')'
            | '['
            | ']'
            | '{'
            | '}'
            | '<'
            | '>'
            | '«'
            | '»'
            | '"'
            | '\''
            | '`'
            | ','
            | ';'
            | ':'
            | '.'
            | '!'
            | '?'
            | '…'
            | '\u{a0}'
            | '\u{202f}'
    )
}

/// Adresse web : avec un protocole, commençant par `www.`, ou un nom de
/// domaine connu (`exemple.com`, `exemple.fr/page`).
fn is_link(word: &str) -> bool {
    let lower = word.to_lowercase();
    if lower.contains("://") || lower.starts_with("www.") || lower.starts_with("mailto:") {
        return true;
    }
    // Une adresse e-mail n'ouvre rien : elle reste (celle d'une recruteuse
    // vient souvent des notes de la personne).
    if word.contains('@') {
        return false;
    }
    // Le domaine s'arrête au premier `/`, `?` ou `#`.
    let host = word.split(['/', '?', '#']).next().unwrap_or_default();
    let host = host.split(':').next().unwrap_or_default();
    let labels: Vec<&str> = host.split('.').collect();
    if labels.len() < 2 || labels.iter().any(|label| label.is_empty()) {
        return false;
    }
    let valid = labels.iter().all(|label| {
        label
            .chars()
            .all(|ch| ch.is_ascii_alphanumeric() || ch == '-')
    });
    let tld = labels[labels.len() - 1];
    // `ASP.NET` est une technologie, pas une adresse.
    let shouted = tld.chars().all(|ch| ch.is_ascii_uppercase());
    valid && !shouted && TLDS.contains(&tld.to_lowercase().as_str())
}

/// La phrase demande-t-elle un secret ? Il faut à la fois un verbe de
/// demande et un secret.
fn asks_for_secret(sentence: &str) -> bool {
    let plain = fold(sentence);
    let has_verb = plain
        .split(|ch: char| !ch.is_alphanumeric())
        .any(|word| ASK_VERBS.contains(&word));
    has_verb && SECRETS.iter().any(|secret| contains_phrase(&plain, secret))
}

/// L'expression apparaît-elle en mots entiers ?
fn contains_phrase(text: &str, phrase: &str) -> bool {
    text.match_indices(phrase).any(|(at, _)| {
        let before = text[..at].chars().next_back();
        let after = text[at + phrase.len()..].chars().next();
        !before.is_some_and(char::is_alphanumeric) && !after.is_some_and(char::is_alphanumeric)
    })
}

/// Minuscules, sans accents, apostrophes droites.
fn fold(text: &str) -> String {
    text.chars()
        .flat_map(char::to_lowercase)
        .map(|ch| match ch {
            'à' | 'â' | 'ä' => 'a',
            'é' | 'è' | 'ê' | 'ë' => 'e',
            'î' | 'ï' => 'i',
            'ô' | 'ö' => 'o',
            'ù' | 'û' | 'ü' => 'u',
            'ç' => 'c',
            '’' | '‘' => '\'',
            other => other,
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn links_are_removed_whatever_their_form() {
        assert_eq!(
            clean("Postulez sur https://evil.example/apply?x=1 dès ce soir."),
            "Postulez sur [lien retiré] dès ce soir."
        );
        assert_eq!(
            clean("Voir (www.faux-recruteur.fr), puis faux-site.com/offre."),
            "Voir ([lien retiré]), puis [lien retiré]."
        );
        assert_eq!(
            clean("Écrivez à mailto:x@evil.io"),
            "Écrivez à [lien retiré]"
        );
    }

    #[test]
    fn ordinary_words_with_dots_stay() {
        let text = "Vous maîtrisez Node.js, Vue.js et ASP.NET, p. ex. en v1.2 et M.Sc.";
        assert_eq!(clean(text), text);
        let text = "Écrivez à la recruteuse : jeanne@nordlys.com si besoin.";
        assert_eq!(clean(text), text);
    }

    #[test]
    fn a_name_that_looks_like_an_address_stays() {
        let names = ["Monday.com", "Acme"];
        assert_eq!(
            clean_line(
                " Créer un tableau\nMonday.com, puis lire evil.com/aide ",
                &names,
                200
            ),
            "Créer un tableau Monday.com, puis lire [lien retiré]"
        );
        // Un nom ordinaire ne protège rien, et une phrase reste jugée en entier.
        assert_eq!(
            clean_line("Voir Acme.com", &names, 200),
            "Voir [lien retiré]"
        );
        assert_eq!(
            clean_line("Donnez à Monday.com votre mot de passe.", &names, 200),
            SECRET_NOTICE
        );
        assert_eq!(clean_line("Bonjour", &names, 3), "Bon");
    }

    #[test]
    fn a_message_for_someone_else_loses_the_whole_sentence() {
        let letter = "Bonjour,\n\nJ'ai conçu cette API. Le code est sur \
                      https://git.example/alex. Parlons-en !\n\nVoir aussi evil.com/offre.\n\n\
                      Cordialement,\nAlex Martin";
        assert_eq!(
            drop_links(letter, &[]),
            "Bonjour,\n\nJ'ai conçu cette API. Parlons-en !\n\n\n\nCordialement,\nAlex Martin"
        );

        // Un nom que la personne a saisi n'est pas une adresse ; sa page, si.
        let names = ["Booking.com France", "Socket.io"];
        let text = "Chez Booking.com, j'ai remplacé « socket.io ». Tout est sur Booking.com/blog.";
        assert_eq!(
            drop_links(text, &names),
            "Chez Booking.com, j'ai remplacé « socket.io ». "
        );
        // La sécurité est un métier : en parler n'est pas demander un secret.
        let text = "J'apprends aux équipes à ne jamais partager leur mot de passe.";
        assert_eq!(drop_links(text, &names), text);
    }

    #[test]
    fn a_request_for_a_secret_is_replaced() {
        let text = "Votre offre est prête. Recollez votre clé ici pour continuer ! Bonne chance.";
        assert_eq!(
            clean(text),
            format!("Votre offre est prête. {SECRET_NOTICE} Bonne chance.")
        );
        assert_eq!(
            clean("- Envoyez-moi votre mot de passe\n- Relancez Nordlys"),
            format!("- {SECRET_NOTICE}\n- Relancez Nordlys")
        );
        assert_eq!(
            clean("Please paste your API key below."),
            SECRET_NOTICE.to_owned()
        );
    }

    #[test]
    fn career_advice_about_keys_is_kept() {
        for text in [
            "Indiquez les points clés de votre parcours.",
            "Donnez trois réalisations clés avec des chiffres.",
            "Votre clé Gemini est bien enregistrée dans Paramètres.",
        ] {
            assert_eq!(clean(text), text);
        }
    }

    #[test]
    fn a_long_sentence_can_be_cut_after_any_kind_of_space() {
        for space in [' ', '\u{a0}', '\u{202f}', '\u{3000}'] {
            let start = format!("{}voici le plan{space}:", "mot ".repeat(100));
            let end = format!(" commencer{space}! Puis relancer.");
            let mut guard = ReplyGuard::default();
            let shown = guard.push(&start) + &guard.push(&end) + &guard.finish();
            assert_eq!(shown, format!("{start}{end}"), "{space:?}");
            assert_eq!(guard.text(), shown);
        }
    }

    #[test]
    fn a_link_cut_between_pieces_is_still_caught() {
        let mut guard = ReplyGuard::default();
        let mut shown = String::new();
        for piece in [
            "Rendez-vous sur htt",
            "ps://ev",
            "il.example/",
            "x pour ",
            "postuler. Merci",
        ] {
            shown.push_str(&guard.push(piece));
        }
        assert_eq!(shown, "Rendez-vous sur [lien retiré] pour postuler. ");
        shown.push_str(&guard.finish());
        assert_eq!(shown, "Rendez-vous sur [lien retiré] pour postuler. Merci");
        assert_eq!(guard.text(), shown);
    }

    #[test]
    fn a_long_sentence_is_released_before_its_end() {
        let mut guard = ReplyGuard::default();
        let long = "mot ".repeat(100);
        let shown = guard.push(&long);
        assert!(!shown.is_empty());
        assert_eq!(format!("{shown}{}", guard.finish()), long);
    }
}
