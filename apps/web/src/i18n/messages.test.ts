// Cohérence des traductions : chaque texte garde les variables {…} et les balises <…> de la version française.
// Lancé par `npm run test:i18n -w web`.

import assert from "node:assert/strict";
import { test } from "node:test";
import { LOCALES } from "./config";
import { MESSAGES } from "./messages";
import { createTranslator } from "./translate";

type Node = string | { [key: string]: Node };

function leaves(node: Node, prefix = ""): [string, string][] {
  if (typeof node === "string") return [[prefix, node]];
  return Object.entries(node).flatMap(([key, child]) => leaves(child, prefix ? `${prefix}.${key}` : key));
}

const markers = (text: string) => [...text.matchAll(/\{\w+\}|<\/?\w+>/g)].map((m) => m[0]).sort().join(" ");
// Les formes plurielles (one/few/many) peuvent omettre {count} ; on compare donc chaque forme à « other ».
const signature = (key: string, text: string, all: Map<string, string>) => {
  const plural = key.match(/^(.*)\.(one|few|many)$/);
  const reference = plural ? all.get(`${plural[1]}.other`) : undefined;
  return plural && reference ? markers(reference).replace("{count}", "").trim() === markers(text).replace("{count}", "").trim() : null;
};

const source = new Map(leaves(MESSAGES.fr as unknown as Node));

for (const locale of LOCALES) {
  test(`${locale} : mêmes variables et balises que le français`, () => {
    const entries = new Map(leaves(MESSAGES[locale] as unknown as Node));
    for (const [key, text] of entries) {
      const pluralCheck = signature(key, text, entries);
      if (pluralCheck !== null) {
        assert.ok(pluralCheck, `${locale}.${key} : ${text}`);
        continue;
      }
      const reference = source.get(key);
      if (reference === undefined) continue; // forme plurielle propre à la langue (few/many)
      assert.equal(markers(text), markers(reference), `${locale}.${key}`);
    }
  });
}

test("pluriels : règle de chaque langue (polonais : 1, 2–4, 5+)", () => {
  const pl = createTranslator(MESSAGES.pl, "pl");
  assert.equal(pl("match.spectators", { count: 1 }), "1 widz");
  assert.equal(pl("chat.unread", { count: 3 }), "3 nieprzeczytane wiadomości");
  assert.equal(pl("chat.unread", { count: 5 }), "5 nieprzeczytanych wiadomości");
  const fr = createTranslator(MESSAGES.fr, "fr");
  assert.equal(fr("match.spectators", { count: 1 }), "1 spectateur");
  assert.equal(fr("match.spectators", { count: 2 }), "2 spectateurs");
  assert.equal(fr("friends.buttonBadge", { count: 1 }), "Amis (1 nouveauté)");
});
