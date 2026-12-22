// Verify a chit for one request, on the site that receives it.
//
// verify() never throws for a bad chit: it returns {ok: false, reason, checks}, where
// checks lists each check that ran, in order, with plain-word details, so a page can
// show exactly why a request was accepted or refused.

import { decodeLink, splitLinks, normalizeOrigin, ChitFormatError, VERSION, MAX_LINKS } from "./token.js";
import { importPublicKey, verifyBytes, keyId, ALGORITHMS } from "./keys.js";
import { covers, match, normalizeCapability, widening } from "./capabilities.js";
import { sha256Base64url, utf8 } from "./encoding.js";
import { checkProof, isThumbprint } from "./holder.js";

export const CLOCK_SKEW_SECONDS = 60;

const CHECK_LABELS = {
  format: "format",
  signature: "signature",
  chain: "chain",
  audience: "audience",
  time: "time",
  revocation: "revocation",
  capability: "capability",
  holder: "holder",
};

/** The checks, in the order verify() runs them. */
export const CHECKS = Object.freeze(Object.keys(CHECK_LABELS));

function validateClaims(claims) {
  const allowed = new Set(["v", "id", "iss", "aud", "can", "nbf", "exp", "note", "prf", "cnf"]);
  for (const key of Object.keys(claims)) if (!allowed.has(key)) throw new ChitFormatError(`unknown claim "${key}"`);
  if (claims.v !== VERSION) throw new ChitFormatError("wrong version");
  if (typeof claims.id !== "string" || !/^[A-Za-z0-9_-]{8,64}$/.test(claims.id)) throw new ChitFormatError("bad id");
  if (normalizeOrigin(claims.iss) !== claims.iss) throw new ChitFormatError("issuer must be a bare origin");
  if (!Array.isArray(claims.aud) || claims.aud.length === 0 || claims.aud.length > 50) throw new ChitFormatError("bad audience");
  for (const entry of claims.aud) if (entry !== "*" && normalizeOrigin(entry) !== entry) throw new ChitFormatError("audience entries must be bare origins");
  if (!Array.isArray(claims.can) || claims.can.length === 0 || claims.can.length > 20) throw new ChitFormatError("bad capabilities");
  claims.can.forEach(normalizeCapability);
  if (!Number.isInteger(claims.nbf) || !Number.isInteger(claims.exp) || claims.exp <= claims.nbf) throw new ChitFormatError("bad validity window");
  if (claims.note !== undefined && (typeof claims.note !== "string" || claims.note.length > 280)) throw new ChitFormatError("bad note");
  if (claims.prf !== undefined && typeof claims.prf !== "string") throw new ChitFormatError("bad prf");
  if (claims.cnf !== undefined && (typeof claims.cnf !== "object" || claims.cnf === null || Object.keys(claims.cnf).length !== 1 || !isThumbprint(claims.cnf.jkt))) {
    throw new ChitFormatError("bad holder binding (cnf)");
  }
}

function audienceIncludes(aud, origin) {
  return aud.includes("*") || aud.includes(origin);
}

function audienceWithin(child, parent) {
  if (parent.includes("*")) return true;
  return child.every((entry) => entry !== "*" && parent.includes(entry));
}

/**
 * Verify a chit for one request.
 *
 * :param token: The chit string.
 * :param audience: This site's own origin. The chit must name it.
 * :param request: {do, args}: the action and its arguments.
 * :param resolveKey: async ({iss, kid, alg}) => public JWK, or null when unknown.
 * :param now: Seconds since 1970; defaults to the current time.
 * :param proof: The holder's proof for this request, from prove(). Needed when the chit
 *   is bound to a holder key (cnf).
 * :param requireHolder: Refuse a chit that is not bound to a holder key, so a copied
 *   chit is never enough on this site.
 * :param checkRevoked: async ({iss, id}) => {revoked, at?}, such as
 *   wellKnownRevocationResolver(): each link is looked up in its own issuer's list, so
 *   revoking a link also revokes every copy made from it. Without it, the revocation
 *   check says it was not asked.
 * :param checkHolderProof: Set false on a site that only passes the chit on, and in
 *   inspect(): the holder check then describes the binding without asking for a proof.
 * :return: {ok, reason, checks, chit, cap}; with a proof, also proofId (its jti), so a
 *   site can refuse the same proof twice.
 */
