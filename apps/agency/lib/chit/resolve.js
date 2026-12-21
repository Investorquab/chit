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
 * :param fetchImpl: fetch to use (defaults to globalThis.fetch).
 * :param cacheSeconds: How long a fetched key set is reused.
 * :param timeoutMs: How long to wait for a signer's site.
 */
export function wellKnownKeyResolver({ fetchImpl = globalThis.fetch, cacheSeconds = 300, timeoutMs = 5000, maxBytes = 65536 } = {}) {
  const cache = new Map();
  return async ({ iss, kid, alg }) => {
    const origin = normalizeOrigin(iss);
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
      const text = await response.text();
      if (text.length > maxBytes) return null;
      document = JSON.parse(text);
      cache.set(origin, { document, until: Date.now() + cacheSeconds * 1000 });
    }
    return findKey(document, { kid, alg });
  };
}
