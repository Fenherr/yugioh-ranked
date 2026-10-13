import { describe, expect, it } from "vitest";
import { findPairs, type QueueEntry, ratingWindow } from "./pairing.ts";

const entry = (userId: string, rating: number, joinedAt = 0, lastOpponentId?: string): QueueEntry => ({
  userId,
  rating,
  joinedAt,
  lastOpponentId,
});
const ids = (pairs: [QueueEntry, QueueEntry][]) => pairs.map(([a, b]) => [a.userId, b.userId]);

describe("ratingWindow", () => {
  it("s'élargit de 50 toutes les 10 s, plafonnée à 500", () => {
    expect(ratingWindow(0)).toBe(100);
    expect(ratingWindow(9_999)).toBe(100);
    expect(ratingWindow(10_000)).toBe(150);
    expect(ratingWindow(60_000)).toBe(400);
    expect(ratingWindow(10 * 60_000)).toBe(500);
  });
});

describe("findPairs", () => {
  it("apparie le joueur le plus proche en cote", () => {
    const pairs = findPairs([entry("a", 1500), entry("b", 1580), entry("c", 1520)], 0);
    expect(ids(pairs)).toEqual([["a", "c"]]);
  });

  it("n'apparie pas au-delà de la fenêtre, puis apparie après attente", () => {
    const queue = [entry("a", 1500, 0), entry("b", 1750, 0)];
    expect(findPairs(queue, 1_000)).toEqual([]);
    // Après 30 s : fenêtre de 250.
    expect(ids(findPairs(queue, 30_000))).toEqual([["a", "b"]]);
  });

  it("sert en priorité ceux qui attendent depuis le plus longtemps", () => {
    const pairs = findPairs([entry("new", 1500, 50_000), entry("old", 1560, 0), entry("mid", 1540, 20_000)], 50_000);
    expect(ids(pairs)).toEqual([["old", "mid"]]);
  });

  it("évite le rematch si une autre option existe", () => {
    const pairs = findPairs([entry("a", 1500, 0, "b"), entry("b", 1500, 1), entry("c", 1550, 2)], 10);
    expect(ids(pairs)).toEqual([["a", "c"]]);
    // Seule option : le rematch est accepté.
    expect(ids(findPairs([entry("a", 1500, 0, "b"), entry("b", 1500, 1)], 10))).toEqual([["a", "b"]]);
  });

  it("forme plusieurs paires sans réutiliser un joueur", () => {
    const pairs = findPairs([entry("a", 1500), entry("b", 1510), entry("c", 1800), entry("d", 1820), entry("e", 2400)], 0);
    expect(ids(pairs)).toEqual([
      ["a", "b"],
      ["c", "d"],
    ]);
  });
});
