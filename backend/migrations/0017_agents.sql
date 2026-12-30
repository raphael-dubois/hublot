-- 0017 : les agents que la personne laisse entrer dans Hublot (ChatGPT, Claude, Muse ou
-- un programme à elle), leurs clés, leurs visites et les mots qu'ils laissent.

CREATE TABLE agents (
    id               uuid PRIMARY KEY,
    user_id          uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    -- Nom annoncé par l'agent, que la personne peut changer.
    name             text NOT NULL,
    -- Identité du programme (`client_id` OAuth). NULL : il entre avec une clé d'accès.
    client_id        text,
    -- Site où Hublot envoie son accord. `localhost` : l'ordinateur de la personne.
    host             text,
    -- Droits en plus de la lecture des offres.
    can_write        boolean NOT NULL,
    can_read_profile boolean NOT NULL,
    created_at       timestamptz NOT NULL,
    -- Accès coupé : ses mots restent, il n'entre plus.
    revoked_at       timestamptz,
    CHECK ((client_id IS NULL) = (host IS NULL)),
    -- Le même programme accepté deux fois reste un seul agent.
    UNIQUE (user_id, client_id)
);

-- De quoi entrer. Seule l'empreinte SHA-256 est gardée, jamais la valeur.
CREATE TABLE agent_secrets (
    secret_hash    bytea PRIMARY KEY,
    agent_id       uuid NOT NULL REFERENCES agents (id) ON DELETE CASCADE,
    -- Tout ce qui vient d'un même accord : un vol se coupe d'un coup.
    grant_id       uuid NOT NULL,
    -- `key` : clé d'accès, sans fin. `code` : accord à échanger. `access` : une heure
    -- d'accès. `refresh` : de quoi en redemander.
    kind           text NOT NULL CHECK (kind IN ('key', 'code', 'access', 'refresh')),
    -- Ce que l'échange d'un code doit retrouver à l'identique.
    redirect_uri   text,
    code_challenge text,
    expires_at     timestamptz,
    -- Code ou renouvellement déjà échangé : une seconde fois, c'est un vol.
    used_at        timestamptz,
    CHECK ((kind = 'key') = (expires_at IS NULL)),
    CHECK ((kind = 'code') = (redirect_uri IS NOT NULL)),
    CHECK ((kind = 'code') = (code_challenge IS NOT NULL))
);
CREATE INDEX agent_secrets_agent_id_idx ON agent_secrets (agent_id);

-- Visites : plusieurs demandes rapprochées n'en font qu'une.
CREATE TABLE agent_visits (
    id         uuid PRIMARY KEY,
    agent_id   uuid NOT NULL REFERENCES agents (id) ON DELETE CASCADE,
    started_at timestamptz NOT NULL,
    ended_at   timestamptz NOT NULL,
    -- Offres lues, chacune une seule fois. Elles peuvent avoir disparu depuis.
    offers     uuid[] NOT NULL DEFAULT '{}',
    -- Mots laissés.
    words      integer NOT NULL DEFAULT 0
);
CREATE INDEX agent_visits_agent_id_idx ON agent_visits (agent_id, ended_at DESC);

-- Mots laissés à la personne, sur une offre ou sur une candidature : un seul par agent
-- et par sujet.
CREATE TABLE agent_words (
    id             uuid PRIMARY KEY,
    agent_id       uuid NOT NULL REFERENCES agents (id) ON DELETE CASCADE,
    offer_id       uuid REFERENCES job_offers (id) ON DELETE CASCADE,
    application_id uuid REFERENCES applications (id) ON DELETE CASCADE,
    text           text NOT NULL,
    created_at     timestamptz NOT NULL,
    -- NULL tant que la personne ne l'a pas lu.
    seen_at        timestamptz,
    CHECK (num_nonnulls(offer_id, application_id) = 1),
    UNIQUE (agent_id, offer_id),
    UNIQUE (agent_id, application_id)
);
CREATE INDEX agent_words_offer_id_idx ON agent_words (offer_id);
CREATE INDEX agent_words_application_id_idx ON agent_words (application_id);
