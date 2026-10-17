// Formats de jeu proposés sur le site : moteur de match, classement et règles de base de chacun.

import type { GameKind } from "./games.ts";

export type FormatId = "YGO_STANDARD" | "YGO_GENESYS" | "YGO_EDISON" | "MTG_STANDARD" | "MTG_PAUPER" | "MTG_COMMANDER";

/** Formats 1 contre 1 (moteur Bo3 en 50 minutes, déclaration / confirmation, classement). */
export type DuelFormatId = Exclude<FormatId, "MTG_COMMANDER">;

export type FormatInfo = {
  id: FormatId;
  game: GameKind;
  /** `DUEL` : Bo3 en 50 min entre deux joueurs ; `COMMANDER` : partie unique à 2-4 joueurs, sans chrono. */
  engine: "DUEL" | "COMMANDER";
  /** Le format a un classement (cote, saisons). */
  ranked: boolean;
  /** Points de vie de départ (moteur Bo3). */
  startingLp: number;
  /** Boutons de perte rapide de PV dans la salle. */
  quickDamage: readonly number[];
  /** Bouton « PV ÷ 2 » (effets courants en Yu-Gi-Oh!). */
  halve: boolean;
};

export const FORMATS: Record<FormatId, FormatInfo> = {
  YGO_STANDARD: { id: "YGO_STANDARD", game: "YUGIOH", engine: "DUEL", ranked: true, startingLp: 8000, quickDamage: [100, 500, 1000], halve: true },
  YGO_GENESYS: { id: "YGO_GENESYS", game: "YUGIOH", engine: "DUEL", ranked: true, startingLp: 8000, quickDamage: [100, 500, 1000], halve: true },
  YGO_EDISON: { id: "YGO_EDISON", game: "YUGIOH", engine: "DUEL", ranked: true, startingLp: 8000, quickDamage: [100, 500, 1000], halve: true },
  MTG_STANDARD: { id: "MTG_STANDARD", game: "MAGIC", engine: "DUEL", ranked: true, startingLp: 20, quickDamage: [1, 2, 3, 5], halve: false },
  MTG_PAUPER: { id: "MTG_PAUPER", game: "MAGIC", engine: "DUEL", ranked: true, startingLp: 20, quickDamage: [1, 2, 3, 5], halve: false },
  MTG_COMMANDER: { id: "MTG_COMMANDER", game: "MAGIC", engine: "COMMANDER", ranked: false, startingLp: 40, quickDamage: [1, 5, 10], halve: false },
};

export const FORMAT_IDS = Object.keys(FORMATS) as FormatId[];

/** Formats d'un jeu, dans l'ordre d'affichage (le premier est le format par défaut du jeu). */
export const GAME_FORMATS: Record<GameKind, readonly FormatId[]> = {
  YUGIOH: ["YGO_STANDARD", "YGO_GENESYS", "YGO_EDISON"],
  MAGIC: ["MTG_COMMANDER", "MTG_STANDARD", "MTG_PAUPER"],
};

export const DUEL_FORMATS = FORMAT_IDS.filter((f): f is DuelFormatId => FORMATS[f].engine === "DUEL");

export function isFormat(value: unknown): value is FormatId {
  return typeof value === "string" && value in FORMATS;
}

export function isDuelFormat(value: unknown): value is DuelFormatId {
  return isFormat(value) && FORMATS[value].engine === "DUEL";
}

/** Plafond de points d'un deck Genesys (valeur standard de Konami ; un organisateur peut la changer). */
export const GENESYS_POINT_CAP = 100;
