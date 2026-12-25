-- 0012 : s'entraîner sur une compétence.

-- Compétences que la simulation fait travailler (0 à 3), sous le nom choisi par
-- la personne. Les simulations déjà enregistrées n'en visent aucune. La note de
-- chacune est dans `evaluation` (champ `skills`), avec le reste du bilan.
ALTER TABLE mock_interviews ADD COLUMN focus_skills text[] NOT NULL DEFAULT '{}';
