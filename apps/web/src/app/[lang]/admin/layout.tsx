import { Shield } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: { default: "Administration", template: "%s · Administration" } };

export default function AdminLayout({ children }: LayoutProps<"/[lang]/admin">) {
  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-6 px-4 py-8">
      <div className="flex flex-wrap items-center gap-4 border-b pb-4">
        <h1 className="flex items-center gap-2 text-xl font-semibold">
          <Shield className="size-5 text-primary" /> Administration
        </h1>
        <nav className="flex gap-4 text-sm text-muted-foreground">
          <Link href="/admin" className="hover:text-foreground">
            Matchs et litiges
          </Link>
          <Link href="/admin/players" className="hover:text-foreground">
            Joueurs
          </Link>
          <Link href="/admin/words" className="hover:text-foreground">
            Mots interdits
          </Link>
        </nav>
      </div>
      {children}
    </div>
  );
}
