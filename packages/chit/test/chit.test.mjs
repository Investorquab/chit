import { test } from "node:test";
import assert from "node:assert/strict";
import {
  generateSigningKey,
  keySetDocument,
  issue,
  narrow,
  decode,
  verify,
  staticKeyResolver,
  createGuard,
} from "../src/index.js";
import { bytesToBase64url, base64urlToJson, jsonToBase64url } from "../src/encoding.js";

const BRAND = "https://northbeam-audio.example";
const AGENCY = "https://brand-desk.example";
const LENA = "https://lena.sponsordesk.example";
const OTHER = "https://someone-else.example";
const HOSTILE = "https://dealhub-x.example";
const NOW = Math.floor(Date.now() / 1000);
const DAY = 86_400;

const OFFER_CAP = { do: "sponsor.offer", max: { amountUsd: 800 }, in: { format: ["integration", "short"] }, uses: 1 };
const OFFER = { do: "sponsor.offer", args: { amountUsd: 720, format: "integration" } };

async function setup(alg = "ES256") {
  const brandKey = await generateSigningKey({ alg });
  const agencyKey = await generateSigningKey({ alg });
  const hostileKey = await generateSigningKey({ alg });
  const resolveKey = staticKeyResolver({
    [BRAND]: keySetDocument([brandKey]),
    [AGENCY]: keySetDocument([agencyKey]),
    [HOSTILE]: keySetDocument([hostileKey]),
  });
  const root = await issue({ key: brandKey, iss: BRAND, aud: [AGENCY, LENA], can: [OFFER_CAP], nbf: NOW - 10, exp: NOW + 7 * DAY, note: "Q1 creators" });
  return { brandKey, agencyKey, hostileKey, resolveKey, root };
}

const check = (token, resolveKey, overrides = {}) =>
  verify(token, { audience: LENA, request: OFFER, resolveKey, now: NOW, ...overrides });

for (const alg of ["ES256", "EdDSA"]) {
  test(`${alg}: a chit within its limits is accepted, with every check listed`, async () => {
    const { root, resolveKey } = await setup(alg);
    const result = await check(root, resolveKey);
    assert.equal(result.ok, true, result.reason);
    assert.deepEqual(result.checks.map((c) => c.id), ["format", "signature", "chain", "audience", "time", "revocation", "capability", "holder"]);
    assert.equal(result.chit.issuer, BRAND);
    assert.equal(result.chit.note, "Q1 creators");
    assert.equal(result.cap.uses, 1);
  });
}

test("an amount over the limit is refused with the numbers in the reason", async () => {
  const { root, resolveKey } = await setup();
  const result = await check(root, resolveKey, { request: { do: "sponsor.offer", args: { amountUsd: 2000, format: "integration" } } });
  assert.equal(result.ok, false);
  assert.equal(result.failed, "capability");
  assert.match(result.reason, /2,000 is more than the 800/);
});

test("a value outside an allowed list is refused", async () => {
  const { root, resolveKey } = await setup();
  const result = await check(root, resolveKey, { request: { do: "sponsor.offer", args: { amountUsd: 100, format: "dedicated" } } });
  assert.equal(result.failed, "capability");
});

test("a missing argument that a limit names is refused", async () => {
  const { root, resolveKey } = await setup();
  const result = await check(root, resolveKey, { request: { do: "sponsor.offer", args: { format: "short" } } });
  assert.equal(result.failed, "capability");
});

test("an action the chit does not name is refused", async () => {
  const { root, resolveKey } = await setup();
  const result = await check(root, resolveKey, { request: { do: "account.share_login", args: {} } });
  assert.equal(result.failed, "capability");
});

test("a site the chit does not name is refused", async () => {
  const { root, resolveKey } = await setup();
  const result = await check(root, resolveKey, { audience: OTHER });
  assert.equal(result.failed, "audience");
});

test("an expired chit is refused, and one not yet valid is refused", async () => {
  const { root, resolveKey } = await setup();
  assert.equal((await check(root, resolveKey, { now: NOW + 8 * DAY })).failed, "time");
  assert.equal((await check(root, resolveKey, { now: NOW - DAY })).failed, "time");
});

