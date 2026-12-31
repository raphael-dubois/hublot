-- 0018 : laisser un agent proposer des recherches d'offres, si la personne le veut.

-- Un droit à part de la lecture. Aucun agent déjà relié ne l'a, et aucun ne l'aura sans
-- un geste de la personne.
ALTER TABLE agents ADD COLUMN can_propose_searches boolean NOT NULL DEFAULT false;

-- NULL : le service d'offres n'a pas encore répondu à ces critères. Une proposition
-- acceptée est enregistrée même quand il se tait ; Hublot relance ensuite la recherche de
-- lui-même.
ALTER TABLE job_searches
    ALTER COLUMN searched_at DROP NOT NULL,
    ALTER COLUMN searched_at DROP DEFAULT;

-- Recherches qu'un agent propose de créer ou de changer. Rien ne change avant la réponse
-- de la personne. Celles qu'elle accepte restent : elle y relit ce qui a changé.
CREATE TABLE agent_search_proposals (
    id          uuid PRIMARY KEY,
    agent_id    uuid NOT NULL REFERENCES agents (id) ON DELETE CASCADE,
    -- Recherche à changer, ou créée une fois la proposition acceptée. NULL : pas encore
    -- créée, ou supprimée depuis.
    search_id   uuid REFERENCES job_searches (id) ON DELETE SET NULL,
    -- Critères au moment de la proposition ; NULL pour une nouvelle recherche.
    before      jsonb,
    after       jsonb NOT NULL,
    -- Pourquoi, en une ou deux phrases adressées à la personne.
    reason      text NOT NULL,
    state       text NOT NULL CHECK (state IN ('waiting', 'accepted', 'refused')),
    proposed_at timestamptz NOT NULL,
    answered_at timestamptz,
    CHECK ((state = 'waiting') = (answered_at IS NULL))
);
CREATE INDEX agent_search_proposals_agent_id_idx
    ON agent_search_proposals (agent_id, proposed_at DESC);
CREATE INDEX agent_search_proposals_search_id_idx ON agent_search_proposals (search_id);
