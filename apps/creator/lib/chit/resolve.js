// Finding the public key that signed a link.
//
// Each signer publishes its keys at <origin>/.well-known/chit-keys.json:
//   {"keys": [{"kid": "...", "alg": "ES256", "jwk": {...}}]}
// so a chit signed with the key of northbeam-audio.com can only have come from whoever
// controls that domain.

import { normalizeOrigin } from "./token.js";
import { publicJwk } from "./keys.js";

export const KEY_SET_PATH = "/.well-known/chit-keys.json";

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
