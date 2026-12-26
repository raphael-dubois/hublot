-- 0013 : recherche d'offres d'emploi.

-- Ce que la personne cherche : une seule recherche par compte.
CREATE TABLE job_searches (
    user_id            uuid PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
    query              text NOT NULL,
    place              text,
    contract_type      text
        CHECK (contract_type IN ('cdi', 'cdd', 'internship', 'apprenticeship',
                                 'freelance', 'other')),
    posted_within_days integer NOT NULL CHECK (posted_within_days IN (1, 7, 30)),
    -- Vrai si le service en connaît plus que Hublot n'en garde.
    truncated          boolean NOT NULL,
    searched_at        timestamptz NOT NULL DEFAULT now()
);

-- Offres trouvées par cette recherche. Elles sont gardées parce que le service
-- qui les donne est parfois indisponible, et remplacées à chaque recherche.
CREATE TABLE job_offers (
    id            uuid PRIMARY KEY,
    user_id       uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    -- Identifiant chez le service.
    external_id   text NOT NULL,
    title         text NOT NULL,
    company       text NOT NULL,
    location      text,
    contract_type text
        CHECK (contract_type IN ('cdi', 'cdd', 'internship', 'apprenticeship',
                                 'freelance', 'other')),
    remote_policy text CHECK (remote_policy IN ('onsite', 'hybrid', 'remote')),
    salary        text,
    -- Site où l'offre a été vue, et la source de la candidature qui en vient.
    site          text NOT NULL,
    source        text NOT NULL
        CHECK (source IN ('linkedin', 'indeed', 'welcome_to_the_jungle', 'company_site',
                          'referral', 'other')),
    url           text NOT NULL,
    offer_text    text NOT NULL,
    posted_on     date,
    -- Faux pour une offre proche de la recherche.
    exact         boolean NOT NULL,
    -- Vrai quand la personne a ouvert la page depuis l'arrivée de l'offre.
    seen          boolean NOT NULL,
    -- Écartée : gardée sans son texte, pour ne pas la proposer de nouveau.
    hidden        boolean NOT NULL DEFAULT false,
    found_at      timestamptz NOT NULL DEFAULT now(),
    UNIQUE (user_id, external_id)
);

-- Nouvelle page depuis laquelle on peut écrire à Hublot, l'assistant.
ALTER TABLE assistant_messages DROP CONSTRAINT assistant_messages_page_check;
ALTER TABLE assistant_messages ADD CONSTRAINT assistant_messages_page_check
    CHECK (page IN ('dashboard', 'offers', 'applications', 'application', 'comparison',
                    'journal', 'memory', 'skills', 'interviews', 'interview_results',
                    'settings', 'other'));
