import { notFound } from "next/navigation";

// Adresse inconnue : page 404 du site (avec en-tête, pied de page et langue), plutôt que celle de Next.
export default function UnknownPage() {
  notFound();
}
