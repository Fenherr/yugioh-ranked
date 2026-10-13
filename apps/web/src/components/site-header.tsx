"use client";

import { LogOut, Shield, Swords, User } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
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
import { signOut, useSession } from "@/lib/auth-client";
import { SITE_NAME } from "@/lib/site";

export function SiteHeader() {
  return (
    <header className="sticky top-0 z-40 border-b bg-background/80 backdrop-blur">
      <div className="mx-auto flex h-14 max-w-6xl items-center gap-6 px-4">
        <Link href="/" className="flex items-center gap-2 font-semibold tracking-tight">
          <Swords className="size-5 text-primary" />
          {SITE_NAME}
        </Link>
        <nav className="flex items-center gap-4 text-sm text-muted-foreground">
          <Link href="/play" className="hover:text-foreground">
            Jouer
          </Link>
        </nav>
        <div className="ml-auto">
          <UserArea />
        </div>
      </div>
    </header>
  );
}

function UserArea() {
  const router = useRouter();
  const { data: session, isPending } = useSession();

  if (isPending) return <div className="size-8 animate-pulse rounded-full bg-muted" />;

  if (!session) {
    return (
      <div className="flex gap-2">
        <Link href="/login" className={buttonVariants({ variant: "ghost", size: "sm" })}>
          Connexion
        </Link>
        <Link href="/register" className={buttonVariants({ size: "sm" })}>
          Inscription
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
        <span className="max-w-32 truncate">{display}</span>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-48">
        <DropdownMenuGroup>
          <DropdownMenuLabel className="truncate">{user.email}</DropdownMenuLabel>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={() => router.push("/play")}>
          <User /> Mon espace
        </DropdownMenuItem>
        {user.role === "admin" && (
          <DropdownMenuItem onClick={() => router.push("/admin")}>
            <Shield /> Administration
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
          <LogOut /> Déconnexion
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
