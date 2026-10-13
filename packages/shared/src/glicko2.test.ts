import { describe, expect, it } from "vitest";
import { DEFAULT_RATING, inflateForInactivity, rateMatch, updateRating } from "./glicko2.ts";

describe("Glicko-2", () => {
  it("reproduit l'exemple du papier de Glickman", () => {
    const result = updateRating({ rating: 1500, deviation: 200, volatility: 0.06 }, [
      { opponent: { rating: 1400, deviation: 30, volatility: 0.06 }, score: 1 },
      { opponent: { rating: 1550, deviation: 100, volatility: 0.06 }, score: 0 },
      { opponent: { rating: 1700, deviation: 300, volatility: 0.06 }, score: 0 },
    ]);
    expect(result.rating).toBeCloseTo(1464.06, 1);
    expect(result.deviation).toBeCloseTo(151.52, 1);
    expect(result.volatility).toBeCloseTo(0.05999, 4);
  });

  it("victoire entre deux nouveaux joueurs : gains et pertes symétriques", () => {
    const [winner, loser] = rateMatch(DEFAULT_RATING, DEFAULT_RATING, "A_WIN");
    expect(winner.rating).toBeGreaterThan(1500);
    expect(loser.rating).toBeLessThan(1500);
    expect(winner.rating - 1500).toBeCloseTo(1500 - loser.rating, 6);
    expect(winner.deviation).toBeLessThan(350);
  });

  it("battre un joueur plus fort rapporte plus que battre un plus faible", () => {
    const me = { rating: 1600, deviation: 80, volatility: 0.06 };
    const [vsStrong] = rateMatch(me, { rating: 1900, deviation: 80, volatility: 0.06 }, "A_WIN");
    const [vsWeak] = rateMatch(me, { rating: 1300, deviation: 80, volatility: 0.06 }, "A_WIN");
    expect(vsStrong.rating - me.rating).toBeGreaterThan(vsWeak.rating - me.rating);
  });

  it("défaite des deux : les deux joueurs perdent des points", () => {
    const a = { rating: 1700, deviation: 80, volatility: 0.06 };
    const b = { rating: 1500, deviation: 80, volatility: 0.06 };
    const [newA, newB] = rateMatch(a, b, "DOUBLE_LOSS");
    expect(newA.rating).toBeLessThan(a.rating);
    expect(newB.rating).toBeLessThan(b.rating);
    // Perdre contre un joueur plus faible coûte plus cher.
    expect(a.rating - newA.rating).toBeGreaterThan(b.rating - newB.rating);
  });

  it("le RD remonte avec l'inactivité, plafonné à 350", () => {
    const player = { rating: 1800, deviation: 60, volatility: 0.06 };
    const now = new Date("2026-10-13");
    expect(inflateForInactivity(player, new Date("2026-10-10"), now)).toEqual(player);
    expect(inflateForInactivity(player, new Date("2026-06-01"), now).deviation).toBeGreaterThan(60);
    expect(inflateForInactivity(player, new Date("2000-01-01"), now).deviation).toBe(350);
    expect(inflateForInactivity(player, null, now)).toEqual(player);
  });
});
