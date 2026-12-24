/**
 * Change le statut d'une compétence. L'écran a déjà changé, la mise à jour est
 * optimiste : seul ce qu'il ne montre pas est confirmé.
 */
import { useUpdateSkill } from '../../api/skills';
import type { Skill, SkillStatus } from '../../api/types';
import { useToast } from '../../design/components/toastContext';
import { errorMessage } from '../../lib/errors';

export type SetSkillStatus = (skill: Skill, status: SkillStatus) => Promise<void>;

export function useSkillStatus(): SetSkillStatus {
  const { mutateAsync: update } = useUpdateSkill();
  const toast = useToast();
  return async ({ key }, status) => {
    try {
      const { name, in_profile } = await update({ key, patch: { status } });
      // Le profil a pu rester inchangé : il est limité à 50 compétences.
      if (status === 'acquired' && in_profile) toast.success(`${name} rejoint votre profil.`);
      if (status === 'ignored') toast.success(`${name} est écartée.`);
    } catch (error) {
      toast.error(errorMessage(error));
    }
  };
}
