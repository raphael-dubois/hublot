-- 0015 : plusieurs recherches d'offres par compte, leurs alertes, et les
-- notifications de Hublot.

-- Dernière visite, notée une fois par jour au plus. Après trente jours sans visite,
-- les alertes attendent le retour de la personne.
ALTER TABLE users ADD COLUMN last_visit_at timestamptz NOT NULL DEFAULT now();

-- La recherche déjà enregistrée devient la première de la liste, alerte comprise.
ALTER TABLE job_searches
    DROP CONSTRAINT job_searches_pkey,
    ALTER COLUMN user_id SET NOT NULL,
    ADD COLUMN id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    -- Nom choisi par la personne. Sans lui, la recherche porte les mots cherchés.
    ADD COLUMN name       text,
    -- Le serveur la relance deux fois par jour, même quand Hublot est fermé.
    ADD COLUMN alerts     boolean NOT NULL DEFAULT true,
    -- Dernière alerte restée sans réponse du service : les autres passent devant.
    ADD COLUMN failed_at  timestamptz,
    ADD COLUMN created_at timestamptz NOT NULL DEFAULT now();
UPDATE job_searches SET created_at = searched_at;
-- L'application choisit ensuite elle-même ces valeurs, comme pour les autres tables.
ALTER TABLE job_searches
    ALTER COLUMN id DROP DEFAULT,
    ALTER COLUMN alerts DROP DEFAULT;
CREATE INDEX job_searches_user_id_idx ON job_searches (user_id);

-- Quelle recherche a trouvé quelle offre. Une offre n'est gardée qu'une fois par
-- compte : ce qui dépend de la personne (vue, écartée) reste sur elle, ce qui dépend
-- de la recherche est ici.
CREATE TABLE job_search_offers (
    search_id   uuid NOT NULL REFERENCES job_searches (id) ON DELETE CASCADE,
    offer_id    uuid NOT NULL REFERENCES job_offers (id) ON DELETE CASCADE,
    -- Lieu affiché : celui des villes de l'annonce qui répond à cette recherche.
    location    text,
    distance_km integer CHECK (distance_km >= 0),
    -- Faux pour une offre proche de la recherche.
    exact       boolean NOT NULL,
    PRIMARY KEY (search_id, offer_id)
);
CREATE INDEX job_search_offers_offer_id_idx ON job_search_offers (offer_id);

INSERT INTO job_search_offers (search_id, offer_id, location, distance_km, exact)
SELECT search.id, offer.id, offer.location, offer.distance_km, offer.exact
FROM job_offers offer JOIN job_searches search ON search.user_id = offer.user_id;

-- `job_offers.location` reste : il aide à reconnaître un même poste sur deux sites,
-- même quand plus aucune recherche ne trouve l'offre.
ALTER TABLE job_offers
    DROP COLUMN distance_km,
    DROP COLUMN exact,
    -- Vrai quand une notification l'a annoncée : elle ne l'est qu'une fois, même si
    -- plusieurs recherches la trouvent.
    ADD COLUMN announced boolean NOT NULL DEFAULT false;

-- Ce que Hublot a à dire à la personne, écrit par le serveur et prêt à afficher
-- partout. Rien n'y est propre aux offres : d'autres fonctions s'en serviront.
CREATE TABLE notifications (
    id         uuid PRIMARY KEY,
    user_id    uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    kind       text NOT NULL CHECK (kind IN ('new_offers')),
    title      text NOT NULL,
    body       text NOT NULL,
    -- Page à ouvrir dans Hublot.
    link       text NOT NULL CHECK (link LIKE '/app/%'),
    created_at timestamptz NOT NULL,
    -- NULL tant que la personne ne l'a pas lue.
    read_at    timestamptz
);
CREATE INDEX notifications_user_id_idx ON notifications (user_id, created_at DESC);
