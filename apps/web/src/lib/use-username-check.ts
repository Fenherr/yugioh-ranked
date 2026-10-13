"use client";

import { useCallback, useState } from "react";
import { authClient } from "./auth-client";
import { USERNAME_HINT, USERNAME_MAX, USERNAME_MIN, USERNAME_PATTERN } from "./username";

/** Valide le format d'un pseudo puis vérifie sa disponibilité auprès du serveur. */
export function useUsernameCheck() {
  const [error, setError] = useState<string | null>(null);

  const check = useCallback(async (username: string) => {
    if (username.length < USERNAME_MIN || username.length > USERNAME_MAX || !USERNAME_PATTERN.test(username)) {
      setError(USERNAME_HINT);
      return false;
    }
    const { data } = await authClient.isUsernameAvailable({ username });
    if (data && !data.available) {
      setError("Ce pseudo est déjà pris.");
      return false;
    }
    setError(null);
    return true;
  }, []);

  const reset = useCallback(() => setError(null), []);

  return { error, check, reset };
}
