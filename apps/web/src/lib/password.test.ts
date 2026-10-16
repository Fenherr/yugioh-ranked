// Hachage des mots de passe (Argon2id) et migration des anciens hachages scrypt.
// Lancé par `npm run test:unit -w web` (Docker requis pour le test de migration).

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { prisma } from "@ygo/db";
import { hashPassword as legacyScrypt } from "better-auth/crypto";
import { ARGON2_OPTIONS, hashPassword, verifyPassword } from "./password";

test("Argon2id : paramètres dans le hachage, sel aléatoire, vérification", async () => {
  const first = await hashPassword("Mot-de-passe-2026!");
  const second = await hashPassword("Mot-de-passe-2026!");
  assert.match(first, new RegExp(`^\\$argon2id\\$v=19\\$m=${ARGON2_OPTIONS.memoryCost},t=${ARGON2_OPTIONS.timeCost},p=${ARGON2_OPTIONS.parallelism}\\$`));
  assert.notEqual(first, second, "deux hachages du même mot de passe diffèrent (sel)");
  assert.equal(await verifyPassword({ hash: first, password: "Mot-de-passe-2026!" }), true);
  assert.equal(await verifyPassword({ hash: first, password: "mot-de-passe-2026!" }), false);
});

test("ancien hachage scrypt : accepté une fois, puis remplacé par Argon2id", async () => {
  const id = randomUUID();
  const legacy = await legacyScrypt("Ancien-mdp-2025");
  await prisma.user.create({ data: { id, name: id, email: `${id}@example.test` } });
  try {
    await prisma.account.create({ data: { id, accountId: id, providerId: "credential", userId: id, password: legacy } });
    assert.equal(await verifyPassword({ hash: legacy, password: "mauvais" }), false);
    assert.equal((await prisma.account.findUniqueOrThrow({ where: { id } })).password, legacy, "inchangé si le mot de passe est faux");

    assert.equal(await verifyPassword({ hash: legacy, password: "Ancien-mdp-2025" }), true);
    const upgraded = (await prisma.account.findUniqueOrThrow({ where: { id } })).password!;
    assert.match(upgraded, /^\$argon2id\$/);
    assert.equal(await verifyPassword({ hash: upgraded, password: "Ancien-mdp-2025" }), true);
  } finally {
    await prisma.user.delete({ where: { id } });
    await prisma.$disconnect();
  }
});
