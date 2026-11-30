-- 0004 : entretiens réels déclarés et simulations orales tour par tour.

CREATE TABLE real_interviews (
    id              uuid PRIMARY KEY,
    user_id         uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    application_id  uuid REFERENCES applications (id) ON DELETE SET NULL,
    -- Recopiée depuis la candidature si elle n'est pas fournie : reste lisible
    -- même si la candidature est supprimée plus tard.
    company         text NOT NULL,
    date            date NOT NULL,
    round_number    integer NOT NULL DEFAULT 1 CHECK (round_number BETWEEN 1 AND 20),
    kind            text NOT NULL
        CHECK (kind IN ('hr', 'technical', 'manager', 'case_study', 'other')),
    questions_asked text,
    went_well       text,
    went_badly      text,
    feeling         smallint CHECK (feeling BETWEEN 1 AND 5),
    outcome         text NOT NULL DEFAULT 'pending'
        CHECK (outcome IN ('pending', 'next_round', 'rejected', 'offer')),
    created_at      timestamptz NOT NULL DEFAULT now(),
    updated_at      timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX real_interviews_user_id_idx ON real_interviews (user_id, date DESC);
CREATE INDEX real_interviews_application_id_idx ON real_interviews (application_id);

CREATE TABLE mock_interviews (
    id             uuid PRIMARY KEY,
    user_id        uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    application_id uuid REFERENCES applications (id) ON DELETE SET NULL,
    kind           text NOT NULL
        CHECK (kind IN ('hr', 'technical', 'mixed', 'annual_review', 'salary_negotiation')),
    difficulty     text NOT NULL DEFAULT 'standard'
        CHECK (difficulty IN ('easy', 'standard', 'hard')),
    question_count integer NOT NULL CHECK (question_count BETWEEN 3 AND 12),
    language       text NOT NULL DEFAULT 'fr' CHECK (language IN ('fr', 'en')),
    -- 1, ou « dernier tour réel de la même candidature + 1 ».
    target_round   integer NOT NULL DEFAULT 1 CHECK (target_round >= 1),
    -- Personnage fictif { name, role } choisi selon le type d'entretien.
    interviewer    jsonb NOT NULL,
    status         text NOT NULL DEFAULT 'in_progress'
        CHECK (status IN ('in_progress', 'completed', 'abandoned')),
    current_index  integer NOT NULL DEFAULT 0 CHECK (current_index >= 0),
    overall_score  integer CHECK (overall_score BETWEEN 0 AND 100),
    -- Évaluation finale (grille fixe), NULL tant que l'entretien n'est pas terminé.
    evaluation     jsonb,
    started_at     timestamptz NOT NULL DEFAULT now(),
    ended_at       timestamptz
);

CREATE INDEX mock_interviews_user_id_idx ON mock_interviews (user_id, started_at DESC);
CREATE INDEX mock_interviews_completed_idx ON mock_interviews (user_id, ended_at)
    WHERE status = 'completed';

-- Un échange question / réponse. L'audio des réponses n'est JAMAIS stocké :
-- seule la transcription l'est.
CREATE TABLE mock_interview_turns (
    interview_id       uuid NOT NULL REFERENCES mock_interviews (id) ON DELETE CASCADE,
    turn_index         integer NOT NULL CHECK (turn_index >= 0),
    question_text      text NOT NULL,
    answer_transcript  text,
    answer_mode        text CHECK (answer_mode IN ('voice', 'text')),
    answer_duration_ms integer CHECK (answer_duration_ms >= 0),
    -- Note interne courte du recruteur IA (jamais exposée par l'API).
    interviewer_note   text,
    asked_at           timestamptz NOT NULL DEFAULT now(),
    answered_at        timestamptz,
    PRIMARY KEY (interview_id, turn_index)
);
