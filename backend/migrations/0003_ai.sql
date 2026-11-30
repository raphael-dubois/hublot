-- 0003 : réglages IA, quota quotidien et mémoire de carrière (histoires STAR).

-- Une ligne par utilisateur, créée à la première modification (absente = clé Hublot).
CREATE TABLE ai_settings (
    user_id            uuid PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
    provider           text NOT NULL DEFAULT 'hublot'
        CHECK (provider IN ('hublot', 'own_key', 'local')),
    -- Clé Gemini personnelle chiffrée en AES-256-GCM : nonce aléatoire (12 octets)
    -- stocké à côté du texte chiffré. La clé en clair n'est jamais enregistrée.
    api_key_nonce      bytea,
    api_key_ciphertext bytea,
    -- Seuls les 4 derniers caractères sont renvoyés au frontend.
    key_last4          text,
    updated_at         timestamptz NOT NULL DEFAULT now(),
    CHECK ((api_key_nonce IS NULL) = (api_key_ciphertext IS NULL))
);

-- Compteur d'appels IA par utilisateur et par jour (UTC) avec la clé Hublot.
-- Une nouvelle journée = une nouvelle ligne : la remise à zéro est automatique.
CREATE TABLE ai_usage (
    user_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    day     date NOT NULL,
    count   integer NOT NULL DEFAULT 0 CHECK (count >= 0),
    PRIMARY KEY (user_id, day)
);

-- Mémoire de carrière : réalisations au format STAR.
CREATE TABLE career_stories (
    id             uuid PRIMARY KEY,
    user_id        uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    title          text NOT NULL,
    situation      text NOT NULL,
    task           text NOT NULL,
    action         text NOT NULL,
    result         text NOT NULL,
    skills         text[] NOT NULL DEFAULT '{}',
    -- Note du journal dont l'histoire a été extraite (détachée si la note est supprimée).
    source_note_id uuid REFERENCES notes (id) ON DELETE SET NULL,
    created_at     timestamptz NOT NULL DEFAULT now(),
    updated_at     timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX career_stories_user_id_idx ON career_stories (user_id, updated_at DESC);
CREATE INDEX career_stories_source_note_id_idx ON career_stories (source_note_id);