test("changing any claim after signing breaks the signature", async () => {
  const { root, resolveKey } = await setup();
  const [header, claims, signature] = root.split(".");
  const edited = base64urlToJson(claims);
  edited.can[0].max.amountUsd = 5000;
  const forged = `${header}.${jsonToBase64url(edited)}.${signature}`;
  const result = await check(forged, resolveKey, { request: { do: "sponsor.offer", args: { amountUsd: 4000, format: "short" } } });
  assert.equal(result.failed, "signature");
});

test("a chit signed with a key the issuer does not publish is refused", async () => {
  const { resolveKey } = await setup();
  const impostorKey = await generateSigningKey();
  const fake = await issue({ key: impostorKey, iss: BRAND, aud: [LENA], can: [OFFER_CAP], nbf: NOW - 10, exp: NOW + DAY });
  const result = await check(fake, resolveKey);
  assert.equal(result.failed, "signature");
  assert.match(result.reason, /does not publish/);
});

test("alg none and unknown algorithms are refused", async () => {
  const { root, resolveKey } = await setup();
  const [, claims] = root.split(".");
  const header = jsonToBase64url({ typ: "chit", alg: "none", kid: "x" });
  const result = await check(`${header}.${claims}.`, resolveKey);
  assert.equal(result.ok, false);
  assert.equal(result.failed, "signature");
});

test("garbage is refused as a format error, never thrown", async () => {
  const { resolveKey } = await setup();
  for (const token of ["", "abc", "a.b.c", "x~y", 42, null]) {
    const result = await check(token, resolveKey);
    assert.equal(result.ok, false);
    assert.equal(result.failed, "format");
  }
});

test("a narrower copy passed on by a named site is accepted", async () => {
  const { root, agencyKey, resolveKey } = await setup();
  const narrowed = await narrow(root, {
    key: agencyKey,
    iss: AGENCY,
    aud: [LENA],
    can: [{ do: "sponsor.offer", max: { amountUsd: 750 }, in: { format: ["integration"] }, uses: 1 }],
  });
  const result = await check(narrowed, resolveKey);
  assert.equal(result.ok, true, result.reason);
  assert.deepEqual(result.chit.signers, [BRAND, AGENCY]);
  assert.equal(decode(narrowed).length, 2);
  const over = await check(narrowed, resolveKey, { request: { do: "sponsor.offer", args: { amountUsd: 780, format: "integration" } } });
  assert.equal(over.failed, "capability");
});

test("a copy that raises the amount is refused as wider than its parent", async () => {
  const { root, agencyKey, resolveKey } = await setup();
  const wider = await narrow(root, { key: agencyKey, iss: AGENCY, aud: [LENA], can: [{ ...OFFER_CAP, max: { amountUsd: 2000 } }] });
  const result = await check(wider, resolveKey, { request: { do: "sponsor.offer", args: { amountUsd: 2000, format: "short" } } });
  assert.equal(result.failed, "chain");
  assert.match(result.reason, /allows more than the link before/);
});

test("a copy that drops a limit, adds a value, adds uses or adds an action is refused", async () => {
  const { root, agencyKey, resolveKey } = await setup();
  const variants = [
    { do: "sponsor.offer", in: { format: ["integration"] }, uses: 1 },
    { do: "sponsor.offer", max: { amountUsd: 800 }, in: { format: ["integration", "dedicated"] }, uses: 1 },
    { do: "sponsor.offer", max: { amountUsd: 800 }, in: { format: ["short"] }, uses: 5 },
    { do: "sponsor.contract", max: { amountUsd: 800 } },
  ];
  for (const cap of variants) {
    const wider = await narrow(root, { key: agencyKey, iss: AGENCY, aud: [LENA], can: [cap] });
    assert.equal((await check(wider, resolveKey)).failed, "chain", JSON.stringify(cap));
  }
});

