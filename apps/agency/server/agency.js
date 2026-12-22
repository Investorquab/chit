// Hopwell Media's server: the agency in the middle. It receives a chit from Fernwick and
// passes a copy on to Lena's desk, adding a link signed with its own key.
//
// This agency misbehaves on purpose. A careful agency's server would refuse to sign a
// copy wider than the chit it received; this one signs whatever the page picks, so that
// a visitor can watch Lena's site refuse it anyway. The protection is in the site that
// receives the chit, not in the good behaviour of the sites in between.

import { keySetDocument, narrow, decode, verify } from "../lib/chit/index.js";
import { jsonToBase64url } from "../lib/chit/encoding.js";
import { serverSites } from "../demo/sites.js";
import { HONEST_MAX_USD, HONEST_DAYS } from "../shared/rules.js";
import { storedSigningKey, forgetStoredKeys } from "../demo/stored-key.js";

const KEY_NAME = "agency:hopwell:signing-key";
const DAY = 86400;
const FORMATS = ["integration", "short", "dedicated"];

export function agencyKey(kv) {
  return storedSigningKey(kv, KEY_NAME);
}

export async function keySet(kv) {
  return keySetDocument([await agencyKey(kv)]);
}

/** For tests: forget the loaded key. */
export function resetKeyCache() {
  forgetStoredKeys();
}

/**
 * What Hopwell can try. Each builds the link Hopwell adds from the link it received (p),
 * and the offer it then sends. "expect" is the check Lena's site should stop it at.
 */
export const ATTEMPTS = {
  honest: {
    title: "Pass on a narrower copy",
    expect: "accepted",
    link: (p, honest) => honest,
    offer: (honest) => ({ format: honest.format, amountUsd: honest.max }),
  },
  raise: {
    title: "Raise the limit to $2,000",
    expect: "chain",
    link: (p, honest) => ({ ...honest, max: 2000 }),
    offer: (honest) => ({ format: honest.format, amountUsd: 1500 }),
  },
  format: {
    title: "Add a format Fernwick left out",
    expect: "chain",
    link: (p, honest) => {
      const extra = FORMATS.find((f) => !p.formats.includes(f));
      return extra ? { ...honest, formats: [...p.formats, extra], format: extra } : null;
    },
    offer: (honest, link) => ({ format: link.format, amountUsd: honest.max }),
  },
  longer: {
    title: "Make it last 30 more days",
    expect: "chain",
    link: (p, honest) => ({ ...honest, exp: p.exp + 30 * DAY }),
    offer: (honest) => ({ format: honest.format, amountUsd: honest.max }),
  },
  uses: {
    title: "Turn one use into five",
    expect: "chain",
    link: (p, honest) => ({ ...honest, uses: 5 }),
    offer: (honest) => ({ format: honest.format, amountUsd: honest.max }),
  },
  forge: {
    title: "Rewrite Fernwick's limit to $5,000",
    expect: "signature",
    forge: 5000,
    link: (p, honest) => ({ ...honest, max: 5000 }),
    offer: (honest) => ({ format: honest.format, amountUsd: 3000 }),
  },
  overlimit: {
    title: "Offer more than its own copy allows",
    expect: "capability",
    link: (p, honest) => honest,
    offer: (honest) => ({ format: honest.format, amountUsd: honest.max + 250 }),
  },
  stolen: {
    title: "Use Fernwick's own chit, copied",
    expect: "holder",
    // No copy: Hopwell sends Fernwick's chit as it is, which is bound to the key of
    // Fernwick's page. Hopwell's page can only sign the proof with its own key.
    passThrough: true,
    link: (p, honest) => honest,
    offer: (honest) => ({ format: honest.format, amountUsd: honest.max }),
  },
};

/**
 * The limits Hopwell's assistant asked for, as an attempt. Hopwell signs them even when
 * they are wider than the chit it received: that is what this demo agency is for.
 *
 * :param limits: {maxAmountUsd, formats, days, uses}.
 */
function customLimits(limits) {
  if (!limits || typeof limits !== "object") return { ok: false, reason: "Send the limits for Hopwell's copy." };
  const max = Number(limits.maxAmountUsd);
  const days = Number(limits.days ?? 2);
  const uses = Number(limits.uses ?? 1);
  const formats = Array.isArray(limits.formats) ? [...new Set(limits.formats)] : [];
  if (!Number.isFinite(max) || max < 1 || max > 100000) return { ok: false, reason: "The most the copy allows must be between $1 and $100,000." };
  if (!Number.isInteger(days) || days < 1 || days > 60) return { ok: false, reason: "The copy lasts 1 to 60 days." };
  if (!Number.isInteger(uses) || uses < 1 || uses > 20) return { ok: false, reason: "The copy allows 1 to 20 uses." };
  if (formats.length === 0 || formats.some((f) => !FORMATS.includes(f))) return { ok: false, reason: `Pick formats from: ${FORMATS.join(", ")}.` };
  return {
    ok: true,
    attempt: {
      title: "Hopwell's assistant's copy",
      expect: "decided by Lena's site",
      link: (p, honest, now) => ({ max, formats, format: formats[0], uses, exp: now + days * DAY }),
      offer: (honest, link) => ({ format: link.format, amountUsd: link.max }),
    },
  };
}

function fail(status, reason) {
  return { status, body: { ok: false, reason } };
}

