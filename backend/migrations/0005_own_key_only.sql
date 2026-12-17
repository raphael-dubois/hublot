-- 0005 : Hublot n'héberge plus d'IA. Chacun utilise sa propre clé Gemini.
--
-- Le fournisseur `hublot` (clé du serveur, limitée par un quota quotidien)
-- disparaît : les réglages qui l'utilisaient passent en `own_key` sans clé,
-- ce qui invite la personne à ajouter la sienne. Le compteur du quota
-- (`ai_usage`) n'a plus d'usage : il est supprimé (minimisation des données).

UPDATE ai_settings SET provider = 'own_key', updated_at = now() WHERE provider = 'hublot';

ALTER TABLE ai_settings ALTER COLUMN provider SET DEFAULT 'own_key';
ALTER TABLE ai_settings DROP CONSTRAINT ai_settings_provider_check;
ALTER TABLE ai_settings ADD CONSTRAINT ai_settings_provider_check
    CHECK (provider IN ('own_key', 'local'));

DROP TABLE ai_usage;
