import "server-only";
import { prisma } from "@ygo/db";
import { betterAuth } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { APIError, createAuthMiddleware } from "better-auth/api";
import { nextCookies } from "better-auth/next-js";
import { admin, username } from "better-auth/plugins";
import { linkEmail, sendEmail } from "./email";
import { isForbiddenUsername } from "./forbidden-words";
import { hashPassword, verifyPassword } from "./password";
import { getEnabledSocialProviders } from "./social";
import { USERNAME_MAX, USERNAME_MIN, USERNAME_PATTERN } from "./username";

const adminEmails = (process.env.ADMIN_EMAILS ?? "")
  .split(",")
  .map((e) => e.trim().toLowerCase())
  .filter(Boolean);

const enabledSocialProviders = getEnabledSocialProviders();

export const auth = betterAuth({
  database: prismaAdapter(prisma, { provider: "postgresql" }),

  emailAndPassword: {
    enabled: true,
    requireEmailVerification: true,
    minPasswordLength: 8,
    // Argon2id (au lieu du scrypt par défaut), avec migration transparente des anciens hachages.
    password: { hash: hashPassword, verify: verifyPassword },
    revokeSessionsOnPasswordReset: true,
    sendResetPassword: async ({ user, url }) => {
      await sendEmail({
        to: user.email,
        subject: "Réinitialisation de votre mot de passe",
        ...linkEmail(
          "Mot de passe oublié",
          "Cliquez sur le bouton ci-dessous pour choisir un nouveau mot de passe. Le lien est valable 1 heure.",
          "Choisir un nouveau mot de passe",
          url,
        ),
      });
    },
    // Protection contre l'énumération d'emails : la fausse réponse doit avoir les champs du plugin admin.
    customSyntheticUser: ({ coreFields, additionalFields, id }) => ({
      ...coreFields,
      role: "user",
      banned: false,
      banReason: null,
      banExpires: null,
      ...additionalFields,
      id,
    }),
  },

  emailVerification: {
    sendOnSignUp: true,
    autoSignInAfterVerification: true,
    sendVerificationEmail: async ({ user, url }) => {
      await sendEmail({
        to: user.email,
        subject: "Confirmez votre adresse email",
        ...linkEmail(
          "Bienvenue !",
          "Confirmez votre adresse email pour activer votre compte et commencer à jouer.",
          "Confirmer mon email",
          url,
        ),
      });
    },
  },

  socialProviders: {
    ...(enabledSocialProviders.discord && {
      discord: {
        clientId: process.env.DISCORD_CLIENT_ID!,
        clientSecret: process.env.DISCORD_CLIENT_SECRET!,
      },
    }),
    ...(enabledSocialProviders.google && {
      google: {
        clientId: process.env.GOOGLE_CLIENT_ID!,
        clientSecret: process.env.GOOGLE_CLIENT_SECRET!,
      },
    }),
  },

  account: {
    accountLinking: { enabled: true, trustedProviders: ["discord", "google"] },
  },

  hooks: {
    // Le pseudo affiché ne peut être fixé qu'avec le pseudo lui-même (choix initial) : sinon un joueur
    // pourrait afficher n'importe quel nom via l'API. Les changements ultérieurs passent par les Réglages.
    before: createAuthMiddleware(async (ctx) => {
      if (ctx.path !== "/update-user") return;
      const body = (ctx.body ?? {}) as { username?: unknown; displayUsername?: unknown };
      if (body.displayUsername === undefined) return;
      if (typeof body.username !== "string" || String(body.displayUsername).toLowerCase() !== body.username.toLowerCase()) {
        throw APIError.from("BAD_REQUEST", { code: "INVALID_DISPLAY_USERNAME", message: "Display username is invalid" });
      }
    }),
  },

  databaseHooks: {
    user: {
      create: {
        before: async (user) => ({
          data: {
            ...user,
            role: adminEmails.includes(user.email.toLowerCase()) ? "admin" : "user",
          },
        }),
      },
    },
  },

  plugins: [
    username({
      minUsernameLength: USERNAME_MIN,
      maxUsernameLength: USERNAME_MAX,
      usernameValidator: async (value) => USERNAME_PATTERN.test(value) && !(await isForbiddenUsername(value)),
      // Une fois choisi, le pseudo ne change que via les Réglages (une fois tous les 30 jours).
      immutableUsername: true,
    }),
    admin(),
    nextCookies(), // doit rester en dernier
  ],
});

export type Session = typeof auth.$Infer.Session;