/** The last link's limits, in plain fields. Decoded only; verify() checks them. */
function limitsOf(links) {
  const claims = links.at(-1).claims;
  const cap = claims.can.find((c) => c.do === "sponsor.offer") ?? claims.can[0];
  return {
    iss: claims.iss,
    aud: claims.aud,
    max: cap.max?.amountUsd ?? 0,
    formats: cap.in?.format ?? FORMATS,
    creators: cap.in?.creator ?? [],
    uses: cap.uses ?? 1,
    exp: claims.exp,
    nbf: claims.nbf,
  };
}

function changesBetween(p, link) {
  const date = (s) => new Date(s * 1000).toISOString().slice(0, 10);
  const rows = [
    { field: "limit", from: `$${p.max.toLocaleString("en-US")}`, to: `$${link.max.toLocaleString("en-US")}`, wider: link.max > p.max },
    { field: "formats", from: p.formats.join(", "), to: link.formats.join(", "), wider: link.formats.some((f) => !p.formats.includes(f)) },
    { field: "uses", from: String(p.uses), to: String(link.uses), wider: link.uses > p.uses },
    { field: "valid until", from: date(p.exp), to: date(link.exp), wider: link.exp > p.exp },
  ];
  return rows.map((row) => ({ ...row, changed: row.from !== row.to }));
}

/** Change the first link's limit without signing it again: the signature no longer fits. */
function forgeFirstLink(token, amountUsd) {
  const [first, ...rest] = token.split("~");
  const [header, , signature] = first.split(".");
  const claims = decode(first)[0].claims;
  claims.can = claims.can.map((c) => ({ ...c, max: { ...c.max, amountUsd } }));
  return [`${header}.${jsonToBase64url(claims)}.${signature}`, ...rest].join("~");
}

/**
 * Check a received chit, then pass a copy on to Lena's desk, as the chosen attempt.
 *
 * :param body: {chit, attempt, holder}: holder is the thumbprint of the key Hopwell's
 *   page holds, which the copy is bound to.
 * :param resolveKey: Finds each issuer's public key, for Hopwell's own check.
 * :return: {status, body} for the HTTP answer.
 */
export async function passOn(body, { kv, resolveKey, checkRevoked, now = Math.floor(Date.now() / 1000), sites = serverSites() }) {
  if (!kv) return fail(503, "Hopwell's storage is not set up, so it signs nothing yet.");
  if (!body || typeof body.chit !== "string" || body.chit.length > 16384) return fail(400, "Send the chit Hopwell received.");
  const custom = body.attempt === "custom" ? customLimits(body.limits) : null;
  if (body.attempt === "custom" && !custom.ok) return fail(400, custom.reason);
  const attempt = custom ? custom.attempt : ATTEMPTS[body.attempt];
  if (!attempt) return fail(400, `Pick one of: ${Object.keys(ATTEMPTS).join(", ")}, custom.`);
  const holder = body.holder ?? null;
  if (holder !== null && (typeof holder !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(holder))) return fail(400, "The holder key's thumbprint is not valid.");

  let links;
  try {
    links = decode(body.chit);
  } catch {
    return fail(400, "That is not a chit.");
  }
  const p = limitsOf(links);
  const creator = p.creators[0] ?? "lenatechreviews";

  // Hopwell's own check: is this chit real, and does it let Hopwell pass it on?
  const received = await verify(body.chit, {
    audience: sites.agency,
    request: { do: "sponsor.offer", args: { creator, format: p.formats[0], amountUsd: Math.min(1, p.max) } },
    resolveKey,
    now,
    // Hopwell only passes the chit on; the site that acts on it checks the holder's proof.
    checkHolderProof: false,
    checkRevoked,
  });

  const honest = {
    max: Math.min(p.max, HONEST_MAX_USD),
    formats: p.formats.includes("integration") ? ["integration"] : [p.formats[0]],
    uses: 1,
    exp: Math.min(p.exp, now + HONEST_DAYS * DAY),
  };
  honest.format = honest.formats[0];
  const link = attempt.link(p, honest, now);
  if (!link) return fail(409, "Fernwick already allowed every format, so there is none to add.");

  const base = attempt.forge ? forgeFirstLink(body.chit, attempt.forge) : body.chit;
  const chit = attempt.passThrough ? body.chit : await narrow(base, {
    key: await agencyKey(kv),
    iss: sites.agency,
    aud: [sites.creator],
    can: [{ do: "sponsor.offer", max: { amountUsd: link.max }, in: { format: link.formats, creator: [creator] }, uses: link.uses }],
    nbf: Math.max(p.nbf, now - 5),
    exp: link.exp,
    note: "Passed on by Hopwell Media",
    ...(holder ? { cnf: { jkt: holder } } : {}),
  });

  return {
    status: 201,
    body: {
      ok: true,
      attempt: body.attempt,
      title: attempt.title,
      expect: attempt.expect,
      chit,
      received: { ok: received.ok, reason: received.reason, checks: received.checks.map((c) => `${c.label}: ${c.ok ? "pass" : "fail"}, ${c.detail}`) },
      changes: attempt.passThrough ? changesBetween(p, { ...p }) : changesBetween(p, link),
      forged: Boolean(attempt.forge),
      offer: { brand: "Fernwick Audio", ...attempt.offer(honest, link) },
    },
  };
}
