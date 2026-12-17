-- 0006 : conversations avec Hublot, l'assistant de la colonne de droite.
--
-- Les conversations sont gardées sur le compte : elles figurent dans l'export
-- (`GET /api/account/export`) et disparaissent avec le compte (cascade).

CREATE TABLE assistant_conversations (
    id         uuid PRIMARY KEY,
    user_id    uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    title      text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);

-- Historique de la colonne : les conversations les plus récentes d'abord.
CREATE INDEX assistant_conversations_user_idx
    ON assistant_conversations (user_id, updated_at DESC);

CREATE TABLE assistant_messages (
    id              uuid PRIMARY KEY,
    conversation_id uuid NOT NULL REFERENCES assistant_conversations (id) ON DELETE CASCADE,
    role            text NOT NULL CHECK (role IN ('user', 'assistant')),
    content         text NOT NULL,
    -- Page depuis laquelle la question a été posée (messages de la personne).
    page            text
        CHECK (page IN ('dashboard', 'applications', 'application', 'journal', 'memory',
                        'interviews', 'interview_results', 'settings', 'other')),
    created_at      timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX assistant_messages_conversation_idx
    ON assistant_messages (conversation_id, created_at);
