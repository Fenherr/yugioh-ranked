const MESSAGES: Record<string, string> = {
  INVALID_EMAIL_OR_PASSWORD: "Email ou mot de passe incorrect.",
  INVALID_USERNAME_OR_PASSWORD: "Pseudo ou mot de passe incorrect.",
  EMAIL_NOT_VERIFIED: "Votre adresse email n'est pas encore confirmée.",
  USER_ALREADY_EXISTS: "Un compte existe déjà avec cet email.",
  USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL: "Un compte existe déjà avec cet email.",
  USERNAME_IS_ALREADY_TAKEN: "Ce pseudo est déjà pris.",
  USERNAME_TOO_SHORT: "Pseudo trop court.",
  USERNAME_TOO_LONG: "Pseudo trop long.",
  INVALID_USERNAME: "Pseudo invalide ou contenant un mot interdit.",
  INVALID_DISPLAY_USERNAME: "Pseudo invalide.",
  USERNAME_IS_IMMUTABLE: "Le pseudo se change depuis les Réglages.",
  INVALID_PASSWORD: "Mot de passe actuel incorrect.",
  CREDENTIAL_ACCOUNT_NOT_FOUND: "Ce compte n'a pas de mot de passe (connexion Discord ou Google).",
  PASSWORD_TOO_SHORT: "Mot de passe trop court (8 caractères minimum).",
  PASSWORD_TOO_LONG: "Mot de passe trop long.",
  INVALID_EMAIL: "Adresse email invalide.",
  INVALID_TOKEN: "Ce lien est invalide ou a expiré.",
  TOKEN_EXPIRED: "Ce lien a expiré.",
  BANNED_USER: "Ce compte a été suspendu.",
};

export function authErrorMessage(error: { code?: string; message?: string; status?: number } | null | undefined) {
  if (!error) return "Une erreur est survenue.";
  if (error.code && MESSAGES[error.code]) return MESSAGES[error.code];
  if (error.status === 429) return "Trop de tentatives, réessayez dans un instant.";
  return "Une erreur est survenue. Réessayez.";
}
