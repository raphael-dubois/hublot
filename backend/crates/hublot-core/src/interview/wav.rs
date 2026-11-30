//! Fichiers WAV : vérification des réponses audio et emballage de la voix.
//!
//! - **Réponses du candidat** : le contrat impose du WAV PCM 16 bits, mono,
//!   16 kHz. On lit l'en-tête RIFF/WAVE (chunks `fmt ` et `data`) ; tout autre
//!   format est refusé (`415 UNSUPPORTED_MEDIA`).
//! - **Voix du recruteur** : la synthèse vocale de Gemini renvoie du PCM brut
//!   (16 bits little-endian, 24 kHz, mono). Le navigateur ne sait pas le lire
//!   tel quel : on ajoute l'en-tête WAV de 44 octets devant.

use crate::error::{CoreError, CoreResult};

/// Fréquence d'échantillonnage exigée pour les réponses (Hz).
pub const ANSWER_SAMPLE_RATE: u32 = 16_000;
/// Fréquence de la voix produite par Gemini TTS (Hz).
pub const TTS_SAMPLE_RATE: u32 = 24_000;

/// Informations lues dans l'en-tête d'un fichier WAV.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct WavInfo {
    /// 1 = PCM non compressé.
    pub audio_format: u16,
    pub channels: u16,
    pub sample_rate: u32,
    pub bits_per_sample: u16,
    /// Taille des échantillons (chunk `data`), bornée à la taille du fichier.
    pub data_len: usize,
}

impl WavInfo {
    /// Durée de l'enregistrement en millisecondes.
    pub fn duration_ms(&self) -> u64 {
        let bytes_per_second = u64::from(self.sample_rate)
            * u64::from(self.channels)
            * u64::from(self.bits_per_sample / 8);
        if bytes_per_second == 0 {
            return 0;
        }
        self.data_len as u64 * 1000 / bytes_per_second
    }
}

/// Lit l'en-tête d'un fichier WAV ; `None` si ce n'est pas un WAV lisible.
pub fn parse_header(bytes: &[u8]) -> Option<WavInfo> {
    if bytes.len() < 12 || &bytes[0..4] != b"RIFF" || &bytes[8..12] != b"WAVE" {
        return None;
    }
    let mut format: Option<(u16, u16, u32, u16)> = None;
    let mut offset = 12;
    while offset + 8 <= bytes.len() {
        let id = &bytes[offset..offset + 4];
        let size = u32::from_le_bytes(bytes[offset + 4..offset + 8].try_into().ok()?) as usize;
        let body = offset + 8;
        if id == b"fmt " {
            if size < 16 || body + 16 > bytes.len() {
                return None;
            }
            let field = |start: usize, len: usize| &bytes[body + start..body + start + len];
            format = Some((
                u16::from_le_bytes(field(0, 2).try_into().ok()?),
                u16::from_le_bytes(field(2, 2).try_into().ok()?),
                u32::from_le_bytes(field(4, 4).try_into().ok()?),
                u16::from_le_bytes(field(14, 2).try_into().ok()?),
            ));
        } else if id == b"data" {
            let (audio_format, channels, sample_rate, bits_per_sample) = format?;
            // Certains enregistreurs écrivent une taille fictive (0xFFFFFFFF) :
            // on se limite à ce qui est réellement présent.
            let data_len = size.min(bytes.len() - body);
            return Some(WavInfo {
                audio_format,
                channels,
                sample_rate,
                bits_per_sample,
                data_len,
            });
        }
        // Les chunks sont alignés sur 2 octets.
        offset = body.checked_add(size)?.checked_add(size % 2)?;
    }
    None
}

/// Vérifie qu'une réponse audio respecte le format du contrat :
/// WAV PCM 16 bits, mono, 16 kHz. Sinon `415 UNSUPPORTED_MEDIA`.
pub fn validate_answer_audio(bytes: &[u8]) -> CoreResult<WavInfo> {
    match parse_header(bytes) {
        Some(info)
            if info.audio_format == 1
                && info.channels == 1
                && info.sample_rate == ANSWER_SAMPLE_RATE
                && info.bits_per_sample == 16 =>
        {
            Ok(info)
        }
        _ => Err(CoreError::UnsupportedMedia),
    }
}

/// Emballe du PCM 16 bits little-endian mono dans un fichier WAV complet.
pub fn wrap_pcm16_mono(pcm: &[u8], sample_rate: u32) -> Vec<u8> {
    let data_len = pcm.len() as u32;
    let byte_rate = sample_rate * 2;
    let mut wav = Vec::with_capacity(44 + pcm.len());
    wav.extend_from_slice(b"RIFF");
    wav.extend_from_slice(&(36 + data_len).to_le_bytes());
    wav.extend_from_slice(b"WAVE");
    wav.extend_from_slice(b"fmt ");
    wav.extend_from_slice(&16u32.to_le_bytes()); // taille du chunk fmt
    wav.extend_from_slice(&1u16.to_le_bytes()); // PCM
    wav.extend_from_slice(&1u16.to_le_bytes()); // mono
    wav.extend_from_slice(&sample_rate.to_le_bytes());
    wav.extend_from_slice(&byte_rate.to_le_bytes());
    wav.extend_from_slice(&2u16.to_le_bytes()); // alignement d'un échantillon
    wav.extend_from_slice(&16u16.to_le_bytes()); // bits par échantillon
    wav.extend_from_slice(b"data");
    wav.extend_from_slice(&data_len.to_le_bytes());
    wav.extend_from_slice(pcm);
    wav
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn wrapped_pcm_has_a_valid_header() {
        let pcm = [0u8; 48_000]; // 1 s à 24 kHz, 16 bits
        let wav = wrap_pcm16_mono(&pcm, TTS_SAMPLE_RATE);
        assert_eq!(wav.len(), 44 + pcm.len());
        assert_eq!(&wav[0..4], b"RIFF");
        assert_eq!(&wav[8..12], b"WAVE");
        let info = parse_header(&wav).unwrap();
        assert_eq!(info.audio_format, 1);
        assert_eq!(info.channels, 1);
        assert_eq!(info.sample_rate, 24_000);
        assert_eq!(info.bits_per_sample, 16);
        assert_eq!(info.data_len, 48_000);
        assert_eq!(info.duration_ms(), 1_000);
    }

    #[test]
    fn answers_must_be_16khz_mono_pcm16() {
        let good = wrap_pcm16_mono(&[0u8; 32_000], ANSWER_SAMPLE_RATE);
        assert_eq!(validate_answer_audio(&good).unwrap().duration_ms(), 1_000);

        let wrong_rate = wrap_pcm16_mono(&[0u8; 100], 44_100);
        assert!(matches!(
            validate_answer_audio(&wrong_rate),
            Err(CoreError::UnsupportedMedia)
        ));
        assert!(validate_answer_audio(b"ID3\x04 this is an mp3").is_err());
        assert!(validate_answer_audio(b"RIFF").is_err());
        assert!(validate_answer_audio(&[]).is_err());
    }

    #[test]
    fn extra_chunks_before_data_are_skipped() {
        let mut wav = wrap_pcm16_mono(&[1, 2, 3, 4], ANSWER_SAMPLE_RATE);
        // Insère un chunk « LIST » de 3 octets (+1 de bourrage) avant « data ».
        let list = [b"LIST".as_slice(), &3u32.to_le_bytes(), &[9, 9, 9, 0]].concat();
        wav.splice(36..36, list);
        let info = parse_header(&wav).unwrap();
        assert_eq!(info.data_len, 4);
    }
}
