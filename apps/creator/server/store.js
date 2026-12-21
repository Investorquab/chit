// Where the desk keeps offers and chit use counts on the server.
//
// On Vercel, offers and use counts must be shared by every function instance, so the
// desk uses Upstash Redis over its REST API when it is configured. Without it the desk
// refuses offers there rather than count uses in one instance's memory, where a second
// instance would accept the same one-use chit again. Memory is for local runs and tests.

import { MemoryUseLedger } from "../lib/chit/guard.js";

const KEEP_OFFERS = 200;
const KEEP_REFUSALS = 50;
const USE_COUNT_SECONDS = 60 * 60 * 24 * 45;

export class MemoryStore {
  constructor() {
    this.ledger = new MemoryUseLedger();
    this.offers = new Map();
    this.numbers = new Map();
    this.refusals = new Map();
    this.kind = "memory";
  }

  async addOffer(handle, offer) {
    const number = (this.numbers.get(handle) ?? 0) + 1;
    this.numbers.set(handle, number);
    const saved = { ...offer, offerId: offerId(number) };
    const list = this.offers.get(handle) ?? [];
    list.push(saved);
    this.offers.set(handle, list.slice(-KEEP_OFFERS));
    return saved;
  }

  async listOffers(handle) {
    return [...(this.offers.get(handle) ?? [])].reverse();
  }

  async addRefusal(handle, refusal) {
    const list = [...(this.refusals.get(handle) ?? []), refusal];
    this.refusals.set(handle, list.slice(-KEEP_REFUSALS));
  }

  async listRefusals(handle) {
    return [...(this.refusals.get(handle) ?? [])].reverse();
  }
}

export class UpstashStore {
  /**
   * :param url: The database's REST URL.
   * :param token: Its REST token, from the environment only.
   */
  constructor({ url, token, fetchImpl = globalThis.fetch }) {
    this.url = url.replace(/\/+$/, "");
    this.token = token;
    this.fetch = fetchImpl;
    this.kind = "upstash";
    this.ledger = {
      reserve: (key, limit) => this.reserve(key, limit),
      release: (key) => this.release(key),
    };
  }

  async pipeline(commands) {
    const response = await this.fetch(`${this.url}/pipeline`, {
      method: "POST",
      headers: { authorization: `Bearer ${this.token}`, "content-type": "application/json" },
      body: JSON.stringify(commands),
    });
    if (!response.ok) throw new Error(`storage answered ${response.status}`);
    const results = await response.json();
    const failed = results.find((item) => item.error);
    if (failed) throw new Error(`storage error: ${failed.error}`);
    return results.map((item) => item.result);
  }

  async reserve(key, limit) {
    const [used] = await this.pipeline([["INCR", `uses:${key}`], ["EXPIRE", `uses:${key}`, USE_COUNT_SECONDS]]);
    if (used > limit) {
      await this.pipeline([["DECR", `uses:${key}`]]);
      return { ok: false, used: used - 1 };
    }
    return { ok: true, used };
  }

  async release(key) {
    await this.pipeline([["DECR", `uses:${key}`]]);
  }

  async addOffer(handle, offer) {
    const [number] = await this.pipeline([["INCR", `offer-number:${handle}`]]);
    const saved = { ...offer, offerId: offerId(number) };
    await this.pipeline([
      ["RPUSH", `offers:${handle}`, JSON.stringify(saved)],
      ["LTRIM", `offers:${handle}`, -KEEP_OFFERS, -1],
    ]);
    return saved;
  }

  async listOffers(handle) {
    const [items] = await this.pipeline([["LRANGE", `offers:${handle}`, 0, -1]]);
    return items.map((item) => JSON.parse(item)).reverse();
  }

  async addRefusal(handle, refusal) {
    await this.pipeline([
      ["RPUSH", `refusals:${handle}`, JSON.stringify(refusal)],
      ["LTRIM", `refusals:${handle}`, -KEEP_REFUSALS, -1],
    ]);
  }

  async listRefusals(handle) {
    const [items] = await this.pipeline([["LRANGE", `refusals:${handle}`, 0, -1]]);
    return items.map((item) => JSON.parse(item)).reverse();
  }
}

function offerId(number) {
  return `SD-${String(number).padStart(4, "0")}`;
}

let shared = null;

/**
 * The store for this process: Upstash when its variables are set, memory when the desk
 * runs outside Vercel, and null on Vercel without storage, so offers are refused.
 */
export function storeFromEnv(env = process.env) {
  if (shared) return shared;
  const url = env.KV_REST_API_URL || env.UPSTASH_REDIS_REST_URL;
  const token = env.KV_REST_API_TOKEN || env.UPSTASH_REDIS_REST_TOKEN;
  if (url && token) shared = new UpstashStore({ url, token });
  else if (!env.VERCEL) shared = new MemoryStore();
  return shared;
}
