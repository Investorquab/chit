// POST /api/revoke {chit}: revoke a chit Fernwick signed. On this demo whoever holds the
// chit may revoke it; a real brand would check its own sign-in too.

import { kvFromEnv } from "../demo/kv.js";
import { revokeChit } from "../server/brand.js";

const MAX_BODY_CHARS = 20000;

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
    const { status, body } = await revokeChit(parse(req.body), { kv: kvFromEnv() });
    return send(res, status, body);
  } catch (error) {
    console.error("revoke failed", error);
    return send(res, 500, { ok: false, reason: "Fernwick could not revoke this chit." });
  }
}
