import type { Locale } from "../config";
import { de } from "./de";
import { en } from "./en";
import { es } from "./es";
import { fr, type Messages } from "./fr";
import { it } from "./it";
import { nl } from "./nl";
import { pl } from "./pl";
import { pt } from "./pt";

/** Tous les dictionnaires (chargés côté serveur ; le navigateur ne reçoit que celui de sa langue). */
export const MESSAGES: Record<Locale, Messages> = { fr, en, de, es, it, pt, nl, pl };
