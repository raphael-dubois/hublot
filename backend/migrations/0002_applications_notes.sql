-- 0002 : candidatures et journal de bord (notes).

CREATE TABLE applications (
    id             uuid PRIMARY KEY,
    user_id        uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    company        text NOT NULL,
    job_title      text NOT NULL,
    contract_type  text
        CHECK (contract_type IN ('cdi', 'cdd', 'internship', 'apprenticeship', 'freelance', 'other')),
    source         text
        CHECK (source IN ('linkedin', 'indeed', 'welcome_to_the_jungle', 'company_site', 'referral', 'other')),
    offer_url      text,
    offer_text     text,
    location       text,
    remote_policy  text
        CHECK (remote_policy IN ('onsite', 'hybrid', 'remote')),
    salary         text,
    status         text NOT NULL DEFAULT 'wishlist'
        CHECK (status IN ('wishlist', 'applied', 'interview', 'offer', 'rejected', 'accepted')),
    applied_at     date,
    follow_up_at   date,
    notes          text,
    -- Dernière analyse IA de l'offre (MatchAnalysis), NULL tant qu'elle n'a pas été demandée.
    match_analysis jsonb,
    created_at     timestamptz NOT NULL DEFAULT now(),
    updated_at     timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX applications_user_id_idx ON applications (user_id);
-- Tableau de bord : relances dues (statut `applied`, date dépassée).
CREATE INDEX applications_follow_up_idx ON applications (user_id, follow_up_at)
    WHERE status = 'applied';

CREATE TABLE notes (
    id                   uuid PRIMARY KEY,
    user_id              uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    title                text NOT NULL,
    content              text NOT NULL,
    kind                 text NOT NULL DEFAULT 'general'
        CHECK (kind IN ('work_journal', 'interview_prep', 'application', 'general')),
    -- Supprimer la candidature détache la note au lieu de la supprimer.
    application_id       uuid REFERENCES applications (id) ON DELETE SET NULL,
    -- Une note privée n'est JAMAIS envoyée à l'IA, dans aucun contexte.
    is_private           boolean NOT NULL DEFAULT false,
    tags                 text[] NOT NULL DEFAULT '{}',
    stories_extracted_at timestamptz,
    created_at           timestamptz NOT NULL DEFAULT now(),
    updated_at           timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX notes_user_id_idx ON notes (user_id, updated_at DESC);
CREATE INDEX notes_application_id_idx ON notes (application_id);