export async function verify(token, { audience, request, resolveKey, now, proof, requireHolder = false, checkHolderProof = true, checkRevoked } = {}) {
  const checks = [];
  const fail = (id, reason, extra = {}) => {
    checks.push({ id, label: CHECK_LABELS[id], ok: false, detail: reason });
    return { ok: false, reason, failed: id, checks, ...extra };
  };
  const pass = (id, detail) => checks.push({ id, label: CHECK_LABELS[id], ok: true, detail });
  const time = Math.floor(now ?? Date.now() / 1000);

  // 1. Format.
  let links;
  let origin;
  try {
    origin = normalizeOrigin(audience);
    if (!request || typeof request.do !== "string") throw new ChitFormatError("the request must name an action");
    links = splitLinks(token).map(decodeLink);
    links.forEach((link) => validateClaims(link.claims));
  } catch (error) {
    return fail("format", error instanceof ChitFormatError || error instanceof TypeError ? `not a valid chit: ${error.message}` : "not a valid chit");
  }
  if (typeof resolveKey !== "function") return fail("format", "no key resolver was given");
  pass("format", links.length === 1 ? "one signed link" : `${links.length} signed links`);

  // 2. Signatures, each with the key its issuer publishes.
  for (const [index, link] of links.entries()) {
    const { alg, kid } = link.header;
    const who = link.claims.iss;
    if (!ALGORITHMS[alg]) return fail("signature", `link ${index + 1} uses an algorithm chit does not accept ("${alg}")`);
    let jwk;
    try {
      jwk = await resolveKey({ iss: who, kid, alg });
    } catch {
      jwk = null;
    }
    if (!jwk) return fail("signature", `${who} does not publish the key that signed link ${index + 1}`);
    let valid = false;
    try {
      if ((await keyId(jwk)) !== kid) return fail("signature", `the key ${who} returned does not match the key id in link ${index + 1}`);
      const publicKey = await importPublicKey(alg, jwk);
      valid = await verifyBytes(alg, publicKey, link.signature, utf8(link.signingInput));
    } catch {
      valid = false;
    }
    if (!valid) return fail("signature", `link ${index + 1} was not signed by ${who}, or was changed after signing`);
  }
  pass("signature", links.length === 1 ? `signed by ${links[0].claims.iss}` : `signed by ${links.map((link) => link.claims.iss).join(", then ")}`);

  // 3. Chain: every later link is a narrower copy issued by a site the link before named.
  if (links[0].claims.prf !== undefined) return fail("chain", "the first link must not point to a parent");
  for (let i = 1; i < links.length; i++) {
    const parent = links[i - 1].claims;
    const child = links[i].claims;
    const step = `link ${i + 1}`;
    if (child.prf !== (await sha256Base64url(links[i - 1].raw))) return fail("chain", `${step} does not point to the link before it`);
    if (!audienceIncludes(parent.aud, child.iss)) return fail("chain", `${child.iss} was not allowed to pass this chit on`);
    if (!audienceWithin(child.aud, parent.aud)) return fail("chain", `${step} adds sites the link before did not allow`);
    if (child.nbf < parent.nbf || child.exp > parent.exp) return fail("chain", `${step} is valid for longer than the link before`);
    if (parent.cnf && !child.cnf) return fail("chain", `${step} drops the holder key the link before bound it to`);
    for (const cap of child.can) {
      if (!parent.can.some((parentCap) => covers(parentCap, cap))) {
        const same = parent.can.find((parentCap) => parentCap.do === cap.do);
        const why = same ? widening(same, cap) : `"${cap.do}" was not allowed`;
        return fail("chain", `${step} allows more than the link before: ${why}`);
      }
    }
  }
  if (links.length > MAX_LINKS) return fail("chain", "too many links");
  pass("chain", links.length === 1 ? "issued directly, nothing to narrow" : `each of ${links.length - 1} later links is narrower than the one before`);

  const leaf = links.at(-1).claims;
  const root = links[0].claims;
  const chit = {
    id: leaf.id,
    rootId: root.id,
    issuer: root.iss,
    signers: links.map((link) => link.claims.iss),
    aud: leaf.aud,
    can: leaf.can,
    nbf: leaf.nbf,
    exp: leaf.exp,
    note: root.note,
    holder: leaf.cnf?.jkt ?? null,
  };

  // 4. Audience: this site is one the chit names.
  if (!audienceIncludes(leaf.aud, origin)) return fail("audience", `this chit is not for ${origin}`, { chit });
  pass("audience", leaf.aud.includes("*") ? "any site" : origin);

  // 5. Time.
  if (time + CLOCK_SKEW_SECONDS < leaf.nbf) return fail("time", "this chit is not valid yet", { chit });
  if (time >= leaf.exp) return fail("time", `this chit expired on ${utc(leaf.exp)}`, { chit });
  pass("time", `valid until ${utc(leaf.exp)}`);

  // 6. Revocation: no signer has revoked its link since signing it.
  if (typeof checkRevoked !== "function") {
    pass("revocation", "not checked: no revocation lists were asked");
  } else {
    for (const [index, link] of links.entries()) {
      const { iss, id } = link.claims;
      let answer;
      try {
        answer = await checkRevoked({ iss, id });
      } catch {
        return fail("revocation", `could not read ${iss}'s revocation list, so this chit cannot be trusted now`, { chit });
      }
      if (answer?.revoked) {
        const when = Number.isInteger(answer.at) ? ` on ${utc(answer.at)}` : "";
        return fail("revocation", `${iss} revoked link ${index + 1}${when}`, { chit });
      }
    }
    pass("revocation", links.length === 1 ? "not revoked by its signer" : `none of its ${links.length} signers revoked their link`);
  }

  // 7. Capability: the request fits one of the leaf's capabilities.
  const found = match(leaf.can, request);
  if (!found.ok) return fail("capability", found.reason, { chit });
  pass("capability", `"${request.do}" within its limits`);

  // 8. Holder: a bound chit comes with a proof from its holder's key, for this request.
  let proofId;
  if (!chit.holder) {
    if (requireHolder) return fail("holder", "this site takes only chits bound to a holder key, so a copied chit is not enough", { chit });
    pass("holder", "not bound to a key: whoever has a copy can present it");
  } else if (!checkHolderProof) {
    pass("holder", `bound to key ${chit.holder.slice(0, 8)}…: each request needs a proof signed by it`);
  } else {
    const proved = await checkProof(proof, { jkt: chit.holder, chit: token, audience: origin, request, now: time });
    if (!proved.ok) return fail("holder", proved.reason, { chit });
    proofId = proved.jti;
    pass("holder", `proof signed by key ${chit.holder.slice(0, 8)}…, for this request`);
  }

  return { ok: true, reason: "allowed", checks, chit, cap: found.cap, ...(proofId ? { proofId } : {}) };
}

