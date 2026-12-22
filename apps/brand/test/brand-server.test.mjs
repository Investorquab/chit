import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { MemoryKv, UpstashKv, kvFromEnv } from "../demo/kv.js";
import { POLICY, brandKey, checkRequest, keySet, recentChits, resetKeyCache, signChit, summarize, revokeChit, revocations, revokeRequest } from "../server/brand.js";
import { verify, staticKeyResolver, generateSigningKey, holderClaim, prove, issue, decode, staticRevocationResolver } from "../lib/chit/index.js";
import { LIVE } from "../demo/sites.js";

const ASK = { amountUsd: 800, formats: ["integration"], days: 3, note: "Spring launch" };
beforeEach(() => resetKeyCache());

test("one key is made once, kept in storage, and published without its private part", async () => {
  const kv = new MemoryKv();
  const first = await brandKey(kv);
  resetKeyCache();
  const again = await brandKey(kv);
  assert.equal(first.kid, again.kid);
  const doc = await keySet(kv);
  assert.equal(doc.keys.length, 1);
  assert.equal(doc.keys[0].alg, "ES256");
  assert.equal(doc.keys[0].jwk.d, undefined);
  assert.ok(!JSON.stringify(doc).includes('"d"'));
});

test("a signed chit is for Lena's desk only, within the visitor's limit, and Lena's check accepts it", async () => {
  const kv = new MemoryKv();
  const { status, body } = await signChit(ASK, { kv, sites: LIVE });
  assert.equal(status, 201, body.reason);
  assert.deepEqual(body.summary.audience, [LIVE.creator]);
  assert.equal(body.summary.maxAmountUsd, 800);
  assert.equal(body.summary.uses, 1);
  const resolveKey = staticKeyResolver({ [LIVE.brand]: await keySet(kv) });
  const ok = await verify(body.chit, { audience: LIVE.creator, resolveKey, request: { do: "sponsor.offer", args: { creator: "lenatechreviews", format: "integration", amountUsd: 720 } } });
  assert.equal(ok.ok, true, ok.reason);
  const over = await verify(body.chit, { audience: LIVE.creator, resolveKey, request: { do: "sponsor.offer", args: { creator: "lenatechreviews", format: "integration", amountUsd: 900 } } });
  assert.equal(over.failed, "capability");
  const log = await recentChits(kv);
  assert.equal(log.length, 1);
  assert.ok(!JSON.stringify(log).includes(body.chit.split(".")[2]), "the log keeps no token");
});

test("a chit is bound to the key the page holds, and only a proof from that key is taken", async () => {
  const kv = new MemoryKv();
  const page = await generateSigningKey();
  const { jkt } = await holderClaim(page.publicJwk);
  const { body } = await signChit({ ...ASK, holder: jkt }, { kv, sites: LIVE });
  assert.equal(body.summary.holder, jkt);
  const resolveKey = staticKeyResolver({ [LIVE.brand]: await keySet(kv) });
  const request = { do: "sponsor.offer", args: { creator: "lenatechreviews", format: "integration", amountUsd: 720 } };
  const check = async (key) => verify(body.chit, { audience: LIVE.creator, resolveKey, request, requireHolder: true, proof: await prove(body.chit, { key, audience: LIVE.creator, request }) });
  assert.equal((await check(page)).ok, true);
  assert.equal((await check(await generateSigningKey())).failed, "holder");
  assert.equal((await signChit({ ...ASK, holder: "not-a-thumbprint" }, { kv, sites: LIVE })).status, 400);
});

test("the agency is in the audience only when the visitor allows it", async () => {
  const { body } = await signChit({ ...ASK, viaAgency: true }, { kv: new MemoryKv(), sites: LIVE });
  assert.deepEqual(body.summary.audience, [LIVE.creator, LIVE.agency]);
});

test("the brand's ceiling holds whatever the visitor asks", () => {
  assert.match(checkRequest({ ...ASK, amountUsd: POLICY.maxAmountUsd + 1 }).reason, /caps a chit at \$1,000/);
  assert.match(checkRequest({ ...ASK, formats: ["podcast"] }).reason, /Pick formats/);
  assert.match(checkRequest({ ...ASK, creator: "someone" }).reason, /lenatechreviews only/);
  assert.match(checkRequest({ ...ASK, days: 30 }).reason, /1 to 7 days/);
  assert.match(checkRequest({ ...ASK, amountUsd: "lots" }).reason, /at least \$1/);
  assert.equal(checkRequest(null).ok, false);
  assert.equal(checkRequest({ ...ASK, note: "x".repeat(500) }).request.note.length, 120);
});

