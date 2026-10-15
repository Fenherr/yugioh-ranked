"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useT } from "@/i18n/client";
import { signIn } from "@/lib/auth-client";
import { authErrorMessage } from "@/lib/auth-errors";

type Providers = { discord: boolean; google: boolean };

const LABELS = { discord: "Discord", google: "Google" } as const;

export function SocialButtons({ providers }: { providers: Providers }) {
  const t = useT();
  const [pending, setPending] = useState<keyof Providers | null>(null);
  const enabled = (Object.keys(LABELS) as (keyof Providers)[]).filter((p) => providers[p]);
  if (enabled.length === 0) return null;

  return (
    <div className="flex flex-col gap-2">
      {enabled.map((provider) => (
        <Button
          key={provider}
          variant="outline"
          size="lg"
          disabled={pending !== null}
          onClick={async () => {
            setPending(provider);
            const { error } = await signIn.social({ provider, callbackURL: "/", newUserCallbackURL: "/onboarding" });
            if (error) {
              toast.error(authErrorMessage(error));
              setPending(null);
            }
          }}
        >
          {provider === "discord" ? <DiscordIcon /> : <GoogleIcon />}
          {t("auth.social.continueWith", { provider: LABELS[provider] })}
        </Button>
      ))}
    </div>
  );
}

function DiscordIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M20.3 4.4A19.8 19.8 0 0 0 15.4 3l-.6 1.3a18.4 18.4 0 0 0-5.6 0L8.6 3a19.7 19.7 0 0 0-4.9 1.5C.6 9 -.3 13.6.1 18a19.9 19.9 0 0 0 6 3l1.3-2.1a12.9 12.9 0 0 1-2-1l.5-.4a14.2 14.2 0 0 0 12.2 0l.5.4c-.6.4-1.3.7-2 1l1.3 2.1a19.8 19.8 0 0 0 6-3c.5-5.1-.8-9.6-3.6-13.6ZM8 15.3c-1.2 0-2.2-1.1-2.2-2.4s1-2.4 2.2-2.4 2.2 1.1 2.2 2.4-1 2.4-2.2 2.4Zm8 0c-1.2 0-2.2-1.1-2.2-2.4s1-2.4 2.2-2.4 2.2 1.1 2.2 2.4-1 2.4-2.2 2.4Z" />
    </svg>
  );
}

function GoogleIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path fill="#EA4335" d="M12 10.2v3.9h5.4c-.2 1.3-1.6 3.8-5.4 3.8-3.2 0-5.9-2.7-5.9-6s2.7-6 5.9-6c1.9 0 3.1.8 3.8 1.5l2.6-2.5C16.8 3.3 14.6 2.3 12 2.3 6.6 2.3 2.3 6.6 2.3 12s4.3 9.7 9.7 9.7c5.6 0 9.3-3.9 9.3-9.5 0-.6-.1-1.1-.2-1.6H12Z" />
    </svg>
  );
}
