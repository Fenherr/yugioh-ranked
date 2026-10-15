"use client";

import { useCallback, useState } from "react";
import { useT } from "@/i18n/client";
import { authClient } from "./auth-client";
import { USERNAME_MAX, USERNAME_MIN, USERNAME_PATTERN } from "./username";

/** Valide le format d'un pseudo puis vérifie sa disponibilité auprès du serveur. */
export function useUsernameCheck() {
  const t = useT();
  const [error, setError] = useState<string | null>(null);

  const check = useCallback(async (username: string) => {
    if (username.length < USERNAME_MIN || username.length > USERNAME_MAX || !USERNAME_PATTERN.test(username)) {
      setError(t("username.hint", { min: USERNAME_MIN, max: USERNAME_MAX }));
      return false;
    }
    const { data, error: checkError } = await authClient.isUsernameAvailable({ username });
    // Format déjà vérifié ici : un refus du serveur vient d'un mot interdit.
    if (checkError?.code === "INVALID_USERNAME") {
      setError(t("username.forbidden"));
      return false;
    }
    if (data && !data.available) {
      setError(t("username.taken"));
      return false;
    }
    setError(null);
    return true;
  }, [t]);

  const reset = useCallback(() => setError(null), []);

  return { error, check, reset };
}