test("no storage on Vercel: no chits are signed", async () => {
  assert.equal(kvFromEnv({ VERCEL: "1" }), null);
  assert.equal((await signChit(ASK, { kv: null })).status, 503);
});

test("summaries read the chit's own fields", async () => {
  const { body } = await signChit({ ...ASK, formats: ["integration", "short"] }, { kv: new MemoryKv(), sites: LIVE });
  const s = summarize(body.chit);
  assert.deepEqual(s.formats, ["integration", "short"]);
  assert.deepEqual(s.creators, ["lenatechreviews"]);
  assert.equal(s.note, "Spring launch");
});

test("the Upstash client sends commands as one pipeline with the token", async () => {
  let sent;
  const kv = new UpstashKv({ url: "https://db.example/", token: "t", fetchImpl: async (url, init) => {
    sent = { url, init };
    return { ok: true, json: async () => [{ result: "OK" }, { result: "v" }] };
  } });
  assert.deepEqual(await kv.run([["SET", "k", "v", "NX"], ["GET", "k"]]), ["OK", "v"]);
  assert.equal(sent.url, "https://db.example/pipeline");
  assert.equal(sent.init.headers.authorization, "Bearer t");
});

test("the memory store keeps the last items of a list like Redis", async () => {
  const kv = new MemoryKv();
  await kv.run([["RPUSH", "l", "a", "b", "c", "d"], ["LTRIM", "l", -2, -1]]);
  assert.deepEqual((await kv.run([["LRANGE", "l", 0, -1]]))[0], ["c", "d"]);
  assert.deepEqual(await kv.run([["SET", "x", "1", "NX"], ["SET", "x", "2", "NX"], ["GET", "x"]]), ["OK", null, "1"]);
});

test("revoking: only the key the chit is bound to, listed once, and Lena's check then refuses it", async () => {
  const kv = new MemoryKv();
  const page = await generateSigningKey();
  const { body } = await signChit({ ...ASK, holder: (await holderClaim(page.publicJwk)).jkt }, { kv, sites: LIVE });
  const id = decode(body.chit)[0].claims.id;
  const proofBy = (key, request = revokeRequest(id), audience = LIVE.brand) => prove(body.chit, { key, audience, request });

  // Whoever has only seen the chit (Hopwell, Lena) cannot revoke it.
  const stranger = await generateSigningKey();
  for (const proof of [undefined, await proofBy(stranger), await proofBy(page, revokeRequest("other")), await proofBy(page, undefined, LIVE.creator)]) {
    const refused = await revokeChit({ chit: body.chit, proof }, { kv, sites: LIVE });
    assert.equal(refused.status, 403);
  }
  assert.equal((await revocations(kv)).revoked.length, 0);

  const first = await revokeChit({ chit: body.chit, proof: await proofBy(page) }, { kv, sites: LIVE });
  assert.equal(first.status, 200, first.body.reason);
  assert.deepEqual([first.body.id, first.body.already], [id, false]);
  const again = await revokeChit({ chit: body.chit, proof: await proofBy(page) }, { kv, sites: LIVE });
  assert.equal(again.body.already, true);
  const doc = await revocations(kv);
  assert.equal(doc.revoked.length, 1);
  assert.equal(doc.revoked[0].id, id);
  assert.ok(Number.isInteger(doc.revoked[0].at));

  const checkRevoked = staticRevocationResolver({ [LIVE.brand]: doc.revoked.map((entry) => entry.id) });
  const result = await verify(body.chit, { audience: LIVE.creator, checkRevoked, checkHolderProof: false, resolveKey: staticKeyResolver({ [LIVE.brand]: await keySet(kv) }), request: { do: "sponsor.offer", args: { creator: "lenatechreviews", format: "integration", amountUsd: 500 } } });
  assert.equal(result.failed, "revocation");

  // A chit signed by another key in Fernwick's name, or by another site, is not Fernwick's to revoke.
  for (const iss of [LIVE.brand, LIVE.agency]) {
    const other = await issue({ key: stranger, iss, aud: [LIVE.creator], can: [{ do: "sponsor.offer", max: { amountUsd: 10 } }], exp: Math.floor(Date.now() / 1000) + 600, cnf: await holderClaim(page.publicJwk) });
    const refused = await revokeChit({ chit: other, proof: await prove(other, { key: page, audience: LIVE.brand, request: revokeRequest(decode(other)[0].claims.id) }) }, { kv, sites: LIVE });
    assert.equal(refused.status, 403);
  }
  assert.equal((await revocations(kv)).revoked.length, 1);
  assert.equal((await revokeChit({}, { kv, sites: LIVE })).status, 400);
  assert.equal((await revokeChit({ chit: "x" }, { kv: null, sites: LIVE })).status, 503);
});
