import { test } from "node:test";
import assert from "node:assert/strict";
import { generateSigningKey, keySetDocument, issue, narrow, decode, staticKeyResolver, prove, holderClaim } from "../lib/chit/index.js";
import { chitRequest } from "../script.js";
import { handleOffer, floorsFromEnv, parseBody } from "../server/offers.js";
import { MemoryStore, UpstashStore, storeFromEnv } from "../server/store.js";

const DESK = "https://sponsordesk-eight.vercel.app";
const BRAND = "https://fernwick-desk.vercel.app";
const AGENCY = "https://hopwell-agency.vercel.app";
const NOW = Math.floor(Date.now() / 1000);
const CAP = { do: "sponsor.offer", max: { amountUsd: 800 }, in: { format: ["integration"], creator: ["lenatechreviews"] }, uses: 1 };
const OFFER = { brand: "Fernwick Audio", format: "integration", amountUsd: 720 };

async function setup() {
  const brandKey = await generateSigningKey();
  const agencyKey = await generateSigningKey({ alg: "EdDSA" });
  const holder = await generateSigningKey();
  const cnf = await holderClaim(holder.publicJwk);
  const resolveKey = staticKeyResolver({ [BRAND]: keySetDocument([brandKey]), [AGENCY]: keySetDocument([agencyKey]) });
  const chit = await issue({ key: brandKey, iss: BRAND, aud: [AGENCY, DESK], can: [CAP], nbf: NOW - 5, exp: NOW + 3600, note: "Spring launch", cnf });
  const store = new MemoryStore();
  // The page that holds the chit's key signs a proof for each offer, unless a test sends its own.
  const proofFor = (chit, offer, key = holder) => prove(chit, { key, audience: DESK, request: chitRequest(offer) });
  const send = async (body, floors = {}) => {
    const withProof = body?.chit && body.offer && !("proof" in body) ? { ...body, proof: await proofFor(body.chit, body.offer).catch(() => undefined) } : body;
    return handleOffer(withProof, { origin: DESK, resolveKey, store, floors });
  };
  return { brandKey, agencyKey, holder, cnf, chit, store, send, proofFor };
}

test("an offer within the chit is saved, with the brand that signed it", async () => {
  const { chit, store, send } = await setup();
  const { status, body } = await send({ chit, offer: OFFER });
  assert.equal(status, 201, body.reason);
  assert.equal(body.offer.offerId, "SD-0001");
  assert.equal(body.offer.signedBy, BRAND);
  assert.equal(body.offer.note, "Spring launch");
  assert.deepEqual(body.checks.map((c) => c.id), ["format", "signature", "chain", "audience", "time", "revocation", "capability", "holder", "uses", "saved"]);
  assert.equal((await store.listOffers("lenatechreviews")).length, 1);
});

test("an offer over the chit's limit is refused and nothing is saved", async () => {
  const { chit, store, send } = await setup();
  const { status, body } = await send({ chit, offer: { ...OFFER, amountUsd: 2000 } });
  assert.equal(status, 403);
  assert.equal(body.failed, "capability");
  assert.match(body.reason, /2,000 is more than the 800/);
  assert.equal((await store.listOffers("lenatechreviews")).length, 0);
});

test("a one-use chit is refused the second time", async () => {
  const { chit, send } = await setup();
  assert.equal((await send({ chit, offer: OFFER })).status, 201);
  const second = await send({ chit, offer: OFFER });
  assert.equal(second.status, 403);
  assert.equal(second.body.failed, "uses");
});

test("below the private minimum: refused without the number, and the use is spent", async () => {
  const { chit, send } = await setup();
  const low = await send({ chit, offer: { ...OFFER, amountUsd: 300 } }, { integration: 500 });
  assert.equal(low.status, 422);
  assert.equal(low.body.failed, "minimum");
  assert.doesNotMatch(JSON.stringify(low.body), /500/);
  // Retrying the same chit at other amounts would find the minimum by trial and error.
  const again = await send({ chit, offer: OFFER }, { integration: 500 });
  assert.equal(again.status, 403);
  assert.equal(again.body.failed, "uses");
});

