// Informations légales partagées par le pied de page et les pages légales.

export const SITE_URL = "https://duelarena.fr";
export const CONTACT_EMAIL = "contact@duelarena.fr";
export const MIN_AGE = 15;
export const LEGAL_UPDATED = "15 octobre 2026";

/** Hébergeur (cocontractant Hostinger pour l'Union européenne, d'après ses conditions générales). */
export const HOST = {
  name: "Hostinger International Limited",
  address: "61 Lordou Vironos str., 6023 Larnaca, Chypre",
  website: "https://www.hostinger.fr",
};

export const LEGAL_LINKS = [
  { href: "/mentions-legales", label: "Mentions légales" },
  { href: "/cgu", label: "Conditions d'utilisation" },
  { href: "/confidentialite", label: "Confidentialité" },
  { href: "/cookies", label: "Cookies" },
] as const;
