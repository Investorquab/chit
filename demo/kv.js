// A small key-value client for the demo sites' servers: Upstash Redis over its REST
// API when a site's project has it linked, or memory for local runs and tests.
// Server-only: it reads secrets from the environment and is never imported by a page.

export class UpstashKv {
  constructor({ url, token, fetchImpl = globalThis.fetch }) {
    this.url = url.replace(/\/+$/, "");
    this.token = token;
    this.fetch = fetchImpl;
    this.kind = "upstash";
  }

  /** Run commands in order, such as [["GET", "k"], ["SET", "k", "v", "NX"]]. */
  async run(commands) {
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
}

/** The same commands, in memory: GET, SET (with NX), INCR, DECR, EXPIRE, RPUSH, LTRIM, LRANGE. */
export class MemoryKv {
  constructor() {
    this.data = new Map();
    this.kind = "memory";
  }

  async run(commands) {
    return commands.map(([command, key, ...rest]) => this.one(command.toUpperCase(), key, rest));
  }

  one(command, key, rest) {
    const data = this.data;
    switch (command) {
      case "GET":
        return data.has(key) ? data.get(key) : null;
      case "SET":
        if (rest.includes("NX") && data.has(key)) return null;
        data.set(key, String(rest[0]));
        return "OK";
      case "INCR":
      case "DECR": {
        const next = Number(data.get(key) ?? 0) + (command === "INCR" ? 1 : -1);
        data.set(key, String(next));
        return next;
      }
      case "EXPIRE":
        return data.has(key) ? 1 : 0;
      case "RPUSH": {
        const list = data.get(key) ?? [];
        list.push(...rest.map(String));
        data.set(key, list);
        return list.length;
      }
      case "LTRIM": {
        const list = data.get(key) ?? [];
        data.set(key, slice(list, rest[0], rest[1]));
        return "OK";
      }
      case "LRANGE":
        return slice(data.get(key) ?? [], rest[0], rest[1]);
      default:
        throw new Error(`MemoryKv has no ${command}`);
    }
  }
}

function slice(list, start, stop) {
  const n = list.length;
  const from = start < 0 ? Math.max(n + start, 0) : start;
  const to = stop < 0 ? n + stop : Math.min(stop, n - 1);
  return list.slice(from, to + 1);
}

/**
 * Upstash when its variables are set; memory outside Vercel; null on Vercel without
 * storage, so a server refuses work rather than keep state in one instance.
 */
export function kvFromEnv(env = process.env) {
  const url = env.KV_REST_API_URL || env.UPSTASH_REDIS_REST_URL;
  const token = env.KV_REST_API_TOKEN || env.UPSTASH_REDIS_REST_TOKEN;
  if (url && token) return new UpstashKv({ url, token });
  if (env.VERCEL) return null;
  // One memory store per process, shared by every function, as one database would be.
  shared ??= new MemoryKv();
  return shared;
}

let shared = null;