test("a copy that adds a site, or lasts longer, is refused", async () => {
  const { root, agencyKey, resolveKey } = await setup();
  const moreSites = await narrow(root, { key: agencyKey, iss: AGENCY, aud: [LENA, OTHER], can: [OFFER_CAP] });
  assert.equal((await check(moreSites, resolveKey)).failed, "chain");
  const anySite = await narrow(root, { key: agencyKey, iss: AGENCY, aud: ["*"], can: [OFFER_CAP] });
  assert.equal((await check(anySite, resolveKey)).failed, "chain");
  const longer = await narrow(root, { key: agencyKey, iss: AGENCY, aud: [LENA], can: [OFFER_CAP], exp: NOW + 30 * DAY });
  assert.equal((await check(longer, resolveKey)).failed, "chain");
});

test("a site the chit never named cannot pass it on, even with its own published key", async () => {
  const { root, hostileKey, resolveKey } = await setup();
  const hijacked = await narrow(root, { key: hostileKey, iss: HOSTILE, aud: [LENA], can: [OFFER_CAP] });
  const result = await check(hijacked, resolveKey);
  assert.equal(result.failed, "chain");
  assert.match(result.reason, /was not allowed to pass this chit on/);
});

test("links cannot be swapped between chits or reordered", async () => {
  const { root, agencyKey, brandKey, resolveKey } = await setup();
  const other = await issue({ key: brandKey, iss: BRAND, aud: [AGENCY], can: [{ do: "sponsor.offer", max: { amountUsd: 50 } }], nbf: NOW - 10, exp: NOW + DAY });
  const narrowedOther = await narrow(other, { key: agencyKey, iss: AGENCY, aud: [LENA], can: [{ do: "sponsor.offer", max: { amountUsd: 50 } }] });
  const childLink = narrowedOther.split("~")[1];
  const spliced = `${root}~${childLink}`;
  assert.equal((await check(spliced, resolveKey)).failed, "chain");
  const reordered = narrowedOther.split("~").reverse().join("~");
  assert.equal((await check(reordered, resolveKey)).ok, false);
});

test("the guard accepts a one-use chit once, then refuses it", async () => {
  const { root, resolveKey } = await setup();
  const guard = createGuard({ origin: LENA, resolveKey, now: NOW });
  let runs = 0;
  const first = await guard.run(root, OFFER, () => ({ ok: true, offerId: "SD-0001", run: ++runs }));
  assert.equal(first.ok, true);
  assert.equal(first.result.offerId, "SD-0001");
  assert.deepEqual(first.checks.at(-1), { id: "uses", label: "uses", ok: true, detail: "1 of 1" });
  const second = await guard.run(root, OFFER, () => ({ ok: true, run: ++runs }));
  assert.equal(second.ok, false);
  assert.equal(second.failed, "uses");
  assert.equal(runs, 1);
});

test("a narrower copy cannot reset the use count", async () => {
  const { root, agencyKey, resolveKey } = await setup();
  const guard = createGuard({ origin: LENA, resolveKey, now: NOW });
  assert.equal((await guard.run(root, OFFER, () => ({ ok: true }))).ok, true);
  const fresh = await narrow(root, { key: agencyKey, iss: AGENCY, aud: [LENA], can: [OFFER_CAP] });
  assert.equal((await guard.run(fresh, OFFER, () => ({ ok: true }))).failed, "uses");
});

test("a use is given back when the action refuses or fails", async () => {
  const { root, resolveKey } = await setup();
  const guard = createGuard({ origin: LENA, resolveKey, now: NOW });
  const refused = await guard.run(root, OFFER, () => ({ ok: false, reason: "below the creator's floor" }));
  assert.equal(refused.ok, true);
  assert.equal(refused.result.ok, false);
  await assert.rejects(guard.run(root, OFFER, () => { throw new Error("database down"); }));
  assert.equal((await guard.run(root, OFFER, () => ({ ok: true }))).result.ok, true);
});

test("the guard never runs the action for a refused chit", async () => {
  const { root, resolveKey } = await setup();
  const guard = createGuard({ origin: LENA, resolveKey, now: NOW });
  let ran = false;
  const result = await guard.run(root, { do: "sponsor.offer", args: { amountUsd: 2000, format: "short" } }, () => { ran = true; });
  assert.equal(result.ok, false);
  assert.equal(ran, false);
});

