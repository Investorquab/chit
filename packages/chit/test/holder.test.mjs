import { test } from "node:test";
import assert from "node:assert/strict";
import {
  generateSigningKey, keySetDocument, issue, narrow, verify, inspect, staticKeyResolver, createGuard,
  prove, holderClaim, canonicalJson, CHECKS, PROOF_MAX_AGE_SECONDS,
} from "../src/index.js";

const BRAND = "https://northbeam-audio.example";
const AGENCY = "https://brand-desk.example";
const LENA = "https://lena.sponsordesk.example";
const OTHER = "https://someone-else.example";
const NOW = Math.floor(Date.now() / 1000);
const DAY = 86_400;
const CAP = { do: "sponsor.offer", max: { amountUsd: 800 }, in: { format: ["integration"] }, uses: 3 };
const OFFER = { do: "sponsor.offer", args: { format: "integration", amountUsd: 720 } };

async function setup() {
  const brandKey = await generateSigningKey();
  const agencyKey = await generateSigningKey();
  const holder = await generateSigningKey();
  const thief = await generateSigningKey();
  const resolveKey = staticKeyResolver({ [BRAND]: keySetDocument([brandKey]), [AGENCY]: keySetDocument([agencyKey]) });
  const bound = await issue({ key: brandKey, iss: BRAND, aud: [AGENCY, LENA], can: [CAP], nbf: NOW - 10, exp: NOW + DAY, cnf: await holderClaim(holder.publicJwk) });
  return { brandKey, agencyKey, holder, thief, resolveKey, bound };
}

const check = (chit, resolveKey, options = {}) => verify(chit, { audience: LENA, request: OFFER, resolveKey, now: NOW, ...options });

test("verify runs eight checks, the last of them holder", () => {
  assert.deepEqual(CHECKS, ["format", "signature", "chain", "audience", "time", "revocation", "capability", "holder"]);
});

test("a bound chit with its holder's proof for this request is accepted", async () => {
  const { bound, holder, resolveKey } = await setup();
  const proof = await prove(bound, { key: holder, audience: LENA, request: OFFER, now: NOW });
  const result = await check(bound, resolveKey, { proof });
  assert.equal(result.ok, true, result.reason);
  assert.equal(result.checks.at(-1).id, "holder");
  assert.match(result.checks.at(-1).detail, /^proof signed by key /);
  assert.equal(typeof result.proofId, "string");
});

test("a copied bound chit is refused at holder: without a proof, or with a thief's", async () => {
  const { bound, thief, resolveKey } = await setup();
  const none = await check(bound, resolveKey);
  assert.equal(none.failed, "holder");
  assert.match(none.reason, /no proof came with it/);
  const proof = await prove(bound, { key: thief, audience: LENA, request: OFFER, now: NOW });
  const stolen = await check(bound, resolveKey, { proof });
  assert.equal(stolen.failed, "holder");
  assert.equal(stolen.reason, "the proof was not signed by the key this chit is bound to");
});

test("a proof is good only for its own site, chit, request and moment", async () => {
  const { bound, holder, resolveKey, brandKey } = await setup();
  const make = (over = {}) => prove(bound, { key: holder, audience: LENA, request: OFFER, now: NOW, ...over });
  assert.match((await check(bound, resolveKey, { proof: await make({ audience: OTHER }) })).reason, /made for another site/);
  assert.match((await check(bound, resolveKey, { proof: await make({ request: { do: "sponsor.offer", args: { format: "integration", amountUsd: 600 } } }) })).reason, /different request/);
  assert.match((await check(bound, resolveKey, { proof: await make({ now: NOW - PROOF_MAX_AGE_SECONDS - 1 }) })).reason, /too old/);
  const other = await issue({ key: brandKey, iss: BRAND, aud: [LENA], can: [CAP], nbf: NOW - 10, exp: NOW + DAY, cnf: await holderClaim(holder.publicJwk) });
  const forOther = await prove(other, { key: holder, audience: LENA, request: OFFER, now: NOW });
  assert.match((await check(bound, resolveKey, { proof: forOther })).reason, /another chit/);
  const proof = await make();
  const [h, c, s] = proof.split(".");
  const flipped = `${h}.${c}.${s.slice(0, -2)}${s.at(-2) === "A" ? "B" : "A"}${s.at(-1)}`;
  assert.equal((await check(bound, resolveKey, { proof: flipped })).failed, "holder");
});

