// Rôles des comptes (champ `user.role` de Better Auth), du moins au plus étendu :
// joueur < judge < modérateur < admin. Chaque rôle a les pouvoirs des rôles inférieurs.

export type AccountRole = "user" | "judge" | "moderator" | "admin";

/** Arbitre les matchs (appels aux judges) : judges, modérateurs et admins. */
export const canJudge = (role?: string | null) => role === "judge" || role === "moderator" || role === "admin";

/** Modération : attribue les jeux arbitrés par chaque judge. Modérateurs et admins (le rôle n'est donné que par l'admin). */
export const canModerate = (role?: string | null) => role === "moderator" || role === "admin";
