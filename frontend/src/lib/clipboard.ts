/** Copie un texte. Faux si le navigateur refuse : le texte reste à sélectionner. */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}
