import { FORMATS, type FormatId } from "@ygo/shared";
import type { Messages } from "@/i18n/messages/fr";
import type { Keys } from "@/i18n/translate";

type Translate = (key: Keys<Messages>) => string;

/** Nom complet d'un format : « Yu-Gi-Oh! Genesys », « Magic Commander »… */
export function formatLabel(t: Translate, format: FormatId) {
  return `${t(`games.${FORMATS[format].game}`)} ${t(`formats.${format}`)}`;
}
