/**
 * Lien vers la fiche d'une compétence. Depuis la page Compétences, la fiche
 * s'ouvre par-dessus : la page ne remonte pas en haut.
 */
import { Link, type LinkProps, useLocation } from 'react-router';
import { skillPath } from './skillText';

export function SkillLink({ skill, ...rest }: Omit<LinkProps, 'to'> & { skill: string }) {
  const { pathname } = useLocation();
  return <Link {...rest} to={skillPath(skill)} preventScrollReset={pathname === '/app/skills'} />;
}