/** "2026-12-24 21:16 UTC": short and readable in a check line. */
function utc(seconds) {
  return `${new Date(seconds * 1000).toISOString().slice(0, 16).replace("T", " ")} UTC`;
}

/**
 * Explain a chit: every link in readable form, and the eight checks. A bound chit's
 * holder check describes the binding; only a request with its proof can pass it. With no audience or
 * request, it checks against what the chit itself names: its first named site, and its
 * first capability at its own limits. Use verify() to decide whether to act.
 *
 * :param token: The chit string.
 * :param audience: Optional: the site that would act on it.
 * :param request: Optional: {do, args}, the request it would cover.
 * :return: verify()'s result, plus links (one per signer, in order) and assumed
 *   ({audience, request}: true where the chit's own values were used).
 */
export async function inspect(token, { audience, request, resolveKey, now, checkRevoked } = {}) {
  let links;
  try {
    links = splitLinks(token).map(decodeLink);
    links.forEach((link) => validateClaims(link.claims));
  } catch {
    // verify() gives the format failure in its own words.
    const failed = await verify(token, { audience: "https://chit.invalid", request: { do: "inspect" }, resolveKey, now });
    return { ...failed, links: [], assumed: { audience: true, request: true } };
  }
  const leaf = links.at(-1).claims;
  const site = audience ?? leaf.aud.find((origin) => origin !== "*") ?? "https://any-site.invalid";
  const cap = leaf.can[0];
  const atLimits = { do: cap.do, args: {} };
  for (const [name, limit] of Object.entries(cap.max ?? {})) atLimits.args[name] = limit;
  for (const [name, values] of Object.entries(cap.in ?? {})) atLimits.args[name] = values[0];
  const result = await verify(token, { audience: site, request: request ?? atLimits, resolveKey, now, checkHolderProof: false, checkRevoked });
  return {
    ...result,
    links: links.map((link) => ({
      iss: link.claims.iss,
      alg: link.header.alg,
      kid: link.header.kid,
      aud: link.claims.aud,
      can: link.claims.can,
      nbf: link.claims.nbf,
      exp: link.claims.exp,
      ...(link.claims.note ? { note: link.claims.note } : {}),
      ...(link.claims.cnf ? { holder: link.claims.cnf.jkt } : {}),
    })),
    assumed: { audience: audience === undefined, request: request === undefined },
  };
}
