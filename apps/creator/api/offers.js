// POST /api/offers: check an offer's chit on the server and save it.
// GET  /api/offers: the offers on the desk so far (demo data, no contact details).

import { wellKnownKeyResolver, wellKnownRevocationResolver } from "../lib/chit/resolve.js";
import { CREATOR_HANDLE } from "../script.js";
import { floorsFromEnv, handleOffer, parseBody } from "../server/offers.js";
import { storeFromEnv } from "../server/store.js";
import { serverSites } from "../demo/sites.js";

// The origin a chit must name. Fixed, so a preview address checks the same as production.
const DESK_ORIGIN = process.env.DESK_ORIGIN || serverSites().creator;
// Node cannot look up *.localhost names, which the local demo uses. Outside Vercel
// only, send those requests to this machine directly.
function localFetch(input, init) {
  const url = new URL(input);
  if (url.hostname.endsWith(".localhost")) url.hostname = "127.0.0.1";
  return fetch(url, init);
}
const resolveKey = wellKnownKeyResolver(process.env.VERCEL ? {} : { fetchImpl: localFetch, allowLocal: true });
// Read fresh for every offer, so a chit revoked a moment ago is refused here too.
const checkRevoked = wellKnownRevocationResolver({ cacheSeconds: 0, ...(process.env.VERCEL ? {} : { fetchImpl: localFetch, allowLocal: true }) });

function send(res, status, body) {
  res.statusCode = status;
  res.setHeader("content-type", "application/json; charset=utf-8");
  res.setHeader("cache-control", "no-store");
  res.end(JSON.stringify(body));
}

export default async function handler(req, res) {
  const store = storeFromEnv();
  try {
    if (req.method === "GET") {
      if (!store) return send(res, 503, { ok: false, reason: "This desk's storage is not set up yet." });
      const [offers, refusals] = await Promise.all([store.listOffers(CREATOR_HANDLE), store.listRefusals(CREATOR_HANDLE)]);
      return send(res, 200, { ok: true, offers, refusals });
    }
    if (req.method !== "POST") {
      res.setHeader("allow", "GET, POST");
      return send(res, 405, { ok: false, reason: "Use GET or POST." });
    }
    const body = parseBody(req.body);
    const { status, body: answer } = await handleOffer(body, {
      origin: DESK_ORIGIN,
      resolveKey,
      checkRevoked,
      store,
      floors: floorsFromEnv(),
    });
    return send(res, status, answer);
  } catch (error) {
    console.error("offer check failed", error);
    return send(res, 500, { ok: false, reason: "The desk could not check this offer. Nothing was saved." });
  }
}
