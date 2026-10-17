"use client";

import { Gavel, LogOut, Menu, Settings, Shield, ShieldCheck, Swords, User, X } from "lucide-react";
import { canJudge, canModerate, type JudgeCallSummary } from "@ygo/shared";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { usePathname, useRouter } from "next/navigation";
import { toast } from "sonner";
import { FriendsPanel } from "@/components/friends/friends-panel";
import { GameSwitcher } from "@/components/game-switcher";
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
import { formatLabel } from "@/lib/format-label";
import { useGame } from "@/lib/game";
import { signOut, useSession } from "@/lib/auth-client";
import { useSocket, useSocketEvent } from "@/lib/realtime";
import { playSound } from "@/lib/sounds";
import { SITE_NAME } from "@/lib/site";

export function SiteHeader() {
  return (
    <header className="sticky top-0 z-40 border-b bg-background/80 backdrop-blur">
      <div className="mx-auto flex h-14 max-w-6xl items-center gap-4 px-4 sm:gap-6">
        <Link href="/" className="flex shrink-0 items-center gap-2 font-semibold tracking-tight" aria-label={SITE_NAME}>
          <Swords className="size-5 text-primary" />
          <span className="max-sm:hidden">{SITE_NAME}</span>
        </Link>
        {/* Grand écran : tout dans la barre. Sous lg, liens, jeu / format et connexion passent dans le menu. */}
        <nav className="flex items-center gap-4 text-sm text-muted-foreground max-lg:hidden">
          <NavLinks />
        </nav>
        <div className="ml-auto flex items-center gap-2">
          <div className="max-lg:hidden">
            <GameSwitcher />
          </div>
          <JudgeLink />
          <JudgeCallAlert />
          <Friends />
          <UserArea />
          <MobileMenu />
        </div>
      </div>
    </header>
  );
}

function NavLinks({ className = "hover:text-foreground" }: { className?: string }) {
  const t = useT();
  return (
    <>
      <Link href="/play" className={className}>
        {t("nav.play")}
      </Link>
      <Link href="/leaderboard" className={className}>
        {t("nav.leaderboard")}
      </Link>
      <Link href="/watch" className={className}>
        {t("nav.live")}
      </Link>
      <Link href="/banlist" className={className}>
        {t("nav.banlist")}
      </Link>
      <GlossaryLink className={className} />
    </>
  );
}

/**
 * Menu des petits écrans (sous lg) : liens, choix du jeu et du format, connexion / inscription.
 * Panneau rendu dans un portail (le flou de l'en-tête piège les éléments `fixed`).
 */
function MobileMenu() {
  const t = useT();
  const { data: session, isPending } = useSession();
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  const item = "rounded-md px-3 py-2 text-sm hover:bg-accent hover:text-foreground";
  return (
    <>
      <Button
        variant="ghost"
        size="icon"
        className="lg:hidden"
        aria-label={t("nav.menu")}
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        {open ? <X /> : <Menu />}
      </Button>
      {open &&
        createPortal(
          <div className="fixed inset-x-0 top-14 bottom-0 z-40 lg:hidden">
            <button
              type="button"
              aria-hidden
              tabIndex={-1}
              className="absolute inset-0 bg-black/40"
              onClick={() => setOpen(false)}
            />
            {/* Refermé dès qu'un lien est suivi (pas de usePathname ici : l'en-tête est rendu hors <Suspense>). */}
            <div
              className="relative border-b bg-background p-4 shadow-lg"
              onClick={(event) => {
                if ((event.target as HTMLElement).closest("a")) setOpen(false);
              }}
            >
              <nav className="grid gap-1 text-muted-foreground" aria-label={t("nav.menu")}>
                <NavLinks className={item} />
              </nav>
              <div className="mt-3 border-t pt-3">
                <GameSwitcher />
              </div>
              {!isPending && !session && (
                <div className="mt-3 grid grid-cols-2 gap-2 border-t pt-3">
                  <Link href="/login" className={buttonVariants({ variant: "outline" })}>
                    {t("nav.login")}
                  </Link>
                  <Link href="/register" className={buttonVariants()}>
                    {t("nav.register")}
                  </Link>
                </div>
              )}
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}

function JudgeLink() {
  const t = useT();
  const { data: session } = useSession();
  if (!canJudge(session?.user.role)) return null;
  return (
    <Link href="/judge" className={buttonVariants({ variant: "ghost", size: "sm" })}>
      <Gavel className="text-primary" /> <span className="max-sm:hidden">{t("nav.judge")}</span>
    </Link>
  );
}

/** Glossaire des mots-clés : proposé quand Magic est le jeu choisi. */
function GlossaryLink({ className }: { className: string }) {
  const t = useT();
  if (useGame() !== "MAGIC") return null;
  return (
    <Link href="/glossary" className={className}>
      {t("nav.glossary")}
    </Link>
  );
}

/** Judges et admins : son et notification à chaque nouvel appel (jeux qu'ils arbitrent), sauf pendant leur propre match. */
function JudgeCallAlert() {
  const { data: session } = useSession();
  if (!canJudge(session?.user.role)) return null;
  return <JudgeCallWatcher />;
}

function JudgeCallWatcher() {
  const t = useT();
  const router = useRouter();
  const pathname = usePathname();
  const { socket, connected } = useSocket();
  // Appels déjà connus (null avant la première liste : les appels existants ne sonnent pas).
  const known = useRef<Set<string> | null>(null);
  const activeMatchId = useRef<string | null>(null);
  const onJudgeBoard = pathname === "/judge";

  useEffect(() => {
    if (!connected) return;
    socket.emit("session:get", (response) => {
      if (response.ok) activeMatchId.current = response.data.activeMatchId;
    });
    socket.emit("judge:subscribe", (response) => {
      if (response.ok) known.current = new Set(response.data.filter((c) => c.status === "OPEN").map((c) => c.id));
    });
  }, [socket, connected]);

  useSocketEvent(
    "session:active-match",
    useCallback((payload: { matchId: string } | null) => {
      activeMatchId.current = payload?.matchId ?? null;
    }, []),
  );
  useSocketEvent(
    "judge:calls",
    useCallback(
      (calls: JudgeCallSummary[]) => {
        const open = calls.filter((c) => c.status === "OPEN");
        const fresh = known.current ? open.filter((c) => !known.current!.has(c.id)) : [];
        known.current = new Set(open.map((c) => c.id));
        // Un judge qui joue lui-même un match n'est pas dérangé.
        if (fresh.length === 0 || activeMatchId.current) return;
        playSound("judge");
        if (onJudgeBoard) return;
        toast(t("judge.alert.title"), {
          description: t("judge.alert.text", { game: formatLabel(t, fresh[0].format), players: fresh[0].players.join(", ") }),
          action: { label: t("judge.alert.open"), onClick: () => router.push("/judge") },
        });
      },
      [onJudgeBoard, router, t],
    ),
  );
  return null;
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
      <div className="flex gap-2 max-lg:hidden">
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
        {canModerate(user.role) && (
          <DropdownMenuItem onClick={() => router.push("/moderation")}>
            <ShieldCheck /> {t("nav.moderation")}
          </DropdownMenuItem>
        )}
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
