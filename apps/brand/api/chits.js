// POST /api/chits: sign a chit within Fernwick's ceiling for the visitor, who plays its
// marketing manager on this demo. GET: the chits signed recently (summaries only).

import { kvFromEnv } from "../demo/kv.js";
import { recentChits, signChit } from "../server/brand.js";

const MAX_BODY_CHARS = 4000;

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
  const kv = kvFromEnv();
  try {
    if (req.method === "GET") return send(res, 200, { ok: true, chits: await recentChits(kv) });
    if (req.method !== "POST") {
      res.setHeader("allow", "GET, POST");
      return send(res, 405, { ok: false, reason: "Use GET or POST." });
    }
    const { status, body } = await signChit(parse(req.body), { kv });
    return send(res, status, body);
  } catch (error) {
    console.error("signing failed", error);
    return send(res, 500, { ok: false, reason: "Fernwick could not sign this chit." });
  }
}
