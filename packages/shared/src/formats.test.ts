import { describe, expect, it } from "vitest";
import { commanderQueueSize, parseQueueMode, QUEUE_MODES } from "./events.ts";
import { DUEL_FORMATS, FORMATS, GAME_FORMATS, isDuelFormat } from "./formats.ts";
import { applyLive, initialLiveState, startingLpOf } from "./live.ts";

describe("formats", () => {
  it("chaque jeu a ses formats ; seul Commander n'est pas un duel classé", () => {
    expect(GAME_FORMATS.YUGIOH).toEqual(["YGO_STANDARD", "YGO_GENESYS", "YGO_EDISON"]);
    expect(GAME_FORMATS.MAGIC).toEqual(["MTG_COMMANDER", "MTG_STANDARD", "MTG_PAUPER"]);
    expect(DUEL_FORMATS).not.toContain("MTG_COMMANDER");
    expect(DUEL_FORMATS.every((f) => FORMATS[f].ranked)).toBe(true);
    expect(isDuelFormat("MTG_PAUPER")).toBe(true);
    expect(isDuelFormat("MTG_COMMANDER")).toBe(false);
  });

  it("files : une classée et une non classée par format 1 contre 1, une par taille de table en Commander", () => {
    expect(QUEUE_MODES).toHaveLength(DUEL_FORMATS.length * 2 + 3);
    expect(parseQueueMode("YGO_GENESYS:RANKED")).toEqual({ format: "YGO_GENESYS", ranked: true, players: null });
    expect(parseQueueMode("MTG_STANDARD:UNRANKED")).toEqual({ format: "MTG_STANDARD", ranked: false, players: null });
    expect(commanderQueueSize("MTG_COMMANDER:3")).toBe(3);
  });

  it("PV de départ du format : 8 000 en Yu-Gi-Oh!, 20 en Magic, et remis à cette valeur à chaque manche", () => {
    expect(initialLiveState(FORMATS.YGO_EDISON.startingLp).lp).toEqual([8000, 8000]);
    const mtg = initialLiveState(FORMATS.MTG_PAUPER.startingLp);
    expect(mtg.lp).toEqual([20, 20]);
    const lost = applyLive(mtg, { type: "GAME_LOST", slot: 0 }, new Date());
    if (!lost.ok) throw new Error(lost.error);
    expect(lost.state.lp).toEqual([20, 20]);
    // Ancien état sans PV de départ enregistrés : 8 000.
    const { startingLp: _ignored, ...legacy } = initialLiveState();
    expect(startingLpOf(legacy)).toBe(8000);
  });
});
