import { test } from "node:test";
import assert from "node:assert/strict";
import { InspectChit } from "../bridge/inspect-chit.js";
import { registerActions } from "../bridge/bridge-actions.js";
import { checkSchema } from "../runtime/actions.js";
import { generateSigningKey, issue, narrow, keySetDocument, staticKeyResolver, staticRevocationResolver } from "../lib/chit/index.js";

const noneRevoked = staticRevocationResolver({});

const exp = Math.floor(Date.now() / 1000) + 3600;
const CAP = { do: "sponsor.offer", max: { amountUsd: 800 }, in: { format: ["integration"] }, uses: 1 };

async function chain(max) {
  const brand = await generateSigningKey();
  const agency = await generateSigningKey();
  const root = await issue({ key: brand, iss: "https://brand.example", aud: ["https://agency.example", "https://creator.example"], can: [CAP], exp });
  const chit = await narrow(root, { key: agency, iss: "https://agency.example", aud: ["https://creator.example"], can: [{ ...CAP, max: { amountUsd: max } }], exp });
  const keys = staticKeyResolver({ "https://brand.example": await keySetDocument([brand]), "https://agency.example": await keySetDocument([agency]) });
  return { chit, keys };
}

test("inspect_chit: a shared read for every site, with the chit only as private context", () => {
  const def = InspectChit.definition();
  assert.equal(def.effect, "read");
  assert.equal(def.availability, "bridge");
  assert.deepEqual(def.callerOrigins, ["*"]);
  assert.deepEqual(def.slyData, { reads: ["chit"] });
  assert.equal(Object.hasOwn(def.inputSchema.properties, "chit"), false, "the chit is never an argument");
});

test("inspect_chit explains an honest copy, and names what a wider copy widened", async () => {
  const honest = await chain(600);
  const ok = await InspectChit.run({}, honest.chit, honest.keys, noneRevoked);
  assert.equal(ok.ok, true);
  assert.deepEqual(ok.links.map((l) => l.signedBy), ["https://brand.example", "https://agency.example"]);
  assert.equal(ok.checkedAgainst, "what the chit itself names, at its own limits");
  assert.ok(!JSON.stringify(ok).includes(honest.chit.slice(0, 40)), "the answer never carries the chit");

  const over = await InspectChit.run({ site: "https://creator.example", action: "sponsor.offer", argsJson: JSON.stringify({ amountUsd: 700, format: "integration" }) }, honest.chit, honest.keys, noneRevoked);
  assert.equal(over.failed, "capability");
  assert.equal(over.checkedAgainst, "the site and request given");

  const wide = await chain(2000);
  const bad = await InspectChit.run({}, wide.chit, wide.keys, noneRevoked);
  assert.equal(bad.failed, "chain");
  assert.match(bad.reason, /amountUsd 2,000 is more than 800/);
});

test("inspect_chit with no chit says how to send one", async () => {
  const none = await InspectChit.run({}, undefined);
  assert.equal(none.ok, false);
  assert.match(none.reason, /sly_data "chit"/);
});

test("every shared action's schema passes the runtime's own schema check", () => {
  const defs = [];
  registerActions({ register: (d) => defs.push(d) });
  for (const def of defs) assert.doesNotThrow(() => checkSchema(def.inputSchema), def.name);
});
