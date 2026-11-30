-- 0001 : comptes, sessions et profils.
--
-- Conventions communes à toutes les migrations :
-- - identifiants UUID v4 générés par l'application (pas d'extension requise) ;
-- - énumérations stockées en `text` avec une contrainte CHECK (lisible, simple à faire évoluer) ;
-- - `updated_at` est mis à jour par l'application, pas par un trigger ;
-- - toute donnée appartient à un utilisateur : suppression en cascade depuis `users`.

CREATE TABLE users (
    id                   uuid PRIMARY KEY,
    -- Toujours stocké en minuscules par l'application.
    email                text NOT NULL,
    -- NULL pour un compte créé uniquement via LinkedIn.
    password_hash        text,
    display_name         text NOT NULL,
    avatar_url           text,
    -- Identifiant OpenID Connect (`sub`) du compte LinkedIn lié.
    linkedin_sub         text UNIQUE,
    onboarding_completed boolean NOT NULL DEFAULT false,
    created_at           timestamptz NOT NULL DEFAULT now(),
    updated_at           timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX users_email_key ON users (lower(email));

-- Sessions côté serveur : seul le hash SHA-256 du jeton est stocké.
-- Une fuite de la table ne permet donc pas de se connecter.
CREATE TABLE sessions (
    token_hash bytea PRIMARY KEY,
    user_id    uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    created_at timestamptz NOT NULL DEFAULT now(),
    expires_at timestamptz NOT NULL
);

CREATE INDEX sessions_user_id_idx ON sessions (user_id);
CREATE INDEX sessions_expires_at_idx ON sessions (expires_at);

-- Profil professionnel (relation 1-1 avec `users`), créé vide à l'inscription.
CREATE TABLE profiles (
    user_id            uuid PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
    situation          text NOT NULL DEFAULT 'job_seeking'
        CHECK (situation IN ('student', 'job_seeking', 'employed', 'career_change')),
    contract_types     text[] NOT NULL DEFAULT '{}'
        CHECK (contract_types <@ ARRAY['cdi', 'cdd', 'internship', 'apprenticeship', 'freelance', 'other']::text[]),
    target_role        text,
    experience_level   text
        CHECK (experience_level IN ('none', 'junior', 'intermediate', 'senior')),
    location           text,
    skills             text[] NOT NULL DEFAULT '{}',
    -- [{ title, company, start_date "YYYY-MM", end_date, description }]
    experiences        jsonb NOT NULL DEFAULT '[]',
    -- [{ degree, school, year }]
    education          jsonb NOT NULL DEFAULT '[]',
    summary            text,
    -- { title, company, since "YYYY-MM" } ou NULL
    current_job        jsonb,
    interview_language text NOT NULL DEFAULT 'fr'
        CHECK (interview_language IN ('fr', 'en')),
    updated_at         timestamptz NOT NULL DEFAULT now()
);