test("another issuer cannot spend a chit's uses by signing a chit with the same id", async () => {
  const { chit, send, store, cnf, proofFor } = await setup();
  const other = await generateSigningKey();
  const OTHER = "https://other-brand.example";
  const id = decode(chit)[0].claims.id;
  const copy = await issue({ key: other, iss: OTHER, aud: [DESK], can: [CAP], id, nbf: NOW - 5, exp: NOW + 3600, cnf });
  const resolveKey = staticKeyResolver({ [OTHER]: keySetDocument([other]) });
  const first = await handleOffer({ chit: copy, offer: OFFER, proof: await proofFor(copy, OFFER) }, { origin: DESK, resolveKey, store });
  assert.equal(first.status, 201, first.body.reason);
  const real = await send({ chit, offer: OFFER });
  assert.equal(real.status, 201, real.body.reason);
});

test("a narrowed chit from the agency works within the narrower limit only", async () => {
  const { chit, agencyKey, send, cnf } = await setup();
  const passed = await narrow(chit, { key: agencyKey, iss: AGENCY, aud: [DESK], can: [{ ...CAP, max: { amountUsd: 750 } }], cnf });
  const over = await send({ chit: passed, offer: { ...OFFER, amountUsd: 780 } });
  assert.equal(over.status, 403);
  assert.match(over.body.reason, /780 is more than the 750/);
  const within = await send({ chit: passed, offer: OFFER });
  assert.equal(within.status, 201, within.body.reason);
  assert.deepEqual(within.body.offer.passedThrough, [AGENCY]);
});

test("the agency cannot widen the brand's limit", async () => {
  const { chit, agencyKey, send, cnf } = await setup();
  const wider = await narrow(chit, { key: agencyKey, iss: AGENCY, aud: [DESK], can: [{ ...CAP, max: { amountUsd: 2000 } }], cnf });
  const { status, body } = await send({ chit: wider, offer: { ...OFFER, amountUsd: 2000 } });
  assert.equal(status, 403);
  assert.equal(body.failed, "chain");
});

test("a copied chit is refused at holder: no proof, a thief's proof, or a proof sent twice", async () => {
  const { chit, send, proofFor, store } = await setup();
  const none = await send({ chit, offer: OFFER, proof: undefined });
  assert.equal(none.status, 403);
  assert.equal(none.body.failed, "holder");
  const thief = await send({ chit, offer: OFFER, proof: await proofFor(chit, OFFER, await generateSigningKey()) });
  assert.equal(thief.body.failed, "holder");
  assert.match(thief.body.reason, /not signed by the key this chit is bound to/);
  const proof = await proofFor(chit, { ...OFFER, amountUsd: 600 });
  const changed = await send({ chit, offer: OFFER, proof });
  assert.match(changed.body.reason, /different request/);
  assert.equal((await store.listOffers("lenatechreviews")).length, 0);
});

test("a chit not bound to a holder key is refused", async () => {
  const { brandKey, send } = await setup();
  const loose = await issue({ key: brandKey, iss: BRAND, aud: [DESK], can: [CAP], nbf: NOW - 5, exp: NOW + 3600 });
  const { status, body } = await send({ chit: loose, offer: OFFER });
  assert.equal(status, 403);
  assert.equal(body.failed, "holder");
  assert.match(body.reason, /only chits bound to a holder key/);
});

test("a chit for another creator is refused", async () => {
  const { brandKey, send } = await setup();
  const other = await issue({ key: brandKey, iss: BRAND, aud: [DESK], can: [{ ...CAP, in: { ...CAP.in, creator: ["someoneelse"] } }], nbf: NOW - 5, exp: NOW + 3600 });
  const { status, body } = await send({ chit: other, offer: OFFER });
  assert.equal(status, 403);
  assert.match(body.reason, /creator "lenatechreviews" is not one this chit allows/);
});

