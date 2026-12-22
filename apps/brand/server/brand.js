// Fernwick Audio's server: its signing key, the key set it publishes, and the chits it
// signs for its marketing team.
//
// On this demo anyone who visits plays Fernwick's marketing manager, so the server is
// what limits them: it signs only within the brand's own ceiling below. A real brand
// would also check who is asking, with its own sign-in.

import { keySetDocument, issue, decode, inspect, staticKeyResolver, revocationDocument, checkProof } from "../lib/chit/index.js";
import { serverSites } from "../demo/sites.js";
import { storedSigningKey, forgetStoredKeys } from "../demo/stored-key.js";

const KEY_NAME = "brand:fernwick:signing-key";
const LOG_NAME = "brand:fernwick:chits";
const KEEP = 50;
const REVOKED_NAME = "brand:fernwick:revoked";
const KEEP_REVOKED = 500;

/** The most the brand lets anyone on its team sign for. */
export const POLICY = Object.freeze({
  action: "sponsor.offer",
  maxAmountUsd: 1000,
  formats: ["integration", "short", "dedicated"],
  creators: ["lenatechreviews"],
  maxDays: 7,
  uses: 1,
});

/** Load the brand's key, making and storing it once if there is none yet. */
export function brandKey(kv) {
  return storedSigningKey(kv, KEY_NAME);
}

export async function keySet(kv) {
  return keySetDocument([await brandKey(kv)]);
}

function fail(reason) {
  return { ok: false, reason };
}

/**
 * Check a request for a chit against the brand's ceiling.
 *
 * :param body: {amountUsd, format, days, note, viaAgency, holder}.
 * :return: {ok, request} or {ok: false, reason}.
 */
export function checkRequest(body) {
  if (!body || typeof body !== "object") return fail("Send the limit as JSON.");
  const amountUsd = Number(body.amountUsd);
  if (!Number.isFinite(amountUsd) || amountUsd < 1) return fail("Set a limit of at least $1.");
  if (amountUsd > POLICY.maxAmountUsd) return fail(`Fernwick's policy caps a chit at $${POLICY.maxAmountUsd.toLocaleString("en-US")}.`);
  const formats = Array.isArray(body.formats) ? body.formats : [body.format];
  if (formats.length === 0 || formats.some((f) => !POLICY.formats.includes(f))) return fail("Pick formats from: integration, short, dedicated.");
  const creator = body.creator ?? POLICY.creators[0];
  if (!POLICY.creators.includes(creator)) return fail("This demo signs chits for @lenatechreviews only.");
  const days = Number(body.days ?? 3);
  if (!Number.isInteger(days) || days < 1 || days > POLICY.maxDays) return fail(`A chit lasts 1 to ${POLICY.maxDays} days.`);
  const note = typeof body.note === "string" ? body.note.trim().slice(0, 120) : "";
  // The thumbprint of the key the page holds: the chit is bound to it, so a copy of the
  // chit is useless to anyone without that key.
  const holder = body.holder ?? null;
  if (holder !== null && (typeof holder !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(holder))) return fail("The holder key's thumbprint is not valid.");
  return { ok: true, request: { amountUsd: Math.round(amountUsd * 100) / 100, formats: [...new Set(formats)], creator, days, note, viaAgency: body.viaAgency === true, holder } };
}

/**
 * Sign a chit within the brand's ceiling and log it (without the token).
 *
 * :return: {status, body} for the HTTP answer.
 */
export async function signChit(body, { kv, now = Math.floor(Date.now() / 1000), sites = serverSites() }) {
  if (!kv) return { status: 503, body: fail("Fernwick's storage is not set up, so it signs no chits yet.") };
  const checked = checkRequest(body);
  if (!checked.ok) return { status: 400, body: checked };
  const r = checked.request;
  const key = await brandKey(kv);
  // The agency may receive it and pass on a narrower copy only if the visitor allowed it.
  const aud = r.viaAgency ? [sites.creator, sites.agency] : [sites.creator];
  const chit = await issue({
    key,
    iss: sites.brand,
    aud,
    can: [{ do: POLICY.action, max: { amountUsd: r.amountUsd }, in: { format: r.formats, creator: [r.creator] }, uses: POLICY.uses }],
    nbf: now - 5,
    exp: now + r.days * 86400,
    ...(r.note ? { note: r.note } : {}),
    ...(r.holder ? { cnf: { jkt: r.holder } } : {}),
  });
  const summary = summarize(chit);
  await kv.run([
    ["RPUSH", LOG_NAME, JSON.stringify({ ...summary, signedAt: new Date(now * 1000).toISOString() })],
    ["LTRIM", LOG_NAME, -KEEP, -1],
  ]);
  return { status: 201, body: { ok: true, chit, summary } };
}

