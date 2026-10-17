import { describe, expect, it } from "vitest";
import { canJudge, canModerate } from "./roles.ts";

describe("rôles", () => {
  it("hiérarchie joueur < judge < modérateur < admin", () => {
    expect(["user", "judge", "moderator", "admin"].map((r) => canJudge(r))).toEqual([false, true, true, true]);
    expect(["user", "judge", "moderator", "admin"].map((r) => canModerate(r))).toEqual([false, false, true, true]);
    expect(canJudge(null)).toBe(false);
    expect(canModerate(undefined)).toBe(false);
  });
});