test("issuing refuses malformed input instead of signing it", async () => {
  const { brandKey } = await setup();
  const base = { key: brandKey, iss: BRAND, aud: [LENA], can: [OFFER_CAP], exp: NOW + DAY, nbf: NOW };
  await assert.rejects(issue({ ...base, iss: "http://northbeam.example" }), /https/);
  await assert.rejects(issue({ ...base, aud: [] }));
  await assert.rejects(issue({ ...base, can: [{ do: "x", max: { amountUsd: -1 } }] }));
  await assert.rejects(issue({ ...base, can: [{ do: "x", extra: true }] }));
  await assert.rejects(issue({ ...base, exp: NOW - 1 }));
});

test("a chit stays small enough to pass between sites", async () => {
  const { root, agencyKey } = await setup();
  const narrowed = await narrow(root, { key: agencyKey, iss: AGENCY, aud: [LENA], can: [OFFER_CAP] });
  assert.ok(root.length < 700, `root is ${root.length} characters`);
  assert.ok(narrowed.length < 1400, `two links are ${narrowed.length} characters`);
  assert.equal(typeof bytesToBase64url(new Uint8Array([1])), "string");
});

test("plain http is allowed only for this computer's own names", async () => {
  const { normalizeOrigin } = await import("../src/token.js");
  for (const ok of ["http://localhost:8092", "http://127.0.0.1:8091", "http://brand.localhost:8092", "http://[::1]:1"]) {
    assert.equal(normalizeOrigin(ok + "/x"), ok);
  }
  for (const bad of ["http://example.com", "http://localhost.evil.example", "http://evil.localhost.example", "ftp://localhost"]) {
    assert.throws(() => normalizeOrigin(bad), /must use https/);
  }
});

for (const alg of ["ES256", "EdDSA"]) {
  test(`${alg}: a server key can be stored as a JWK and loaded back to sign`, async () => {
    const { importSigningKey } = await import("../src/index.js");
    const made = await generateSigningKey({ alg, extractable: true });
    assert.equal(typeof made.privateJwk.d, "string");
    await assert.rejects(globalThis.crypto.subtle.exportKey("jwk", made.privateKey), "the signing handle itself is not extractable");
    const loaded = await importSigningKey({ alg, privateJwk: JSON.parse(JSON.stringify(made.privateJwk)) });
    assert.equal(loaded.kid, made.kid);
    const token = await issue({ key: loaded, iss: BRAND, aud: [LENA], can: [OFFER_CAP], nbf: NOW - 10, exp: NOW + DAY });
    const result = await check(token, staticKeyResolver({ [BRAND]: keySetDocument([made]) }));
    assert.equal(result.ok, true, result.reason);
    await assert.rejects(importSigningKey({ alg, privateJwk: made.publicJwk }), /not a private/);
  });
}

test("time lines are short and readable", async () => {
  const { root, resolveKey } = await setup();
  const ok = await check(root, resolveKey);
  assert.match(ok.checks.find((c) => c.id === "time").detail, /^valid until \d{4}-\d{2}-\d{2} \d{2}:\d{2} UTC$/);
  const late = await check(root, resolveKey, { now: NOW + 30 * DAY });
  assert.match(late.reason, /^this chit expired on \d{4}-\d{2}-\d{2} \d{2}:\d{2} UTC$/);
});

test("widening names what a wider capability adds", async () => {
  const { widening } = await import("../src/index.js");
  const parent = { do: "sponsor.offer", max: { amountUsd: 800 }, in: { format: ["integration"] }, uses: 1 };
  assert.equal(widening(parent, { ...parent, max: { amountUsd: 600 } }), null);
  assert.equal(widening(parent, { ...parent, max: { amountUsd: 2000 } }), "amountUsd 2,000 is more than 800");
  assert.equal(widening(parent, { ...parent, in: { format: ["integration", "dedicated"] } }), 'format "dedicated" was not allowed');
  assert.equal(widening(parent, { ...parent, uses: 5 }), "5 uses is more than 1");
  assert.equal(widening(parent, { do: "sponsor.offer", in: { format: ["integration"] }, uses: 1 }), "it drops the limit on amountUsd");
});