/** What a chit allows, in plain fields, for the page and the agent. Never the token. */
export function summarize(chit) {
  const [root] = decode(chit);
  const claims = root.claims;
  const cap = claims.can[0];
  return {
    id: claims.id,
    issuer: claims.iss,
    audience: claims.aud,
    action: cap.do,
    maxAmountUsd: cap.max?.amountUsd,
    formats: cap.in?.format ?? [],
    creators: cap.in?.creator ?? [],
    uses: cap.uses,
    validUntil: new Date(claims.exp * 1000).toISOString(),
    note: claims.note ?? "",
    holder: claims.cnf?.jkt ?? null,
  };
}

/**
 * Revoke a chit Fernwick signed. The caller sends the chit and a proof signed by the key
 * the chit is bound to, for the request {do: "chit.revoke", args: {id}}: only the page
 * Fernwick signed it for can revoke it, not Hopwell or Lena, who have seen the chit.
 * Fernwick checks its own signature on the first link, then lists that link's id at
 * /.well-known/chit-revoked.json. Every copy made from the chit is refused from then
 * on, because receiving sites check each link's issuer.
 *
 * :param body: {chit, proof}.
 * :return: {status, body} for the HTTP answer.
 */
export async function revokeChit(body, { kv, now = Math.floor(Date.now() / 1000), sites = serverSites() }) {
  if (!kv) return { status: 503, body: fail("Fernwick's storage is not set up.") };
  if (!body || typeof body.chit !== "string" || body.chit.length > 16384) return { status: 400, body: fail("Send the chit to revoke.") };
  let first;
  try {
    first = body.chit.split("~")[0];
    decode(first);
  } catch {
    return { status: 400, body: fail("That is not a chit.") };
  }
  const result = await inspect(first, { resolveKey: staticKeyResolver({ [sites.brand]: await keySet(kv) }), now });
  const signature = result.checks.find((c) => c.id === "signature");
  if (!signature?.ok || result.links[0]?.iss !== sites.brand) return { status: 403, body: fail("Fernwick did not sign this chit, so it cannot revoke it.") };
  const { id, cnf } = decode(first)[0].claims;
  if (!cnf?.jkt) return { status: 403, body: fail("This chit is not bound to a key, so nobody can show it is theirs to revoke.") };
  const proven = await checkProof(body.proof, { jkt: cnf.jkt, chit: first, audience: sites.brand, request: revokeRequest(id), now });
  if (!proven.ok) return { status: 403, body: fail(`Not revoked: ${proven.reason}.`) };
  const listed = (await revokedList(kv)).some((entry) => entry.id === id);
  if (!listed) {
    await kv.run([
      ["RPUSH", REVOKED_NAME, JSON.stringify({ id, at: now })],
      ["LTRIM", REVOKED_NAME, -KEEP_REVOKED, -1],
    ]);
  }
  return { status: 200, body: { ok: true, id, already: listed } };
}

/** The request a revoke proof is signed for. */
export function revokeRequest(id) {
  return { do: "chit.revoke", args: { id } };
}

export async function revokedList(kv) {
  if (!kv) return [];
  const [items] = await kv.run([["LRANGE", REVOKED_NAME, 0, -1]]);
  return items.map((item) => JSON.parse(item));
}

/** The document published at /.well-known/chit-revoked.json. */
export async function revocations(kv) {
  return revocationDocument(await revokedList(kv));
}

export async function recentChits(kv) {
  if (!kv) return [];
  const [items] = await kv.run([["LRANGE", LOG_NAME, 0, -1]]);
  return items.map((item) => JSON.parse(item)).reverse();
}

/** For tests: forget the loaded key. */
export function resetKeyCache() {
  forgetStoredKeys();
}
