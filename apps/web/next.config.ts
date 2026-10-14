import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Dossier de build distinct pour l'instance de test E2E (qui tourne à côté du serveur de dev).
  distDir: process.env.NEXT_DIST_DIR || ".next",
  cacheComponents: true,
  partialPrefetching: true,
  transpilePackages: ["@ygo/db", "@ygo/shared"],
  serverExternalPackages: ["pg", "@prisma/adapter-pg"],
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
