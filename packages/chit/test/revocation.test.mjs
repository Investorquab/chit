import { test } from "node:test";
import assert from "node:assert/strict";
import {
  generateSigningKey, keySetDocument, issue, narrow, verify, inspect, staticKeyResolver, createGuard,
  staticRevocationResolver, wellKnownRevocationResolver, revocationDocument, REVOCATION_PATH, decode,
} from "../src/index.js";

const BRAND = "https://northbeam-audio.example";
const AGENCY = "https://brand-desk.example";
const LENA = "https://lena.sponsordesk.example";
const NOW = Math.floor(Date.now() / 1000);
const CAP = { do: "sponsor.offer", max: { amountUsd: 800 }, in: { format: ["integration"] }, uses: 2 };
const OFFER = { do: "sponsor.offer", args: { format: "integration", amountUsd: 720 } };

async function setup() {
  const brandKey = await generateSigningKey();
  const agencyKey = await generateSigningKey();
  const resolveKey = staticKeyResolver({ [BRAND]: keySetDocument([brandKey]), [AGENCY]: keySetDocument([agencyKey]) });
  const chit = await issue({ key: brandKey, iss: BRAND, aud: [AGENCY, LENA], can: [CAP], nbf: NOW - 10, exp: NOW + 86400 });
  const copy = await narrow(chit, { key: agencyKey, iss: AGENCY, aud: [LENA], can: [{ ...CAP, uses: 1 }] });
  const ids = decode(copy).map((link) => link.claims.id);
  return { chit, copy, ids, resolveKey };
}

const check = (chit, resolveKey, checkRevoked) => verify(chit, { audience: LENA, request: OFFER, resolveKey, now: NOW, checkRevoked });

test("a chit nobody revoked passes the revocation check, after time and before capability", async () => {
  const { copy, resolveKey } = await setup();
  const result = await check(copy, resolveKey, staticRevocationResolver({}));
  assert.equal(result.ok, true, result.reason);
  const ids = result.checks.map((c) => c.id);
  assert.equal(ids.indexOf("revocation"), ids.indexOf("time") + 1);
  assert.equal(result.checks[ids.indexOf("revocation")].detail, "none of its 2 signers revoked their link");
});

test("revoking the brand's link revokes every copy made from it", async () => {
  const { chit, copy, ids, resolveKey } = await setup();
  const revoked = staticRevocationResolver({ [BRAND]: [ids[0]] });
  for (const token of [chit, copy]) {
    const result = await check(token, resolveKey, revoked);
    assert.equal(result.failed, "revocation");
    assert.equal(result.reason, `${BRAND} revoked link 1`);
  }
});

test("the agency can revoke only its own copy, and the brand's chit still stands", async () => {
  const { chit, copy, ids, resolveKey } = await setup();
  const revoked = staticRevocationResolver({ [AGENCY]: [ids[1]] });
  assert.equal((await check(copy, resolveKey, revoked)).reason, `${AGENCY} revoked link 2`);
  assert.equal((await check(chit, resolveKey, revoked)).ok, true);
  // An id is the issuer's own: the same id in another issuer's list revokes nothing.
  assert.equal((await check(chit, resolveKey, staticRevocationResolver({ [AGENCY]: [ids[0]] }))).ok, true);
});

test("without a revocation resolver the check says it was not asked; the guard and inspect pass one on", async () => {
  const { chit, ids, resolveKey } = await setup();
  const plain = await check(chit, resolveKey);
  assert.match(plain.checks.find((c) => c.id === "revocation").detail, /not checked/);
  const checkRevoked = staticRevocationResolver({ [BRAND]: [ids[0]] });
  const guard = createGuard({ origin: LENA, resolveKey, now: NOW, checkRevoked });
  assert.equal((await guard.run(chit, OFFER, async () => ({ ok: true }))).failed, "revocation");
  assert.equal((await inspect(chit, { resolveKey, now: NOW, checkRevoked })).failed, "revocation");
});

test("the well-known list: 404 means nothing revoked, a list is read with its date, an unreadable list refuses", async () => {
  const { chit, ids, resolveKey } = await setup();
  const at = NOW - 60;
  const answers = {
    missing: () => new Response("no", { status: 404 }),
    listed: () => Response.json(revocationDocument([{ id: ids[0], at }])),
    broken: () => new Response("oops", { status: 500 }),
    junk: () => Response.json({ nope: true }),
  };
  const asked = [];
  const run = async (kind) => {
    const checkRevoked = wellKnownRevocationResolver({ fetchImpl: async (url) => (asked.push(url), answers[kind]()), cacheSeconds: 0 });
    return check(chit, resolveKey, checkRevoked);
  };
  assert.equal((await run("missing")).ok, true);
  assert.equal(asked[0], BRAND + REVOCATION_PATH);
  assert.match((await run("listed")).reason, /revoked link 1 on \d{4}-\d\d-\d\d \d\d:\d\d UTC/);
  assert.match((await run("broken")).reason, /could not read .*revocation list/);
  assert.match((await run("junk")).reason, /could not read .*revocation list/);
});

test("the well-known list is fetched only from public https origins", async () => {
  const { resolveKey } = await setup();
  const brandKey = await generateSigningKey();
  const local = "http://127.0.0.1:8092";
  const chit = await issue({ key: brandKey, iss: local, aud: [LENA], can: [CAP], nbf: NOW - 10, exp: NOW + 86400 });
  let fetched = false;
  const checkRevoked = wellKnownRevocationResolver({ fetchImpl: async () => { fetched = true; return Response.json({ revoked: [] }); } });
  const result = await verify(chit, { audience: LENA, request: OFFER, now: NOW, checkRevoked, resolveKey: staticKeyResolver({ [local]: keySetDocument([brandKey]) }) });
  assert.equal(result.failed, "revocation");
  assert.equal(fetched, false);
  void resolveKey;
});
