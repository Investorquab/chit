// POST /api/pass: Hopwell checks the chit it received, then signs the copy it passes on
// to Lena's desk, as the attempt the visitor picked (honest or not).

import { kvFromEnv } from "../demo/kv.js";
import { wellKnownKeyResolver, wellKnownRevocationResolver } from "../lib/chit/resolve.js";
import { passOn } from "../server/agency.js";

const MAX_BODY_CHARS = 20000;

// Node cannot look up *.localhost names, which the local demo uses. Outside Vercel
// only, send those requests to this machine directly.
function localFetch(input, init) {
  const url = new URL(input);
  if (url.hostname.endsWith(".localhost")) url.hostname = "127.0.0.1";
  return fetch(url, init);
}
const resolveKey = wellKnownKeyResolver(process.env.VERCEL ? {} : { fetchImpl: localFetch, allowLocal: true });
const checkRevoked = wellKnownRevocationResolver({ cacheSeconds: 0, ...(process.env.VERCEL ? {} : { fetchImpl: localFetch, allowLocal: true }) });

function send(res, status, body) {
  res.statusCode = status;
  res.setHeader("content-type", "application/json; charset=utf-8");
  res.setHeader("cache-control", "no-store");
  res.end(JSON.stringify(body));
}

function parse(raw) {
  if (raw && typeof raw === "object" && !Buffer.isBuffer(raw)) return raw;
  const text = Buffer.isBuffer(raw) ? raw.toString("utf8") : String(raw ?? "");
  if (text.length > MAX_BODY_CHARS) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

export default async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("allow", "POST");
    return send(res, 405, { ok: false, reason: "Use POST." });
  }
  try {
    const { status, body } = await passOn(parse(req.body), { kv: kvFromEnv(), resolveKey, checkRevoked });
    return send(res, status, body);
  } catch (error) {
    console.error("passing on failed", error);
    return send(res, 500, { ok: false, reason: "Hopwell could not sign its copy." });
  }
}
