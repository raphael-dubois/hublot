/** Montre la suite d'une liste, puis la replie. Le bouton reste : le focus aussi. */
import { Button } from '../../design/components/Button';
import styles from './Skills.module.css';

interface ShowMoreProps {
  /** Éléments cachés quand la liste est repliée ; à zéro, pas de bouton. */
  hidden: number;
  open: boolean;
  onToggle: () => void;
}

export function ShowMore({ hidden, open, onToggle }: ShowMoreProps) {
  if (hidden <= 0) return null;
  return (
    <Button
      variant="ghost"
      size="sm"
      className={styles.flush}
      aria-expanded={open}
      onClick={onToggle}
    >
      {open
        ? 'Réduire la liste'
        : hidden > 1
          ? `Afficher les ${hidden} autres`
          : 'Afficher la suivante'}
    </Button>
  );
}
