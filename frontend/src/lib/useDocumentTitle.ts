/**
 * Met à jour le titre de l'onglet, sous la forme « Page | Hublot ».
 */
import { useEffect } from 'react';

export function useDocumentTitle(title: string | null): void {
  useEffect(() => {
    document.title = title ? `${title} | Hublot` : 'Hublot';
  }, [title]);
}
