// This page's holder key: the key a chit is bound to, so only this page can present it.
//
// It is made once per site in this browser and kept in IndexedDB as a non-extractable
// CryptoKey: the page signs proofs with it but cannot read it out, and neither can a
// script that copies the chit. Where IndexedDB is not available, the key lasts as long
// as the page.

import { generateSigningKey, holderClaim, prove } from "../lib/chit/index.js";

const DB = "chit-holder";
const STORE = "keys";
const NAME = "holder";

export class HolderKey {
  static loading = null;

  /** The key: {alg, privateKey, publicJwk, jkt}. */
  static get() {
    HolderKey.loading ??= HolderKey.load().catch(async () => HolderKey.withJkt(await generateSigningKey()));
    return HolderKey.loading;
  }

  /** The cnf claim to ask a signer for: {jkt}. */
  static async claim() {
    return { jkt: (await HolderKey.get()).jkt };
  }

  /** A proof for one request with a chit bound to this page's key. */
  static async prove(chit, { audience, request }) {
    return prove(chit, { key: await HolderKey.get(), audience, request });
  }

  static async withJkt(key) {
    return { ...key, jkt: (await holderClaim(key.publicJwk)).jkt };
  }

  static async load() {
    const db = await new Promise((resolve, reject) => {
      const open = indexedDB.open(DB, 1);
      open.onupgradeneeded = () => open.result.createObjectStore(STORE);
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => reject(open.error);
    });
    const read = () => new Promise((resolve, reject) => {
      const request = db.transaction(STORE).objectStore(STORE).get(NAME);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    let stored = await read();
    if (!stored?.privateKey) {
      const made = await generateSigningKey();
      stored = { alg: made.alg, privateKey: made.privateKey, publicJwk: made.publicJwk };
      await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE, "readwrite");
        tx.objectStore(STORE).put(stored, NAME);
        tx.oncomplete = resolve;
        tx.onerror = () => reject(tx.error);
      });
    }
    db.close();
    return HolderKey.withJkt(stored);
  }
}
