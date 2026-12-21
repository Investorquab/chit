// Signing keys: ES256 (ECDSA P-256) by default, EdDSA (Ed25519) as an option.
// Private keys are created non-extractable, so page scripts and agents can use them to
// sign but can never read them out.

import { sha256Base64url } from "./encoding.js";

const subtle = () => globalThis.crypto.subtle;

export const ALGORITHMS = Object.freeze({
  ES256: {
    generate: { name: "ECDSA", namedCurve: "P-256" },
    import: { name: "ECDSA", namedCurve: "P-256" },
    sign: { name: "ECDSA", hash: "SHA-256" },
    kty: "EC",
  },
  EdDSA: {
    generate: { name: "Ed25519" },
    import: { name: "Ed25519" },
    sign: { name: "Ed25519" },
    kty: "OKP",
  },
});

function algorithm(alg) {
  const spec = ALGORITHMS[alg];
  if (!spec) throw new TypeError(`unsupported algorithm "${alg}"; use ES256 or EdDSA`);
  return spec;
}

/** The public parts of a JWK, in a fixed member order, so the key id is stable. */
export function publicJwk(jwk) {
  if (jwk.kty === "EC") return { crv: jwk.crv, kty: "EC", x: jwk.x, y: jwk.y };
  if (jwk.kty === "OKP") return { crv: jwk.crv, kty: "OKP", x: jwk.x };
  throw new TypeError(`unsupported key type "${jwk.kty}"`);
}

/** RFC 7638-style thumbprint of the public key, used as its key id. */
export async function keyId(jwk) {
  return sha256Base64url(JSON.stringify(publicJwk(jwk)));
}

/**
 * Create a signing key pair.
 *
 * :param extractable: Only for a server that must keep the key in its own secret
 *   storage: also return privateJwk. Pages keep the default, false.
 * :return: {alg, kid, privateKey, publicJwk}, plus privateJwk when extractable.
 *   privateKey is a CryptoKey that can be stored in IndexedDB; publicJwk goes in
 *   /.well-known/chit-keys.json.
 */
export async function generateSigningKey({ alg = "ES256", extractable = false } = {}) {
  const spec = algorithm(alg);
  const pair = await subtle().generateKey(spec.generate, extractable, ["sign", "verify"]);
  const jwk = publicJwk(await subtle().exportKey("jwk", pair.publicKey));
  const key = { alg, kid: await keyId(jwk), privateKey: pair.privateKey, publicJwk: jwk };
  if (!extractable) return key;
  const privateJwk = await subtle().exportKey("jwk", pair.privateKey);
  // Load it back non-extractable, so code that signs with it cannot read it out.
  return { ...(await importSigningKey({ alg, privateJwk })), privateJwk };
}

/**
 * Load a stored private key for signing, non-extractable.
 *
 * :return: {alg, kid, privateKey, publicJwk}.
 */
export async function importSigningKey({ alg, privateJwk }) {
  const spec = algorithm(alg);
  const jwk = publicJwk(privateJwk);
  if (jwk.kty !== spec.kty || typeof privateJwk.d !== "string") throw new TypeError(`not a private ${alg} key`);
  const { key_ops: _ops, ext: _ext, ...material } = privateJwk;
  const privateKey = await subtle().importKey("jwk", material, spec.import, false, ["sign"]);
  return { alg, kid: await keyId(jwk), privateKey, publicJwk: jwk };
}

export async function importPublicKey(alg, jwk) {
  const spec = algorithm(alg);
  if (publicJwk(jwk).kty !== spec.kty) throw new TypeError(`key type does not match ${alg}`);
  return subtle().importKey("jwk", publicJwk(jwk), spec.import, false, ["verify"]);
}

export async function signBytes(alg, privateKey, bytes) {
  return new Uint8Array(await subtle().sign(algorithm(alg).sign, privateKey, bytes));
}

export async function verifyBytes(alg, publicKey, signature, bytes) {
  return subtle().verify(algorithm(alg).sign, publicKey, signature, bytes);
}

/** The JSON a site publishes at /.well-known/chit-keys.json. */
export function keySetDocument(keys) {
  return { keys: keys.map((key) => ({ kid: key.kid, alg: key.alg, jwk: publicJwk(key.publicJwk) })) };
}
