-- 0011 : messages prêts à envoyer (lettre de motivation, relance, remerciement).
--
-- Chaque demande ajoute une ligne : l'ancien texte, souvent corrigé à la main,
-- reste disponible. Un message disparaît avec sa candidature.

CREATE TABLE application_messages (
    id             uuid PRIMARY KEY,
    user_id        uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    application_id uuid NOT NULL REFERENCES applications (id) ON DELETE CASCADE,
    kind           text NOT NULL
        CHECK (kind IN ('cover_letter', 'follow_up', 'thank_you')),
    -- NULL quand la personne l'a effacé : une lettre collée dans un formulaire
    -- n'a pas besoin d'objet.
    subject        text,
    body           text NOT NULL,
    created_at     timestamptz NOT NULL DEFAULT now(),
    updated_at     timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX application_messages_user_id_idx ON application_messages (user_id);
CREATE INDEX application_messages_application_id_idx
    ON application_messages (application_id, created_at DESC);
