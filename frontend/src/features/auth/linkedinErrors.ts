/**
 * Messages de la page de retour LinkedIn (`/auth/linkedin/done`) : un par
 * code de `?status=error&code=` (contrat, section 4.2). Chacun dit ce qui
 * s'est passé et comment s'en sortir ; un code inconnu reçoit le message
 * par défaut.
 */

export interface LinkedinError {
  title: string;
  text: string;
}

const DEFAULT_TITLE = 'La connexion avec LinkedIn a échoué.';

const MESSAGES: Record<string, { title?: string; text: string }> = {
  LINKEDIN_CANCELLED: {
    title: 'Connexion avec LinkedIn annulée.',
    text: 'Vous avez interrompu la connexion sur LinkedIn. Réessayez quand vous voulez, ou connectez-vous avec votre adresse e-mail.',
  },
  LINKEDIN_STATE_INVALID: {
    text: 'La demande de connexion a expiré, ou elle a été ouverte dans un autre navigateur. Recommencez depuis Hublot, dans le même navigateur.',
  },
  LINKEDIN_ERROR: {
    text: "LinkedIn n'a pas pu confirmer votre identité. Réessayez dans un instant, ou connectez-vous avec votre adresse e-mail.",
  },
  LINKEDIN_EMAIL_MISSING: {
    text: 'LinkedIn ne nous a transmis aucune adresse e-mail, et Hublot en a besoin pour créer votre compte. Inscrivez-vous avec votre adresse e-mail, puis liez LinkedIn depuis les paramètres.',
  },
  CONFLICT: {
    text: "Un compte Hublot utilise déjà l'adresse e-mail de ce profil LinkedIn. Connectez-vous avec votre adresse e-mail et votre mot de passe, puis liez LinkedIn depuis les paramètres.",
  },
  LINKEDIN_DISABLED: {
    text: "La connexion avec LinkedIn n'est pas disponible sur ce serveur. Connectez-vous avec votre adresse e-mail.",
  },
  LINKEDIN_ALREADY_LINKED: {
    text: 'Ce compte LinkedIn est déjà lié à un autre compte Hublot. Connectez-vous avec ce compte, ou utilisez un autre profil LinkedIn.',
  },
  UNAUTHENTICATED: {
    text: 'Votre session a expiré pendant la liaison. Reconnectez-vous, puis recommencez depuis les paramètres.',
  },
  INTERNAL: {
    text: 'Une erreur inattendue est survenue de notre côté. Réessayez dans un instant, ou connectez-vous avec votre adresse e-mail.',
  },
};

const DEFAULT_TEXT =
  "La connexion avec LinkedIn n'a pas abouti. Réessayez, ou connectez-vous avec votre adresse e-mail.";

/** Codes documentés par le contrat, dans l'ordre de la table. */
export const LINKEDIN_ERROR_CODES = Object.keys(MESSAGES);

/** Titre et texte à afficher pour un code d'erreur (ou son absence). */
export function linkedinError(code: string | null): LinkedinError {
  const message = code ? MESSAGES[code] : undefined;
  return { title: message?.title ?? DEFAULT_TITLE, text: message?.text ?? DEFAULT_TEXT };
}
