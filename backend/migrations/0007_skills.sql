-- 0007 : socle du sprint P9, compétences et IA automatique.

-- Recherches sans tenir compte des accents (extension fournie avec PostgreSQL).
CREATE EXTENSION IF NOT EXISTS unaccent;

-- Vrai quand l'annonce a été ajoutée ou modifiée depuis sa dernière analyse.
ALTER TABLE applications ADD COLUMN analysis_todo boolean NOT NULL DEFAULT false;

-- Les analyses faites avant cette version ne listent pas les compétences
-- demandées : chaque annonce déjà enregistrée est à relire.
UPDATE applications SET analysis_todo = true WHERE offer_text IS NOT NULL;

-- L'interface lance l'IA sans clic (analyse des annonces, comparaisons…).
ALTER TABLE ai_settings ADD COLUMN auto_analysis boolean NOT NULL DEFAULT true;

-- Compétences dont la personne a choisi le statut. Les autres sont déduites du
-- profil, des réalisations et des annonces, sans rien enregistrer.
CREATE TABLE tracked_skills (
    user_id    uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    -- Nom normalisé, identique dans tout Hublot (`domain::skill::skill_key`).
    key        text NOT NULL,
    name       text NOT NULL,
    status     text NOT NULL
        CHECK (status IN ('to_learn', 'learning', 'acquired', 'ignored')),
    -- Plan d'apprentissage { steps: [{ title, detail, done }], generated_at }.
    plan       jsonb,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, key)
);

-- Nouvelles pages depuis lesquelles on peut écrire à Hublot, l'assistant.
ALTER TABLE assistant_messages DROP CONSTRAINT assistant_messages_page_check;
ALTER TABLE assistant_messages ADD CONSTRAINT assistant_messages_page_check
    CHECK (page IN ('dashboard', 'applications', 'application', 'comparison', 'journal',
                    'memory', 'skills', 'interviews', 'interview_results', 'settings',
                    'other'));
