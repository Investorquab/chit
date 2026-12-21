// A server's signing key, made once and kept in its storage, so every request and every
// server instance signs with the same key and the published key set stays the same.

import { generateSigningKey, importSigningKey } from "../lib/chit/index.js";

const cache = new Map();

/**
 * Load the key stored under name, making and storing one first if there is none.
 *
 * :param kv: A storage client from kvFromEnv().
 * :param name: The storage key, such as "brand:fernwick:signing-key".
 * :return: A signing key, imported so its private part cannot be read back.
 */
export async function storedSigningKey(kv, name) {
  const hit = cache.get(name);
  if (hit?.kv === kv) return hit.key;
  let [stored] = await kv.run([["GET", name]]);
  if (!stored) {
    const made = await generateSigningKey({ alg: "ES256", extractable: true });
    // NX: if two requests make a key at once, both keep the one stored first.
    await kv.run([["SET", name, JSON.stringify({ alg: made.alg, privateJwk: made.privateJwk }), "NX"]]);
    [stored] = await kv.run([["GET", name]]);
  }
  const key = await importSigningKey(JSON.parse(stored));
  cache.set(name, { kv, key });
  return key;
}

/** For tests: forget the loaded keys. */
export function forgetStoredKeys() {
  cache.clear();
}
