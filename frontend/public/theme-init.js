/*
 * Thème avant le premier rendu : pose `data-theme` sur <html> pour que l'écran
 * de démarrage et la première page s'affichent directement dans le bon thème.
 * Script classique et synchrone, servi par le site (la CSP refuse les scripts
 * en ligne). Même règle que `src/design/theme.ts`, qui prend le relais ensuite.
 */
(function () {
  var preference = null;
  var systemDark = false;
  try {
    preference = window.localStorage.getItem('hublot.theme');
  } catch (error) {
    // Stockage inaccessible : on suit l'appareil.
  }
  try {
    systemDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
  } catch (error) {
    // Media query indisponible : thème clair.
  }
  var dark = preference === 'dark' || (preference !== 'light' && systemDark);
  document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
})();
