import { createRealtimeServer } from "./app.ts";
import { webSessionAuthenticator } from "./auth.ts";
import { loadConfig } from "./config.ts";

const config = loadConfig();
const server = await createRealtimeServer(config, webSessionAuthenticator(config.authUrl));
const port = await server.listen();
console.info(`⚔️  Serveur temps réel prêt sur http://localhost:${port}`);
if (process.env.MATCH_TIMINGS) console.info("⏱️  Durées de test :", config.timings);

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, async () => {
    await server.close();
    process.exit(0);
  });
}
