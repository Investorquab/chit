// Finding the public key that signed a link.
//
// Each signer publishes its keys at <origin>/.well-known/chit-keys.json:
//   {"keys": [{"kid": "...", "alg": "ES256", "jwk": {...}}]}
// so a chit signed with the key of northbeam-audio.com can only have come from whoever
// controls that domain.

import { normalizeOrigin } from "./token.js";
import { publicJwk } from "./keys.js";

export const KEY_SET_PATH = "/.well-known/chit-keys.json";
/** Where an issuer lists the chits it revoked: {"revoked": [{"id": "...", "at": 1798000000}]}. */
export const REVOCATION_PATH = "/.well-known/chit-revoked.json";

function findKey(document, { kid, alg }) {
  const entry = Array.isArray(document?.keys) ? document.keys.find((key) => key?.kid === kid) : null;
  if (!entry || entry.alg !== alg || !entry.jwk) return null;
  try {
    return publicJwk(entry.jwk);
  } catch {
    return null;
  }
}

/**
 * Resolve keys from a fixed map, for tests and for sites that pin their partners' keys.
 *
 * :param documents: {origin: key-set document}.
 */
export function staticKeyResolver(documents) {
  return async ({ iss, kid, alg }) => findKey(documents[iss], { kid, alg });
}

/**
 * Resolve keys from each signer's /.well-known/chit-keys.json, with a short cache.
 *
 * A chit names its own signers, so this fetches addresses that whoever made the chit
 * chose. By default it fetches only https addresses with a domain name: never
 * localhost, *.localhost or an IP address, so a chit cannot make a server reach its
 * own machine or its private network.
 *
 * :param fetchImpl: fetch to use (defaults to globalThis.fetch).
 * :param cacheSeconds: How long a fetched key set is reused.
 * :param timeoutMs: How long to wait for a signer's site.
 * :param maxBytes: The largest key set it reads.
 * :param allowLocal: Also fetch this machine's addresses (local development only).
 */
export function wellKnownKeyResolver({ fetchImpl = globalThis.fetch, cacheSeconds = 300, timeoutMs = 5000, maxBytes = 65536, maxCached = 200, allowLocal = false } = {}) {
  const cache = new Map();
  return async ({ iss, kid, alg }) => {
    const origin = normalizeOrigin(iss);
    if (!allowLocal && !isPublicHttps(origin)) return null;
    const cached = cache.get(origin);
    let document = cached && cached.until > Date.now() ? cached.document : null;
    if (!document) {
      const response = await fetchImpl(origin + KEY_SET_PATH, {
        redirect: "error",
        credentials: "omit",
        signal: AbortSignal.timeout(timeoutMs),
        headers: { accept: "application/json" },
      });
      if (!response.ok) return null;
      const text = await readLimited(response, maxBytes);
      if (text === null) return null;
      document = JSON.parse(text);
      if (cache.size >= maxCached) cache.delete(cache.keys().next().value);
      cache.set(origin, { document, until: Date.now() + cacheSeconds * 1000 });
    }
    return findKey(document, { kid, alg });
  };
}

function findRevocation(document, id) {
  const entry = Array.isArray(document?.revoked) ? document.revoked.find((item) => item?.id === id) : null;
  return entry ? { revoked: true, ...(Number.isInteger(entry.at) ? { at: entry.at } : {}) } : { revoked: false };
}

/**
 * Revocations from a fixed map, for tests: {origin: [id, ...]}.
 */
export function staticRevocationResolver(lists) {
  return async ({ iss, id }) => ((lists[iss] ?? []).includes(id) ? { revoked: true } : { revoked: false });
}

/**
 * Read each issuer's revocation list at <origin>/.well-known/chit-revoked.json.
 *
 * An issuer with no list (404) has revoked nothing. A list that cannot be read, because
 * the site is down, too slow or answers something else, throws, and verify() refuses the
 * chit: a site cannot be sure a chit still stands if it cannot ask.
 *
 * :param cacheSeconds: How long a fetched list is reused. Keep it short: revoking should
 *   take effect quickly.
 * Other options as for wellKnownKeyResolver.
 */
export function wellKnownRevocationResolver({ fetchImpl = globalThis.fetch, cacheSeconds = 30, timeoutMs = 5000, maxBytes = 65536, maxCached = 200, allowLocal = false } = {}) {
  const cache = new Map();
  return async ({ iss, id }) => {
    const origin = normalizeOrigin(iss);
    if (!allowLocal && !isPublicHttps(origin)) throw new Error("not a public https origin");
    const cached = cache.get(origin);
    let document = cached && cached.until > Date.now() ? cached.document : null;
    if (!document) {
      const response = await fetchImpl(origin + REVOCATION_PATH, {
        redirect: "error",
        credentials: "omit",
        cache: "no-store",
        signal: AbortSignal.timeout(timeoutMs),
        headers: { accept: "application/json" },
      });
      if (response.status === 404) {
        document = { revoked: [] };
      } else {
        if (!response.ok) throw new Error(`answered ${response.status}`);
        const text = await readLimited(response, maxBytes);
        if (text === null) throw new Error("list too large");
        document = JSON.parse(text);
        if (!Array.isArray(document?.revoked)) throw new Error("not a revocation list");
      }
      if (cache.size >= maxCached) cache.delete(cache.keys().next().value);
      if (cacheSeconds > 0) cache.set(origin, { document, until: Date.now() + cacheSeconds * 1000 });
    }
    return findRevocation(document, id);
  };
}

/** The document an issuer publishes at REVOCATION_PATH. */
export function revocationDocument(entries) {
  return { revoked: entries.map(({ id, at }) => ({ id, ...(Number.isInteger(at) ? { at } : {}) })) };
}

/** True for an https origin whose host is a domain name, not this machine or an IP. */
export function isPublicHttps(origin) {
  const url = new URL(origin);
  if (url.protocol !== "https:") return false;
  const host = url.hostname;
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal")) return false;
  if (host.startsWith("[") || /^\d+(\.\d+){3}$/.test(host) || !host.includes(".")) return false;
  return true;
}

/** Read a response body as text, or null when it is larger than maxBytes. */
async function readLimited(response, maxBytes) {
  const declared = Number(response.headers?.get?.("content-length"));
  if (Number.isFinite(declared) && declared > maxBytes) return null;
  if (!response.body?.getReader) {
    const text = await response.text();
    return text.length > maxBytes ? null : text;
  }
  const reader = response.body.getReader();
  const chunks = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  return new TextDecoder().decode(concat(chunks, size));
}

function concat(chunks, size) {
  const out = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}
