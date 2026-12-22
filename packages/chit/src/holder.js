// Holder binding: a chit can name the key of whoever may present it, so a copied chit is
// useless without that key.
//
// A link binds the chit with "cnf": {"jkt": <thumbprint of the holder's public key>}.
// Each request then carries a proof: a short signed note, made with the holder's key,
// that names the receiving site, this exact chit, the action and its arguments, and the
// moment it was made. The site checks the proof against the key the chit names.
//
// The holder's key never leaves the holder: in a browser it is a non-extractable
// CryptoKey, so even the page's own scripts can sign with it but never read it out.

import { base64urlToBytes, base64urlToJson, jsonToBase64url, bytesToBase64url, randomId, sha256Base64url, utf8 } from "./encoding.js";
import { ALGORITHMS, importPublicKey, keyId, publicJwk, signBytes, verifyBytes } from "./keys.js";
import { normalizeOrigin } from "./token.js";

export const PROOF_TYPE = "chit-proof";
/** A proof is accepted for this many seconds after it was made, either side of now. */
// Five minutes: long enough for a person to read a confirmation window before the site
// checks the proof again; each proof is still taken only once.
export const PROOF_MAX_AGE_SECONDS = 300;
const MAX_PROOF_LENGTH = 4096;
const THUMBPRINT = /^[A-Za-z0-9_-]{43}$/;

/** JSON with object keys sorted at every level, so the same arguments hash the same. */
export function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`).join(",")}}`;
  }
  return JSON.stringify(value ?? null);
}

/** The "cnf" claim that binds a chit to this public key. */
export async function holderClaim(jwk) {
  return { jkt: await keyId(jwk) };
}

export function isThumbprint(value) {
  return typeof value === "string" && THUMBPRINT.test(value);
}

/** The hash a proof uses to name one request: the action and its arguments. */
export async function requestHash(request) {
  return sha256Base64url(canonicalJson({ do: request.do, args: request.args ?? {} }));
}

/**
 * Make a proof for one request, with the holder's key.
 *
 * :param chit: The chit it goes with, exactly as it will be sent.
 * :param key: The holder's key from generateSigningKey(): {alg, privateKey, publicJwk}.
 * :param audience: The origin of the site that will receive it.
 * :param request: {do, args}: the action and its arguments, as the site will check them.
 * :param now: Seconds since 1970; defaults to the current time.
 * :return: The proof as a string.
 */
export async function prove(chit, { key, audience, request, now } = {}) {
  if (!key?.privateKey || !key?.publicJwk || !ALGORITHMS[key.alg]) throw new TypeError("prove() needs the holder's key from generateSigningKey()");
  if (!request || typeof request.do !== "string") throw new TypeError("prove() needs the request: {do, args}");
  const header = { typ: PROOF_TYPE, alg: key.alg, jwk: publicJwk(key.publicJwk) };
  const claims = {
    aud: normalizeOrigin(audience),
    chit: await sha256Base64url(chit),
    req: await requestHash(request),
    iat: Math.floor(now ?? Date.now() / 1000),
    jti: randomId(),
  };
  const signingInput = `${jsonToBase64url(header)}.${jsonToBase64url(claims)}`;
  return `${signingInput}.${bytesToBase64url(await signBytes(key.alg, key.privateKey, utf8(signingInput)))}`;
}

/**
 * Check a proof against the key a chit is bound to. Never throws.
 *
 * :return: {ok: true, jti} or {ok: false, reason} in plain words.
 */
export async function checkProof(proof, { jkt, chit, audience, request, now }) {
  const no = (reason) => ({ ok: false, reason });
  if (typeof proof !== "string" || proof.length === 0) return no("no proof came with it from the key this chit is bound to");
  if (proof.length > MAX_PROOF_LENGTH) return no("the proof is too long");
  const parts = proof.split(".");
  if (parts.length !== 3) return no("the proof is not valid");
  let header;
  let claims;
  try {
    header = base64urlToJson(parts[0]);
    claims = base64urlToJson(parts[1]);
  } catch {
    return no("the proof is not valid");
  }
  if (header?.typ !== PROOF_TYPE || !ALGORITHMS[header.alg] || !header.jwk) return no("the proof is not valid");
  let thumbprint;
  try {
    thumbprint = await keyId(header.jwk);
  } catch {
    return no("the proof is not valid");
  }
  if (thumbprint !== jkt) return no("the proof was not signed by the key this chit is bound to");
  let valid = false;
  try {
    const publicKey = await importPublicKey(header.alg, header.jwk);
    valid = await verifyBytes(header.alg, publicKey, base64urlToBytes(parts[2]), utf8(`${parts[0]}.${parts[1]}`));
  } catch {
    valid = false;
  }
  if (!valid) return no("the proof's signature is not valid");
  if (claims?.aud !== audience) return no(`the proof was made for another site, not ${audience}`);
  if (claims.chit !== (await sha256Base64url(chit))) return no("the proof was made for another chit");
  if (claims.req !== (await requestHash(request))) return no("the proof was made for a different request");
  if (!Number.isInteger(claims.iat) || Math.abs(now - claims.iat) > PROOF_MAX_AGE_SECONDS) return no("the proof is too old, or dated in the future");
  if (typeof claims.jti !== "string" || !/^[A-Za-z0-9_-]{8,64}$/.test(claims.jti)) return no("the proof is not valid");
  return { ok: true, jti: claims.jti };
}
