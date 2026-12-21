// Hopwell's server: what it signs for each trick, checked with the chit library as Lena's
// site would check it.

import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { ATTEMPTS, keySet, passOn, resetKeyCache } from "../server/agency.js";
import { MemoryKv } from "../demo/kv.js";
import { LOCAL } from "../demo/sites.js";
import { generateSigningKey, issue, keySetDocument, staticKeyResolver, verify } from "../lib/chit/index.js";

const now = Math.floor(Date.now() / 1000);
let kv;
let brand;

beforeEach(async () => {
  resetKeyCache();
  kv = new MemoryKv();
  brand = await generateSigningKey({ alg: "ES256" });
});

async function brandChit({ formats = ["integration"], aud = [LOCAL.creator, LOCAL.agency] } = {}) {
  return issue({ key: brand, iss: LOCAL.brand, aud, can: [{ do: "sponsor.offer", max: { amountUsd: 800 }, in: { format: formats, creator: ["lenatechreviews"] }, uses: 1 }], nbf: now - 5, exp: now + 3 * 86400 });
}

async function resolver() {
  return staticKeyResolver({ [LOCAL.brand]: await keySetDocument([brand]), [LOCAL.agency]: await keySet(kv) });
}

async function lenaChecks(body) {
  return verify(body.chit, { audience: LOCAL.creator, request: { do: "sponsor.offer", args: { creator: "lenatechreviews", format: body.offer.format, amountUsd: body.offer.amountUsd } }, resolveKey: await resolver(), now });
}

test("without storage it signs nothing, and it refuses a missing chit or an unknown trick", async () => {
  assert.equal((await passOn({ chit: "x", attempt: "honest" }, { kv: null })).status, 503);
  assert.equal((await passOn({ attempt: "honest" }, { kv })).status, 400);
  assert.equal((await passOn({ chit: await brandChit(), attempt: "nope" }, { kv })).status, 400);
  assert.equal((await passOn({ chit: "not.a.chit", attempt: "honest" }, { kv })).status, 400);
});

test("every trick fails at the check it names, and the honest copy passes", async () => {
  const chit = await brandChit();
  for (const [name, trick] of Object.entries(ATTEMPTS)) {
    if (name === "format") continue;
    const { status, body } = await passOn({ chit, attempt: name }, { kv, resolveKey: await resolver(), now });
    assert.equal(status, 201, name);
    assert.equal(body.received.ok, true, name);
    const result = await lenaChecks(body);
    if (trick.expect === "accepted") assert.equal(result.ok, true, name);
    else assert.equal(result.failed, trick.expect, `${name}: ${result.reason}`);
  }
});

test("adding a format: refused at the chain check, or not tried when every format is allowed", async () => {
  const { body } = await passOn({ chit: await brandChit(), attempt: "format" }, { kv, resolveKey: await resolver(), now });
  assert.equal((await lenaChecks(body)).failed, "chain");
  assert.equal(body.offer.format, "short");
  const all = await brandChit({ formats: ["integration", "short", "dedicated"] });
  assert.equal((await passOn({ chit: all, attempt: "format" }, { kv, resolveKey: await resolver(), now })).status, 409);
});

test("a chit not meant for Hopwell: its own check says so, and Lena refuses its copy", async () => {
  const chit = await brandChit({ aud: [LOCAL.creator] });
  const { body } = await passOn({ chit, attempt: "honest" }, { kv, resolveKey: await resolver(), now });
  assert.equal(body.received.ok, false);
  assert.match(body.received.reason, /not for http:\/\/agency\.localhost:8093/);
  const result = await lenaChecks(body);
  assert.equal(result.failed, "chain");
  assert.match(result.reason, /was not allowed to pass this chit on/);
});

test("the changes list marks what is wider than Fernwick's link", async () => {
  const { body } = await passOn({ chit: await brandChit(), attempt: "raise" }, { kv, resolveKey: await resolver(), now });
  const limit = body.changes.find((c) => c.field === "limit");
  assert.deepEqual([limit.from, limit.to, limit.wider], ["$800", "$2,000", true]);
  assert.equal(body.changes.find((c) => c.field === "valid until").wider, false);
});
