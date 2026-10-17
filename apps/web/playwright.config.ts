import { defineConfig, devices } from "@playwright/test";
import { config } from "dotenv";

config({ path: "../../.env", quiet: true });

/**
 * Durées raccourcies de l'instance « chronos » (en ms) : ready check, chrono du match,
 * saisie du résultat, confirmation. Les scénarios de chronos.spec.ts en dépendent.
 */
// readyCheck : la salle de match doit avoir le temps de s'afficher (compilation à froid de l'instance de dev).
export const E2E_TIMINGS = { readyCheck: 20_000, match: 15_000, resultEntry: 8_000, confirmation: 8_000 };

const E2E_WEB = "http://localhost:3100";

/**
 * Test de la pile de production (images Docker + Caddy) : E2E_PROD_URL=https://localhost.
 * Dans ce mode, aucun serveur de dev n'est démarré et seul le projet « prod » s'exécute.
 */
const PROD_URL = process.env.E2E_PROD_URL;
const E2E_REALTIME = "http://localhost:4100";

export default defineConfig({
  testDir: "./e2e",
  timeout: 120_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1, // les deux comptes de test sont partagés entre les scénarios
  reporter: [["list"]],
  use: {
    ...devices["Desktop Chrome"],
    locale: "fr-FR", // interface en français (langue détectée via Accept-Language)
    // Caméra et micro simulés par Chromium (mire animée + bip), sans demande d'autorisation.
    permissions: ["camera", "microphone"],
    launchOptions: { args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"] },
    trace: "retain-on-failure",
  },
  projects: PROD_URL
    ? [{ name: "prod", testMatch: /(duel|profile|admin|judge|spectator|legal|friends|account|language|home|commander|formats|moderation)\.spec\.ts/, use: { baseURL: PROD_URL, ignoreHTTPSErrors: true } }]
    : [
    // Durées réelles, sur le serveur de dev.
    { name: "duel", testMatch: /(duel|profile|admin|judge|spectator|legal|friends|seasons|account|language|home|commander|formats|moderation)\.spec\.ts/, use: { baseURL: "http://localhost:3000" } },
    // Durées courtes, sur une instance dédiée (ports 3100 / 4100, clés Redis séparées).
    { name: "chronos", testMatch: /chronos\.spec\.ts/, use: { baseURL: E2E_WEB } },
  ],
  webServer: PROD_URL ? [] : [
    {
      command: "npm --prefix ../.. run dev",
      url: "http://localhost:3000",
      reuseExistingServer: true,
      timeout: 120_000,
    },
    {
      command: "npm --prefix ../.. run start -w realtime",
      url: `${E2E_REALTIME}/health`,
      reuseExistingServer: true,
      timeout: 60_000,
      env: {
        REALTIME_PORT: "4100",
        BETTER_AUTH_URL: E2E_WEB,
        REDIS_PREFIX: "e2e",
        MATCH_TIMINGS: Object.entries(E2E_TIMINGS)
          .map(([key, ms]) => `${key}=${ms}`)
          .join(","),
      },
    },
    {
      command: "npm --prefix ../.. run dev -w web -- -p 3100",
      url: E2E_WEB,
      reuseExistingServer: true,
      timeout: 180_000,
      env: {
        NEXT_DIST_DIR: ".next-e2e",
        BETTER_AUTH_URL: E2E_WEB,
        NEXT_PUBLIC_APP_URL: E2E_WEB,
        NEXT_PUBLIC_REALTIME_URL: E2E_REALTIME,
        REALTIME_INTERNAL_URL: E2E_REALTIME,
      },
    },
  ],
});
