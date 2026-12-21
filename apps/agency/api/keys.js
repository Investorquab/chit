// GET /.well-known/chit-keys.json (rewritten here): Hopwell's public signing key, so a
// site that receives a chit Hopwell passed on can check Hopwell's link.

import { kvFromEnv } from "../demo/kv.js";
import { keySet } from "../server/agency.js";

export default async function handler(req, res) {
  res.setHeader("access-control-allow-origin", "*");
  res.setHeader("content-type", "application/json; charset=utf-8");
  const kv = kvFromEnv();
  if (!kv) {
    res.statusCode = 503;
    res.end(JSON.stringify({ keys: [] }));
    return;
  }
  try {
    res.setHeader("cache-control", "public, max-age=300");
    res.end(JSON.stringify(await keySet(kv)));
  } catch (error) {
    console.error("key set failed", error);
    res.statusCode = 500;
    res.setHeader("cache-control", "no-store");
    res.end(JSON.stringify({ keys: [] }));
  }
}
