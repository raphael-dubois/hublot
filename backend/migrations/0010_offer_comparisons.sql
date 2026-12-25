-- 0010 : comparer deux annonces, et garder l'avis de Hublot.

-- Une ligne par paire de candidatures. Le tableau côte à côte n'y est pas : il se
-- calcule à l'écran, avec les données du moment.
CREATE TABLE offer_comparisons (
    user_id      uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    -- Toujours rangées dans le même ordre (`domain::offer_comparison::OfferPair`) :
    -- comparer A à B ou B à A donne la même ligne.
    first_id     uuid NOT NULL REFERENCES applications (id) ON DELETE CASCADE,
    second_id    uuid NOT NULL REFERENCES applications (id) ON DELETE CASCADE,
    -- L'une des deux, ou NULL si aucune ne se détache.
    preferred_id uuid,
    summary      text NOT NULL,
    -- Avis par critère : [{ topic, preferred_id, comment }].
    points       jsonb NOT NULL,
    questions    text[] NOT NULL,
    -- Moment où les deux candidatures ont été lues : l'avis est périmé si l'une
    -- d'elles a changé depuis.
    compared_at  timestamptz NOT NULL,
    PRIMARY KEY (first_id, second_id),
    CHECK (first_id < second_id),
    CHECK (preferred_id IN (first_id, second_id))
);

CREATE INDEX offer_comparisons_user_id_idx ON offer_comparisons (user_id);
-- Pour supprimer vite les comparaisons d'une candidature supprimée.
CREATE INDEX offer_comparisons_second_id_idx ON offer_comparisons (second_id);
