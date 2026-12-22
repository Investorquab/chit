// GET /.well-known/chit-revoked.json (rewritten here): the chits Fernwick revoked. Sites
// that receive a Fernwick chit read it before they act, so it is never cached for long.

import { kvFromEnv } from "../demo/kv.js";
import { revocations } from "../server/brand.js";

export default async function handler(req, res) {
  res.setHeader("access-control-allow-origin", "*");
  res.setHeader("content-type", "application/json; charset=utf-8");
  res.setHeader("cache-control", "no-store");
  const kv = kvFromEnv();
  if (!kv) {
    // No storage, no list: a receiving site refuses rather than guess.
    res.statusCode = 503;
    res.end(JSON.stringify({ error: "storage is not set up" }));
    return;
  }
  try {
    res.end(JSON.stringify(await revocations(kv)));
  } catch (error) {
    console.error("revocation list failed", error);
    res.statusCode = 500;
    res.end(JSON.stringify({ error: "could not read the list" }));
  }
}
