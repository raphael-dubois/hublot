-- 0014 : autour de quelle commune chercher, et sur quels sites.

ALTER TABLE job_searches
    -- Code INSEE. Sans lui, `place` est un texte libre : « Bretagne », « télétravail ».
    ADD COLUMN town_code text CHECK (town_code ~ '^[0-9AB]{5}$'),
    ADD COLUMN radius_km integer CHECK (radius_km IN (0, 10, 20, 30, 50, 100)),
    -- Aucun : tous les sites.
    ADD COLUMN sites     text[] NOT NULL DEFAULT '{}';

ALTER TABLE job_offers
    ADD COLUMN distance_km integer CHECK (distance_km >= 0),
    -- Le site, parmi ceux que la personne peut choisir.
    ADD COLUMN site_key    text NOT NULL DEFAULT 'other'
        CHECK (site_key IN ('linkedin', 'hellowork', 'welcome_to_the_jungle', 'cadremploi',
                            'jobteaser', 'free_work', 'public_service', 'eures',
                            'la_bonne_alternance', 'company_site', 'other'));

-- Les offres déjà gardées portent le nom de leur site.
UPDATE job_offers SET site_key = CASE site
    WHEN 'LinkedIn' THEN 'linkedin'
    WHEN 'HelloWork' THEN 'hellowork'
    WHEN 'Welcome to the Jungle' THEN 'welcome_to_the_jungle'
    WHEN 'Cadremploi' THEN 'cadremploi'
    WHEN 'JobTeaser' THEN 'jobteaser'
    WHEN 'Free-Work' THEN 'free_work'
    WHEN 'Choisir le service public' THEN 'public_service'
    WHEN 'EURES' THEN 'eures'
    WHEN 'Site de l''employeur' THEN 'company_site'
    ELSE 'other'
END;
ALTER TABLE job_offers ALTER COLUMN site_key DROP DEFAULT;
