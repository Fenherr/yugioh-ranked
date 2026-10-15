import { describe, expect, it } from "vitest";
import { findForbiddenWord, normalizeWord } from "./forbidden-words.ts";

describe("mots interdits dans les pseudos", () => {
  it("normalise accents, chiffres, symboles et lettres répétées", () => {
    expect(normalizeWord("C0NN4RD")).toBe("conard");
    expect(normalizeWord("Modérateur")).toBe("moderateur");
    expect(normalizeWord("$al0pe_")).toBe("salope");
  });

  it("détecte insultes et usurpations, même déguisées", () => {
    expect(findForbiddenWord("c0nn4rd")).toBe("connard");
    expect(findForbiddenWord("xXfuckerXx")).not.toBeNull();
    expect(findForbiddenWord("Le_Moderateur")).toBe("moderateur");
    expect(findForbiddenWord("Admin")).toBe("admin");
    expect(findForbiddenWord("support-duelarena")).not.toBeNull();
    expect(findForbiddenWord("KonamiOfficial")).not.toBeNull();
    expect(findForbiddenWord("kurwa.mac")).toBe("kurwa");
  });

  it("n'interdit pas les mots courts à l'intérieur d'un pseudo", () => {
    expect(findForbiddenWord("Conan")).toBeNull();
    expect(findForbiddenWord("Faucon")).toBeNull();
    expect(findForbiddenWord("Kaiba_Seto")).toBeNull();
    expect(findForbiddenWord("modeste")).toBeNull();
    expect(findForbiddenWord("UniqueTechnique")).toBeNull();
    expect(findForbiddenWord("Le_Therapeute")).toBeNull();
    expect(findForbiddenWord("pd")).toBe("pd");
    expect(findForbiddenWord("le.pd")).toBe("pd");
  });

  it("prend en compte les mots ajoutés par les admins", () => {
    expect(findForbiddenWord("Dragonnoir")).toBeNull();
    expect(findForbiddenWord("Dragonnoir", ["dragonnoir"])).toBe("dragonnoir");
  });
});
