-- 0016 : recevoir ses alertes par e-mail et sur le téléphone.

ALTER TABLE notifications
    -- Combien de choses elle annonce : « 3 nouvelles offres » compte pour trois. L'objet
    -- de l'e-mail du matin en fait la somme.
    ADD COLUMN count      integer NOT NULL DEFAULT 1 CHECK (count > 0),
    -- Portée sur un téléphone, partie dans un e-mail ; NULL tant que ce n'est pas fait.
    ADD COLUMN pushed_at  timestamptz,
    ADD COLUMN emailed_at timestamptz;

-- Alertes par e-mail d'un compte. Pas de ligne : elles n'ont jamais été demandées.
CREATE TABLE email_alerts (
    user_id           uuid PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
    -- Depuis quand elles sont actives ; NULL quand elles sont coupées.
    enabled_at        timestamptz,
    -- Adresse qui a dit oui, en recopiant son code. Hublot n'écrit à aucune autre.
    confirmed_address text,
    -- Code en attente : son empreinte, jamais le code.
    code_hash         bytea,
    code_sent_at      timestamptz,
    code_tries        smallint NOT NULL DEFAULT 0,
    -- Codes partis ce jour-là.
    codes_on          date,
    codes_sent        smallint NOT NULL DEFAULT 0,
    -- Jour du dernier message du matin.
    sent_on           date,
    -- Envois ratés de suite, et quand réessayer.
    failures          smallint NOT NULL DEFAULT 0,
    retry_at          timestamptz
);

-- Appareils qui reçoivent des notifications.
CREATE TABLE push_devices (
    id         uuid PRIMARY KEY,
    user_id    uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    -- Adresse de l'appareil chez le service de notifications de son navigateur. Un
    -- appareil n'a qu'un compte : le dernier qui s'y est inscrit.
    endpoint   text NOT NULL UNIQUE,
    -- Clés données par le navigateur, pour chiffrer ce qui lui est envoyé.
    public_key bytea NOT NULL,
    auth       bytea NOT NULL,
    label      text NOT NULL,
    created_at timestamptz NOT NULL,
    failures   smallint NOT NULL DEFAULT 0,
    retry_at   timestamptz
);
CREATE INDEX push_devices_user_id_idx ON push_devices (user_id, created_at);

-- Clé qui signe les notifications de ce serveur, chiffrée avec ENCRYPTION_KEY. Une
-- seule ligne : les appareils inscrits n'acceptent plus qu'elle.
CREATE TABLE push_key (
    only_one   boolean PRIMARY KEY DEFAULT true CHECK (only_one),
    nonce      bytea NOT NULL,
    ciphertext bytea NOT NULL
);
