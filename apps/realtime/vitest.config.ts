import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // Les tests partagent la même file d'attente : on les exécute en série.
    fileParallelism: false,
    sequence: { concurrent: false },
    testTimeout: 15_000,
    hookTimeout: 20_000,
  },
});
