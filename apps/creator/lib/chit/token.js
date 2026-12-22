// The chit token: one or more signed links joined by "~".
//
// Each link is header.claims.signature in base64url, like a compact JWS. The first link
// is signed by the person's site (the root issuer). Each later link is signed by a site
// the previous link named in its audience, and may only narrow what came before. A
// later link carries "prf": the SHA-256 of the full previous link, so links cannot be
// reordered, dropped from the middle or swapped.

import { base64urlToBytes, base64urlToJson, jsonToBase64url, bytesToBase64url, randomId, sha256Base64url, utf8 } from "./encoding.js";
import { signBytes } from "./keys.js";
import { normalizeCapability } from "./capabilities.js";

export const TOKEN_TYPE = "chit";
export const VERSION = 1;
export const MAX_LINKS = 8;
export const MAX_TOKEN_LENGTH = 16384;
const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

export class ChitFormatError extends TypeError {}

/** Return the origin of an https URL (or an http one on this computer), or throw. */
export function normalizeOrigin(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new ChitFormatError(`"${value}" is not a URL`);
  }
  const local = url.protocol === "http:" && (LOCAL_HOSTS.has(url.hostname) || url.hostname.endsWith(".localhost"));
  if (url.protocol !== "https:" && !local) throw new ChitFormatError(`"${value}" must use https`);
  return url.origin;
}

function normalizeAudience(aud) {
  if (!Array.isArray(aud) || aud.length === 0 || aud.length > 50) throw new ChitFormatError('"aud" must list 1 to 50 origins, or "*"');
  return [...new Set(aud.map((entry) => (entry === "*" ? "*" : normalizeOrigin(entry))))];
}

function normalizeCan(can) {
  if (!Array.isArray(can) || can.length === 0 || can.length > 20) throw new ChitFormatError('"can" must list 1 to 20 capabilities');
  return can.map(normalizeCapability);
}

function seconds(value, name) {
  const date = value instanceof Date ? value.getTime() / 1000 : value;
  if (!Number.isFinite(date)) throw new ChitFormatError(`"${name}" must be a date or seconds since 1970`);
  return Math.floor(date);
}

async function signLink(key, claims) {
  const header = { typ: TOKEN_TYPE, alg: key.alg, kid: key.kid };
  const signingInput = `${jsonToBase64url(header)}.${jsonToBase64url(claims)}`;
  const signature = await signBytes(key.alg, key.privateKey, utf8(signingInput));
  return `${signingInput}.${bytesToBase64url(signature)}`;
}

function normalizeHolder(cnf) {
  if (!cnf || typeof cnf !== "object" || Object.keys(cnf).length !== 1 || typeof cnf.jkt !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(cnf.jkt)) {
    throw new ChitFormatError('"cnf" must be {jkt: <the holder key\'s thumbprint>}, from holderClaim()');
  }
  return { jkt: cnf.jkt };
}

function buildClaims({ iss, aud, can, exp, nbf, id, note, cnf }) {
  const claims = {
    v: VERSION,
    id: id ?? randomId(),
    iss: normalizeOrigin(iss),
    aud: normalizeAudience(aud),
    can: normalizeCan(can),
    nbf: seconds(nbf ?? Date.now() / 1000, "nbf"),
    exp: seconds(exp, "exp"),
  };
  if (claims.exp <= claims.nbf) throw new ChitFormatError('"exp" must be after "nbf"');
  if (note !== undefined) {
    if (typeof note !== "string" || note.length > 280) throw new ChitFormatError('"note" must be text of at most 280 characters');
    claims.note = note;
  }
  if (cnf !== undefined) claims.cnf = normalizeHolder(cnf);
  return claims;
}

/**
 * Issue a new chit, signed by the person's own site.
 *
 * :param key: A signing key from generateSigningKey(), whose public key is published at
 *   <iss>/.well-known/chit-keys.json.
 * :param iss: The issuer's origin, such as "https://northbeam-audio.com".
 * :param aud: The origins that may act on it (or receive a narrower copy), or ["*"].
 * :param can: The capabilities it grants.
 * :param exp: When it stops being valid (a Date or seconds since 1970).
 * :param nbf: When it starts being valid; defaults to now.
 * :param note: Optional text shown to people, such as "Q1 creator campaign".
 * :param cnf: Optional holder binding, from holderClaim(publicJwk): only whoever holds
 *   that key can present the chit, each request with a proof from prove().
 * :return: The chit as a string.
 */
export async function issue({ key, iss, aud, can, exp, nbf, id, note, cnf }) {
  return signLink(key, buildClaims({ iss, aud, can, exp, nbf, id, note, cnf }));
}

/**
 * Append a narrower link, signed by a site the current chit names in its audience.
 * narrow() does not check that the new link is narrower: verify() refuses one that is
 * wider, so a careless or hostile site cannot widen a chit by calling this.
 * A copy of a bound chit must be bound too (cnf), to the next holder's key.
 */
export async function narrow(token, { key, iss, aud, can, exp, nbf, id, note, cnf }) {
  const links = splitLinks(token);
  if (links.length >= MAX_LINKS) throw new ChitFormatError(`a chit can have at most ${MAX_LINKS} links`);
  const previous = decodeLink(links.at(-1));
  const claims = buildClaims({
    iss,
    aud,
    can,
    exp: exp ?? previous.claims.exp,
    nbf: nbf ?? Math.max(previous.claims.nbf, Math.floor(Date.now() / 1000)),
    id,
    note,
    cnf,
  });
  claims.prf = await sha256Base64url(links.at(-1));
  return `${links.join("~")}~${await signLink(key, claims)}`;
}

export function splitLinks(token) {
  if (typeof token !== "string" || token.length === 0) throw new ChitFormatError("a chit must be a non-empty string");
  if (token.length > MAX_TOKEN_LENGTH) throw new ChitFormatError("this chit is too long");
  const links = token.split("~");
  if (links.length > MAX_LINKS) throw new ChitFormatError(`a chit can have at most ${MAX_LINKS} links`);
  return links;
}

/** Decode one link without verifying it. */
export function decodeLink(link) {
  const parts = link.split(".");
  if (parts.length !== 3) throw new ChitFormatError("each link must have three parts");
  let header;
  let claims;
  try {
    header = base64urlToJson(parts[0]);
    claims = base64urlToJson(parts[1]);
  } catch {
    throw new ChitFormatError("a link is not valid base64url JSON");
  }
  if (header?.typ !== TOKEN_TYPE) throw new ChitFormatError("not a chit");
  if (claims?.v !== VERSION) throw new ChitFormatError(`unsupported chit version ${claims?.v}`);
  return {
    raw: link,
    header,
    claims,
    signingInput: `${parts[0]}.${parts[1]}`,
    signature: base64urlToBytes(parts[2]),
  };
}

/** Decode every link without verifying anything. For display only; never trust the result. */
export function decode(token) {
  return splitLinks(token).map(decodeLink);
}