test("missing chit, bad body and missing storage are refused", async () => {
  const { send } = await setup();
  assert.equal((await send({ offer: OFFER })).status, 401);
  assert.equal((await send(null)).status, 400);
  assert.equal((await send({ chit: "x", offer: { ...OFFER, format: "podcast" } })).status, 400);
  const noStore = await handleOffer({ chit: "x", offer: OFFER }, { origin: DESK, resolveKey: async () => null, store: null });
  assert.equal(noStore.status, 503);
  assert.equal((await send({ chit: "not.a.chit", offer: OFFER })).body.failed, "format");
});

test("floors come from the environment only, and bad JSON means no floors", () => {
  assert.deepEqual(floorsFromEnv({ CREATOR_FLOORS: '{"lenatechreviews":{"integration":500}}' }), { integration: 500 });
  assert.deepEqual(floorsFromEnv({ CREATOR_FLOORS: "{nope" }), {});
  assert.equal(parseBody('{"a":1}').a, 1);
  assert.equal(parseBody("x".repeat(30000)), null);
});

test("on Vercel without storage the desk has no store; outside Vercel it uses memory", () => {
  assert.equal(storeFromEnv({ VERCEL: "1" }), null);
});

test("the Upstash store counts uses with INCR and gives back with DECR", async () => {
  const counts = new Map();
  const fake = async (url, init) => {
    assert.equal(init.headers.authorization, "Bearer test-token");
    const results = JSON.parse(init.body).map(([cmd, key]) => {
      if (cmd === "INCR") counts.set(key, (counts.get(key) ?? 0) + 1);
      if (cmd === "DECR") counts.set(key, (counts.get(key) ?? 0) - 1);
      return { result: cmd === "EXPIRE" ? 1 : counts.get(key) };
    });
    return { ok: true, json: async () => results };
  };
  const store = new UpstashStore({ url: "https://db.example/", token: "test-token", fetchImpl: fake });
  assert.deepEqual(await store.ledger.reserve("c1:sponsor.offer", 1), { ok: true, used: 1 });
  assert.deepEqual(await store.ledger.reserve("c1:sponsor.offer", 1), { ok: false, used: 1 });
  await store.ledger.release("c1:sponsor.offer");
  assert.deepEqual(await store.ledger.reserve("c1:sponsor.offer", 1), { ok: true, used: 1 });
});

test("refusals on the server are logged for the inbox, without the chit or the minimum", async () => {
  const { chit, store, send } = await setup();
  await send({ offer: OFFER });
  await send({ chit, offer: { ...OFFER, amountUsd: 300 } }, { integration: 500 });
  await send({ chit, offer: OFFER });
  await send({ chit, offer: OFFER });
  const refusals = await store.listRefusals("lenatechreviews");
  assert.deepEqual(refusals.map((r) => r.failed), ["uses", "uses", "minimum", "chit"]);
  assert.equal(refusals[0].signedBy, BRAND);
  assert.equal(refusals[2].reason, "Below Lena's minimum for this format.");
  const text = JSON.stringify(refusals);
  assert.ok(!text.includes(chit.slice(0, 40)), "no chit");
  assert.ok(!text.includes("500"), "no minimum");
});

test("the Upstash store keeps refusals in a short list", async () => {
  const calls = [];
  const fetchImpl = async (url, init) => {
    const commands = JSON.parse(init.body);
    calls.push(...commands);
    return new Response(JSON.stringify(commands.map((c) => ({ result: c[0] === "LRANGE" ? ['{"failed":"uses"}'] : 1 }))));
  };
  const store = new UpstashStore({ url: "https://kv.example", token: "t", fetchImpl });
  await store.addRefusal("lenatechreviews", { failed: "uses" });
  assert.deepEqual(calls.map((c) => c[0]), ["RPUSH", "LTRIM"]);
  assert.deepEqual(await store.listRefusals("lenatechreviews"), [{ failed: "uses" }]);
});
