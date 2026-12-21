// Fernwick Audio's server: its signing key, the key set it publishes, and the chits it
// signs for its marketing team.
//
// On this demo anyone who visits plays Fernwick's marketing manager, so the server is
// what limits them: it signs only within the brand's own ceiling below. A real brand
// would also check who is asking, with its own sign-in.

import { generateSigningKey, importSigningKey, keySetDocument, issue, decode } from "../lib/chit/index.js";
import { serverSites } from "../demo/sites.js";

const KEY_NAME = "brand:fernwick:signing-key";
const LOG_NAME = "brand:fernwick:chits";
const KEEP = 50;

/** The most the brand lets anyone on its team sign for. */
export const POLICY = Object.freeze({
  action: "sponsor.offer",
  maxAmountUsd: 1000,
  formats: ["integration", "short", "dedicated"],
  creators: ["lenatechreviews"],
  maxDays: 7,
  uses: 1,
});

let cached = null;

/** Load the brand's key, making and storing it once if there is none yet. */
export async function brandKey(kv) {
  if (cached?.kv === kv) return cached.key;
  let [stored] = await kv.run([["GET", KEY_NAME]]);
  if (!stored) {
    const made = await generateSigningKey({ alg: "ES256", extractable: true });
    const record = JSON.stringify({ alg: made.alg, privateJwk: made.privateJwk });
    // NX: if two requests make a key at once, both keep the one stored first.
    await kv.run([["SET", KEY_NAME, record, "NX"]]);
    [stored] = await kv.run([["GET", KEY_NAME]]);
  }
  const key = await importSigningKey(JSON.parse(stored));
  cached = { kv, key };
  return key;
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
 * :param body: {amountUsd, format, days, note, viaAgency}.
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
  return { ok: true, request: { amountUsd: Math.round(amountUsd * 100) / 100, formats: [...new Set(formats)], creator, days, note, viaAgency: body.viaAgency === true } };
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
  };
}

export async function recentChits(kv) {
  if (!kv) return [];
  const [items] = await kv.run([["LRANGE", LOG_NAME, 0, -1]]);
  return items.map((item) => JSON.parse(item)).reverse();
}

/** For tests: forget the loaded key. */
export function resetKeyCache() {
  cached = null;
}
