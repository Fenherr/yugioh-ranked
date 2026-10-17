import path from "node:path";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Image Docker : serveur autonome (server.js + dépendances tracées), activé par NEXT_OUTPUT=standalone.
  output: process.env.NEXT_OUTPUT === "standalone" ? "standalone" : undefined,
  // Monorepo : le traçage des fichiers part de la racine pour inclure packages/db et packages/shared.
  outputFileTracingRoot: path.resolve(process.cwd(), "../.."),
  // Dossier de build distinct pour l'instance de test E2E (qui tourne à côté du serveur de dev).
  distDir: process.env.NEXT_DIST_DIR || ".next",
  cacheComponents: true,
  partialPrefetching: true,
  transpilePackages: ["@ygo/db", "@ygo/shared"],
  serverExternalPackages: ["pg", "@prisma/adapter-pg", "@node-rs/argon2", "sharp"],
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
