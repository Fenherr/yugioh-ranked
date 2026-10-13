import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../generated/client";

export * from "../generated/client";

// Un seul client par process (évite d'ouvrir un pool à chaque rechargement en dev).
const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

export const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }),
  });

if (process.env.NODE_ENV !== "production") globalForPrisma.prisma = prisma;
