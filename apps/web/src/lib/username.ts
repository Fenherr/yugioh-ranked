// Règles partagées client/serveur pour les pseudos.
export const USERNAME_MIN = 3;
export const USERNAME_MAX = 20;
export const USERNAME_PATTERN = /^[a-zA-Z0-9_.-]+$/;
/** Délai minimal entre deux changements de pseudo. */
export const USERNAME_CHANGE_COOLDOWN_DAYS = 30;
export const USERNAME_HINT = `${USERNAME_MIN} à ${USERNAME_MAX} caractères : lettres, chiffres, « _ », « . » ou « - ».`;
