// Règles partagées client/serveur pour les pseudos.
export const USERNAME_MIN = 3;
export const USERNAME_MAX = 20;
export const USERNAME_PATTERN = /^[a-zA-Z0-9_.-]+$/;
export const USERNAME_HINT = `${USERNAME_MIN} à ${USERNAME_MAX} caractères : lettres, chiffres, « _ », « . » ou « - ».`;
