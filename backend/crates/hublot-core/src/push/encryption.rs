//! Chiffrement d'une notification pour un appareil (RFC 8291).
//!
//! Le message passe par le service de notifications du navigateur, qui le transporte
//! sans pouvoir le lire : seul l'appareil a la clé. Le résultat suit la RFC 8188
//! (`aes128gcm`) : un en-tête, puis le texte chiffré, en un seul morceau.

use ring::aead::{AES_128_GCM, Aad, LessSafeKey, Nonce, UnboundKey};
use ring::agreement::{ECDH_P256, EphemeralPrivateKey, UnparsedPublicKey, agree_ephemeral};
use ring::error::Unspecified;
use ring::hmac;
use ring::rand::SystemRandom;

/// Taille annoncée d'un morceau : celle du plus grand message qu'un service accepte.
const RECORD_SIZE: u32 = 4096;
/// Octet qui termine le dernier morceau.
const LAST_RECORD: u8 = 2;

/// Chiffre `text` pour l'appareil. Échoue si `public_key` n'est pas une clé P-256.
///
/// `public_key` et `auth` viennent du navigateur (`p256dh` et `auth`). La clé qui leur
/// répond et le sel sont neufs à chaque message : deux textes identiques ne se
/// ressemblent pas une fois chiffrés.
pub fn encrypt(text: &[u8], public_key: &[u8], auth: &[u8]) -> Result<Vec<u8>, Unspecified> {
    let our_key = EphemeralPrivateKey::generate(&ECDH_P256, &SystemRandom::new())?;
    let our_public_key = our_key.compute_public_key()?;
    let device = UnparsedPublicKey::new(&ECDH_P256, public_key);
    let shared = agree_ephemeral(our_key, &device, <[u8]>::to_vec)?;
    let input = input_key(&shared, auth, public_key, our_public_key.as_ref());
    seal(text, &input, our_public_key.as_ref(), rand::random())
}

/// Clé de départ (`IKM`) : le secret partagé avec l'appareil, mêlé à son secret `auth`
/// et aux deux clés publiques (RFC 8291, section 3.4).
fn input_key(shared: &[u8], auth: &[u8], device: &[u8], ours: &[u8]) -> [u8; 32] {
    let key = hmac_sha256(auth, &[shared]);
    hmac_sha256(&key, &[b"WebPush: info\0", device, ours, &[1]])
}

/// Écrit le message chiffré : sel, taille d'un morceau, notre clé publique, texte.
fn seal(
    text: &[u8],
    input: &[u8],
    our_public_key: &[u8],
    salt: [u8; 16],
) -> Result<Vec<u8>, Unspecified> {
    let (key, nonce) = content_key(input, &salt);
    let key = LessSafeKey::new(UnboundKey::new(&AES_128_GCM, &key)?);
    let mut content = [text, &[LAST_RECORD]].concat();
    key.seal_in_place_append_tag(
        Nonce::assume_unique_for_key(nonce),
        Aad::empty(),
        &mut content,
    )?;
    let key_length = u8::try_from(our_public_key.len()).map_err(|_| Unspecified)?;
    Ok([
        &salt[..],
        &RECORD_SIZE.to_be_bytes(),
        &[key_length],
        our_public_key,
        &content,
    ]
    .concat())
}

/// Clé et nonce du contenu (RFC 8188, sections 2.2 et 2.3).
///
/// C'est HKDF (RFC 5869) : un premier HMAC mêle le sel, un second donne chaque valeur.
/// Aucune ne dépasse 32 octets, donc un seul tour suffit : l'octet 1 final le numérote.
fn content_key(input: &[u8], salt: &[u8]) -> ([u8; 16], [u8; 12]) {
    let secret = hmac_sha256(salt, &[input]);
    let key = hmac_sha256(&secret, &[b"Content-Encoding: aes128gcm\0", &[1]]);
    let nonce = hmac_sha256(&secret, &[b"Content-Encoding: nonce\0", &[1]]);
    (start(&key), start(&nonce))
}

/// Les premiers octets d'une empreinte.
fn start<const N: usize>(bytes: &[u8; 32]) -> [u8; N] {
    std::array::from_fn(|index| bytes[index])
}

fn hmac_sha256(key: &[u8], parts: &[&[u8]]) -> [u8; 32] {
    let mut context = hmac::Context::with_key(&hmac::Key::new(hmac::HMAC_SHA256, key));
    for part in parts {
        context.update(part);
    }
    context
        .sign()
        .as_ref()
        .try_into()
        .expect("HMAC-SHA-256 gives 32 bytes")
}

#[cfg(test)]
mod tests {
    use base64::Engine;
    use base64::engine::general_purpose::URL_SAFE_NO_PAD as BASE64;

    use super::*;

    fn bytes(encoded: &str) -> Vec<u8> {
        BASE64.decode(encoded).unwrap()
    }

    /// L'exemple de la RFC 8291 (section 5), avec les valeurs intermédiaires de son
    /// annexe A : le secret partagé, puis chaque étape jusqu'au message complet.
    #[test]
    fn the_example_of_the_rfc_gives_the_same_message() {
        let text = b"When I grow up, I want to be a watermelon";
        let auth = bytes("BTBZMqHH6r4Tts7J_aSIgg");
        let device = bytes(
            "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4",
        );
        let ours = bytes(
            "BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8",
        );
        let salt = bytes("DGv6ra1nlYgDCS1FRnbzlw");
        let shared = bytes("kyrL1jIIOHEzg3sM2ZWRHDRB62YACZhhSlknJ672kSs");

        let combined = hmac_sha256(&auth, &[&shared]);
        assert_eq!(
            BASE64.encode(combined),
            "Snr3JMxaHVDXHWJn5wdC52WjpCtd2EIEGBykDcZW32k"
        );
        let input = input_key(&shared, &auth, &device, &ours);
        assert_eq!(
            BASE64.encode(input),
            "S4lYMb_L0FxCeq0WhDx813KgSYqU26kOyzWUdsXYyrg"
        );
        let secret = hmac_sha256(&salt, &[&input]);
        assert_eq!(
            BASE64.encode(secret),
            "09_eUZGrsvxChDCGRCdkLiDXrReGOEVeSCdCcPBSJSc"
        );
        let (key, nonce) = content_key(&input, &salt);
        assert_eq!(BASE64.encode(key), "oIhVW04MRdy2XN9CiKLxTg");
        assert_eq!(BASE64.encode(nonce), "4h_95klXJ5E_qnoN");

        let message = seal(text, &input, &ours, salt.try_into().unwrap()).unwrap();
        assert_eq!(
            BASE64.encode(message),
            "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27ml\
             mlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPT\
             pK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN"
        );
    }

    /// Ce que l'appareil en lit est vérifié avec les routes (`tests/common/delivery.rs`).
    #[test]
    fn the_same_text_never_gives_the_same_message() {
        let key = EphemeralPrivateKey::generate(&ECDH_P256, &SystemRandom::new()).unwrap();
        let public_key = key.compute_public_key().unwrap();
        let message = || encrypt(b"text", public_key.as_ref(), &[7; 16]).unwrap();
        assert_ne!(message(), message());
    }

    #[test]
    fn a_key_that_is_not_on_the_curve_is_refused() {
        assert!(encrypt(b"text", &[4; 65], &[0; 16]).is_err());
        assert!(encrypt(b"text", b"short", &[0; 16]).is_err());
    }
}
