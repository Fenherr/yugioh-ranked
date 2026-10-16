"use client";

import { Gavel, LogOut, Settings, Shield, Swords, User } from "lucide-react";
import Link from "next/link";
import { useCallback } from "react";
import { useRouter } from "next/navigation";
import { FriendsPanel } from "@/components/friends/friends-panel";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useT } from "@/i18n/client";
import { signOut, useSession } from "@/lib/auth-client";
import { useSocketEvent } from "@/lib/realtime";
import { playSound } from "@/lib/sounds";
import { SITE_NAME } from "@/lib/site";

export function SiteHeader() {
  const t = useT();
  return (
    <header className="sticky top-0 z-40 border-b bg-background/80 backdrop-blur">
      <div className="mx-auto flex h-14 max-w-6xl items-center gap-4 px-4 sm:gap-6">
        <Link href="/" className="flex shrink-0 items-center gap-2 font-semibold tracking-tight" aria-label={SITE_NAME}>
          <Swords className="size-5 text-primary" />
          <span className="max-sm:hidden">{SITE_NAME}</span>
        </Link>
        <nav className="flex items-center gap-3 text-sm text-muted-foreground sm:gap-4">
          <Link href="/play" className="hover:text-foreground">
            {t("nav.play")}
          </Link>
          <Link href="/leaderboard" className="hover:text-foreground">
            {t("nav.leaderboard")}
          </Link>
          <Link href="/watch" className="hover:text-foreground">
            {t("nav.live")}
          </Link>
        </nav>
        <div className="ml-auto flex items-center gap-2">
          <JudgeLink />
          <Friends />
          <UserArea />
        </div>
      </div>
    </header>
  );
}

function JudgeLink() {
  const t = useT();
  const { data: session } = useSession();
  const role = session?.user.role;
  if (role !== "judge" && role !== "admin") return null;
  return (
    <Link href="/judge" className={buttonVariants({ variant: "ghost", size: "sm" })}>
      <Gavel className="text-primary" /> <span className="max-sm:hidden">{t("nav.judge")}</span>
    </Link>
  );
}

function Friends() {
  const { data: session } = useSession();
  // Réservé aux joueurs ayant choisi leur pseudo (les amis se trouvent par pseudo).
  if (!session?.user.username) return null;
  return (
    <>
      <FriendsPanel userId={session.user.id} />
      <MatchFoundSound />
    </>
  );
}

/** Son « match trouvé », sur toutes les pages : la recherche continue quand on quitte la page Jouer. */
function MatchFoundSound() {
  useSocketEvent(
    "match:found",
    useCallback(() => playSound("match"), []),
  );
  return null;
}

function UserArea() {
  const t = useT();
  const router = useRouter();
  const { data: session, isPending } = useSession();

  if (isPending) return <div className="size-8 animate-pulse rounded-full bg-muted" />;

  if (!session) {
    return (
      <div className="flex gap-1 sm:gap-2">
        <Link href="/login" className={buttonVariants({ variant: "ghost", size: "sm" })}>
          {t("nav.login")}
        </Link>
        <Link href="/register" className={buttonVariants({ size: "sm" })}>
          {t("nav.register")}
        </Link>
      </div>
    );
  }

  const { user } = session;
  const display = user.displayUsername ?? user.username ?? user.name;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button variant="ghost" size="sm" className="gap-2" />}>
        <Avatar className="size-6">
          {user.image && <AvatarImage src={user.image} alt="" />}
          <AvatarFallback className="text-xs">{display.slice(0, 2).toUpperCase()}</AvatarFallback>
        </Avatar>
        <span className="max-w-32 truncate max-sm:hidden">{display}</span>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-48">
        <DropdownMenuGroup>
          <DropdownMenuLabel className="truncate">{user.email}</DropdownMenuLabel>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        {user.username && (
          <DropdownMenuItem onClick={() => router.push(`/profile/${user.username}`)}>
            <User /> {t("nav.profile")}
          </DropdownMenuItem>
        )}
        <DropdownMenuItem onClick={() => router.push("/play")}>
          <Swords /> {t("nav.play")}
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => router.push("/settings")}>
          <Settings /> {t("nav.settings")}
        </DropdownMenuItem>
        {user.role === "admin" && (
          <DropdownMenuItem onClick={() => router.push("/admin")}>
            <Shield /> {t("nav.admin")}
          </DropdownMenuItem>
        )}
        <DropdownMenuSeparator />
        <DropdownMenuItem
          variant="destructive"
          onClick={async () => {
            await signOut();
            router.push("/");
            router.refresh();
          }}
        >
          <LogOut /> {t("nav.logout")}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