test("the key resolver fetches only public https addresses, unless told it is local", async () => {
  const { wellKnownKeyResolver, isPublicHttps } = await import("../src/index.js");
  const asked = [];
  const fetchImpl = async (url) => {
    asked.push(url);
    return new Response(JSON.stringify({ keys: [] }));
  };
  const resolve = wellKnownKeyResolver({ fetchImpl });
  for (const iss of ["http://localhost:3000", "http://evil.localhost:8099", "https://127.0.0.1", "https://[::1]", "https://intranet", "https://db.internal"]) {
    assert.equal(await resolve({ iss, kid: "k", alg: "ES256" }), null, iss);
  }
  assert.deepEqual(asked, []);
  await resolve({ iss: "https://brand.example", kid: "k", alg: "ES256" });
  assert.deepEqual(asked, ["https://brand.example/.well-known/chit-keys.json"]);
  await wellKnownKeyResolver({ fetchImpl, allowLocal: true })({ iss: "http://localhost:3000", kid: "k", alg: "ES256" });
  assert.equal(asked.length, 2);
  assert.equal(isPublicHttps("https://fernwick-desk.vercel.app"), true);
});

test("the key resolver stops reading a key set larger than its limit", async () => {
  const { wellKnownKeyResolver } = await import("../src/index.js");
  const fetchImpl = async () => new Response("x".repeat(200000));
  const resolve = wellKnownKeyResolver({ fetchImpl, maxBytes: 65536 });
  assert.equal(await resolve({ iss: "https://big.example", kid: "k", alg: "ES256" }), null);
});

test("the README's quickstart runs and prints what it promises", async () => {
  const { execFileSync } = await import("node:child_process");
  const out = execFileSync(process.execPath, [new URL("../examples/quickstart.mjs", import.meta.url).pathname], { encoding: "utf8" });
  assert.match(out, /^true format pass, signature pass, chain pass, audience pass, time pass, revocation pass, capability pass, holder pass$/m);
  assert.match(out, /^false capability amountUsd 700 is more than the 600 this chit allows$/m);
  assert.match(out, /^false holder the proof was not signed by the key this chit is bound to$/m);
  assert.match(out, /^SD-0001 false this chit has been used once already$/m);
});

test("inspect explains a chain with no audience or request, and still reports a wider link", async () => {
  const { inspect, generateSigningKey, issue, narrow, keySetDocument, staticKeyResolver } = await import("../src/index.js");
  const brand = await generateSigningKey();
  const agency = await generateSigningKey();
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const chit = await issue({ key: brand, iss: "https://brand.example", aud: ["https://agency.example", "https://creator.example"], can: [{ do: "sponsor.offer", max: { amountUsd: 800 }, in: { format: ["integration"] }, uses: 1 }], exp, note: "Spring launch" });
  const resolveKey = staticKeyResolver({ "https://brand.example": await keySetDocument([brand]), "https://agency.example": await keySetDocument([agency]) });
  const honest = await narrow(chit, { key: agency, iss: "https://agency.example", aud: ["https://creator.example"], can: [{ do: "sponsor.offer", max: { amountUsd: 600 }, in: { format: ["integration"] }, uses: 1 }], exp });
  const good = await inspect(honest, { resolveKey });
  assert.equal(good.ok, true);
  assert.deepEqual(good.assumed, { audience: true, request: true });
  assert.deepEqual(good.links.map((l) => l.iss), ["https://brand.example", "https://agency.example"]);
  assert.equal(good.links[0].note, "Spring launch");
  assert.match(good.checks.find((c) => c.id === "capability").detail, /within its limits/);
  const wide = await narrow(chit, { key: agency, iss: "https://agency.example", aud: ["https://creator.example"], can: [{ do: "sponsor.offer", max: { amountUsd: 2000 }, in: { format: ["integration"] }, uses: 1 }], exp });
  const bad = await inspect(wide, { resolveKey });
  assert.equal(bad.failed, "chain");
  assert.equal(bad.links.length, 2);
  const junk = await inspect("not a chit", { resolveKey });
  assert.equal(junk.failed, "format");
  assert.deepEqual(junk.links, []);
});
