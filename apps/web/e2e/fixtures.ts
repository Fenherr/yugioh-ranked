// Comptes de test utilisés en développement local et dans les tests E2E.
export const TEST_PLAYERS = [
  { username: "testeur1", email: "testeur1@example.test", password: "DuelTest-2026!" },
  { username: "testeur2", email: "testeur2@example.test", password: "DuelTest-2026!" },
] as const;

/** Joueurs supplémentaires pour les parties de Commander à 3 ou 4 (avec testeur1 et testeur2). */
export const TEST_COMMANDER_PLAYERS = [
  ...TEST_PLAYERS,
  { username: "testeur3", email: "testeur3@example.test", password: "DuelTest-2026!" },
  { username: "testeur4", email: "testeur4@example.test", password: "DuelTest-2026!" },
] as const;

/** Compte administrateur de test (créé et promu automatiquement par les tests). */
export const TEST_ADMIN = { username: "admin-e2e", email: "admin-e2e@example.test", password: "DuelTest-2026!" } as const;

/** Compte judge de test (créé et nommé judge automatiquement par les tests). */
export const TEST_JUDGE = { username: "judge-e2e", email: "judge-e2e@example.test", password: "DuelTest-2026!" } as const;

/** Compte spectateur de test (membre ordinaire). */
export const TEST_SPECTATOR = { username: "spectateur-e2e", email: "spectateur-e2e@example.test", password: "DuelTest-2026!" } as const;
