-- 0008 : filtrer ses candidatures, et garder ses filtres.
--
-- Les filtres lisaient toutes les annonces d'un compte à chaque recherche. Trois
-- colonnes calculées par PostgreSQL leur préparent le travail : rien à remplir
-- ni à tenir à jour dans le code. Les mesures sont dans docs/ADVICE_EXPLAINED.md.

-- Texte prêt pour une recherche : minuscules, sans accent. Déclarée IMMUTABLE,
-- comme l'exige une colonne calculée : le dictionnaire d'`unaccent` ne change pas.
CREATE FUNCTION searchable_text(VARIADIC parts text[]) RETURNS text
    LANGUAGE sql IMMUTABLE
    RETURN lower(unaccent('unaccent', array_to_string(parts, ' ')));

-- Compétences demandées par une annonce, sans le reste de l'analyse :
-- { "kubernetes": "Kubernetes", ... }.
CREATE FUNCTION offer_skills_of(analysis jsonb) RETURNS jsonb
    LANGUAGE sql IMMUTABLE
    RETURN (SELECT jsonb_object_agg(skill ->> 'key', skill ->> 'name')
            FROM jsonb_path_query(analysis, '$.skills[*]') AS skill
            WHERE skill ->> 'key' IS NOT NULL);

ALTER TABLE applications
    -- lz4 se lit environ deux fois plus vite que la compression par défaut.
    ADD COLUMN search_text text COMPRESSION lz4 GENERATED ALWAYS AS
        (searchable_text(company, job_title, location, notes, offer_text)) STORED,
    ADD COLUMN score integer GENERATED ALWAYS AS
        ((match_analysis ->> 'score')::integer) STORED,
    ADD COLUMN offer_skills jsonb GENERATED ALWAYS AS
        (offer_skills_of(match_analysis)) STORED;

-- Filtres enregistrés sous un nom.
CREATE TABLE saved_filters (
    id         uuid PRIMARY KEY,
    user_id    uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    name       text NOT NULL,
    -- Filtres et tri de `GET /api/applications`, écrits comme dans une adresse.
    query      text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);

-- Un seul filtre par nom, sans tenir compte des majuscules.
CREATE UNIQUE INDEX saved_filters_name_key ON saved_filters (user_id, lower(name));
