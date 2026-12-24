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
/// Nombre maximal de compétences travaillées par simulation.
pub const MAX_FOCUS_SKILLS: usize = 3;

/// Compétence visée par une question : sa place dans `focus_skills`, ou `None`
/// si la question reste générale.
///
/// L'accueil, puis une question sur quatre, restent générales : l'entretien
/// garde l'air d'un vrai. Les autres, toujours majoritaires, passent d'une
/// compétence à la suivante. Hublot choisit ici plutôt que l'IA : aucune
/// compétence n'est oubliée, et le mode démo suit le même déroulé.
pub fn focus_of(question_index: i32, focus_count: usize) -> Option<usize> {
    if focus_count == 0 || question_index % 4 == 0 {
        return None;
    }
    // Rang de la question parmi celles qui visent une compétence.
    let rank = question_index - question_index / 4 - 1;
    Some(usize::try_from(rank).ok()? % focus_count)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn most_questions_target_the_chosen_skills_in_turn() {
        let plan = |questions: i32, skills: usize| -> Vec<Option<usize>> {
            (0..questions).map(|i| focus_of(i, skills)).collect()
        };
        assert_eq!(plan(3, 1), [None, Some(0), Some(0)]);
        assert_eq!(plan(6, 3), [None, Some(0), Some(1), Some(2), None, Some(0)]);
        for questions in MIN_QUESTIONS..=MAX_QUESTIONS {
            for skills in 1..=MAX_FOCUS_SKILLS {
                let targeted: Vec<usize> = plan(questions, skills).into_iter().flatten().collect();
                assert!(
                    targeted.len() * 2 > questions as usize,
                    "{targeted:?} is not the majority of {questions} questions"
                );
                // Chaque compétence a sa question dès que leur nombre le permet.
                let all = (0..skills).all(|skill| targeted.contains(&skill));
                assert!(all || targeted.len() < skills, "{targeted:?} / {skills}");
            }
        }
    }

    #[test]
    fn without_a_chosen_skill_every_question_stays_general() {
        assert!((0..MAX_QUESTIONS).all(|i| focus_of(i, 0).is_none()));
    }
}
