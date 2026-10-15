import { translator } from "@/i18n/client";
import type { Messages } from "@/i18n/messages/fr";

/** Message traduit d'une erreur Better Auth (dans un gestionnaire d'événement côté client). */
export function authErrorMessage(error: { code?: string; message?: string; status?: number } | null | undefined) {
  const t = translator();
  if (!error) return t("authErrors.UNKNOWN");
  if (error.code && error.code in AUTH_CODES) return t(`authErrors.${error.code as keyof Messages["authErrors"]}`);
  if (error.status === 429) return t("authErrors.TOO_MANY");
  return t("authErrors.RETRY");
}

const AUTH_CODES: Record<keyof Messages["authErrors"], true> = {
  INVALID_EMAIL_OR_PASSWORD: true,
  INVALID_USERNAME_OR_PASSWORD: true,
  EMAIL_NOT_VERIFIED: true,
  USER_ALREADY_EXISTS: true,
  USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL: true,
  USERNAME_IS_ALREADY_TAKEN: true,
  USERNAME_TOO_SHORT: true,
  USERNAME_TOO_LONG: true,
  INVALID_USERNAME: true,
  INVALID_DISPLAY_USERNAME: true,
  USERNAME_IS_IMMUTABLE: true,
  INVALID_PASSWORD: true,
  CREDENTIAL_ACCOUNT_NOT_FOUND: true,
  PASSWORD_TOO_SHORT: true,
  PASSWORD_TOO_LONG: true,
  INVALID_EMAIL: true,
  INVALID_TOKEN: true,
  TOKEN_EXPIRED: true,
  BANNED_USER: true,
  UNKNOWN: true,
  TOO_MANY: true,
  RETRY: true,
};