test("argument order does not change a proof", async () => {
  assert.equal(canonicalJson({ b: 1, a: { d: 2, c: [3, { f: 1, e: 0 }] } }), '{"a":{"c":[3,{"e":0,"f":1}],"d":2},"b":1}');
  const { bound, holder, resolveKey } = await setup();
  const proof = await prove(bound, { key: holder, audience: LENA, request: { do: "sponsor.offer", args: { amountUsd: 720, format: "integration" } }, now: NOW });
  assert.equal((await check(bound, resolveKey, { proof })).ok, true);
});

test("a site may require bound chits", async () => {
  const { brandKey, resolveKey } = await setup();
  const open = await issue({ key: brandKey, iss: BRAND, aud: [LENA], can: [CAP], nbf: NOW - 10, exp: NOW + DAY });
  const loose = await check(open, resolveKey);
  assert.equal(loose.ok, true);
  assert.match(loose.checks.at(-1).detail, /not bound/);
  const strict = await check(open, resolveKey, { requireHolder: true });
  assert.equal(strict.failed, "holder");
  assert.match(strict.reason, /only chits bound to a holder key/);
});

test("a site in the middle may bind a copy to the next holder, but never unbind it", async () => {
  const { bound, agencyKey, resolveKey } = await setup();
  const next = await generateSigningKey();
  const copy = await narrow(bound, { key: agencyKey, iss: AGENCY, aud: [LENA], can: [{ ...CAP, uses: 1 }], cnf: await holderClaim(next.publicJwk) });
  const proof = await prove(copy, { key: next, audience: LENA, request: OFFER, now: NOW });
  assert.equal((await check(copy, resolveKey, { proof })).ok, true);
  const unbound = await narrow(bound, { key: agencyKey, iss: AGENCY, aud: [LENA], can: [{ ...CAP, uses: 1 }] });
  const result = await check(unbound, resolveKey);
  assert.equal(result.failed, "chain");
  assert.match(result.reason, /drops the holder key/);
});

test("the guard takes each proof once", async () => {
  const { bound, holder, resolveKey } = await setup();
  const guard = createGuard({ origin: LENA, resolveKey, now: NOW, requireHolder: true });
  const proof = await prove(bound, { key: holder, audience: LENA, request: OFFER, now: NOW });
  const first = await guard.run(bound, OFFER, async () => ({ ok: true }), { proof });
  assert.equal(first.ok, true, first.reason);
  const again = await guard.run(bound, OFFER, async () => ({ ok: true }), { proof });
  assert.equal(again.failed, "holder");
  assert.equal(again.reason, "this proof was used already");
  const fresh = await prove(bound, { key: holder, audience: LENA, request: OFFER, now: NOW });
  assert.equal((await guard.run(bound, OFFER, async () => ({ ok: true }), { proof: fresh })).ok, true);
});

test("inspect shows the binding without a proof", async () => {
  const { bound, resolveKey, holder } = await setup();
  const result = await inspect(bound, { resolveKey, now: NOW });
  assert.equal(result.ok, true, result.reason);
  assert.match(result.checks.at(-1).detail, /^bound to key .*each request needs a proof/);
  assert.equal(result.links[0].holder, (await holderClaim(holder.publicJwk)).jkt);
});

test("a malformed binding is refused at format", async () => {
  const { brandKey } = await setup();
  await assert.rejects(issue({ key: brandKey, iss: BRAND, aud: [LENA], can: [CAP], exp: NOW + DAY, cnf: { jkt: "short" } }), /cnf/);
});
