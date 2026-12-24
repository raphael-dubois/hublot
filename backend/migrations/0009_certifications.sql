-- 0009 : certifications conseillées, préparées et obtenues.

-- Catalogue commun à tous les comptes : le Répertoire spécifique de France
-- compétences et la liste mondiale de Hublot. L'API le remplit à son démarrage
-- et le met à jour chaque semaine (`hublot-core`, module `registry`).
CREATE TABLE certifications (
    -- Numéro de la fiche au registre (« RS7229 »), ou nom court de la liste de Hublot.
    id          text PRIMARY KEY,
    source      text NOT NULL CHECK (source IN ('france_competences', 'hublot')),
    title       text NOT NULL,
    issuer      text,
    url         text NOT NULL,
    topics      text[] NOT NULL,
    valid_until date,
    -- Organismes habilités à y préparer : une mesure de sa notoriété, et de la
    -- facilité à trouver où la passer.
    partners    integer NOT NULL,
    -- Une certification sortie du registre reste ici : une personne peut
    -- l'avoir obtenue.
    active      boolean NOT NULL DEFAULT true,
    -- Racines françaises des mots du titre et des thèmes, pour les conseils.
    roots       text[] NOT NULL,
    -- Titre, organisme et thèmes en minuscules, sans accent, pour la recherche.
    search_text text NOT NULL
);

-- Thèmes de chaque métier du registre national. Ils traduisent un poste visé
-- (« Cariste ») dans les mots des certifications (« Chariot automoteur »).
CREATE TABLE registry_jobs (
    title  text PRIMARY KEY,
    topics text[] NOT NULL,
    roots  text[] NOT NULL
);

-- Date des données de chaque source, et prochaine visite au registre.
CREATE TABLE certification_sources (
    source        text PRIMARY KEY CHECK (source IN ('france_competences', 'hublot')),
    published_on  date NOT NULL,
    next_check_at timestamptz NOT NULL DEFAULT now()
);

-- Certifications d'une personne.
CREATE TABLE user_certifications (
    user_id          uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    certification_id text NOT NULL REFERENCES certifications (id),
    status           text NOT NULL
        CHECK (status IN ('suggested', 'planned', 'passed', 'dismissed')),
    -- Pourquoi l'IA la conseille. NULL si la personne l'a ajoutée elle-même.
    reason           text,
    -- Compétences de la personne qu'elle prouve.
    skills           text[] NOT NULL DEFAULT '{}',
    -- Ordre des conseils, du plus utile au moins utile.
    position         smallint NOT NULL DEFAULT 0,
    created_at       timestamptz NOT NULL DEFAULT now(),
    updated_at       timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, certification_id)
);

-- Ce qui a servi aux derniers conseils : une empreinte du poste visé et des
-- compétences à développer. Si elle change, les conseils sont à refaire.
CREATE TABLE certification_advice (
    user_id        uuid PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
    basis          bytea NOT NULL,
    recommended_at timestamptz NOT NULL DEFAULT now()
);
