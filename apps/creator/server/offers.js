// The desk's server check for an offer that comes with a chit.
//
// The bridge window on this site checks the chit first, so the visitor sees why an offer
// would be refused. This check runs again here, before anything is saved, because a
// page's code can be changed by whoever runs it: only this server's answer counts.
//
// Order: the offer's own rules, then the chit (signature, chain, audience, time,
// limits), then one use of the chit, then the creator's private minimum. An offer below
// that minimum gives the use back and is refused without saying the number.

import { createGuard } from "../lib/chit/guard.js";
import { CREATOR_HANDLE, SponsorDesk, chitRequest } from "../script.js";

const MAX_BODY_CHARS = 20000;

/**
 * Read the creator's private minimums, by format, from CREATOR_FLOORS:
 *   {"lenatechreviews": {"integration": 500, "dedicated": 1500, "short": 250}}
 * They live only in the server's environment, never in a public file.
 */
export function floorsFromEnv(env = process.env) {
  try {
    const all = JSON.parse(env.CREATOR_FLOORS || "{}");
    const mine = all?.[CREATOR_HANDLE];
    return mine && typeof mine === "object" ? mine : {};
  } catch {
    return {};
  }
}

function refuse(status, reason, extra = {}) {
  return { status, body: { ok: false, reason, ...extra } };
}

/**
 * Check one offer and save it when everything passes.
 *
 * :param body: The parsed request body: {chit, offer: {brand, format, amountUsd}}.
 * :param origin: This desk's own origin, which the chit must name.
 * :param resolveKey: Finds the public key of each signer.
 * :param store: Offers and use counts, or null when storage is not set up.
 * :param floors: The creator's private minimums by format.
 * :return: {status, body} for the HTTP answer.
 */
export async function handleOffer(body, { origin, resolveKey, store, floors = {}, now }) {
  if (!store) return refuse(503, "This desk's storage is not set up, so it takes no offers yet.");
  if (!body || typeof body !== "object") return refuse(400, "Send a JSON body with chit and offer.");
  const { chit, offer } = body;
  if (typeof chit !== "string" || chit.length === 0) {
    return refuse(401, "No chit. Offers from other sites need a chit signed by the brand.");
  }
  if (!offer || typeof offer !== "object") return refuse(400, "Send the offer: brand, format and amountUsd.");

  const desk = new SponsorDesk();
  const args = { brand: offer.brand, format: offer.format, amountUsd: offer.amountUsd };
  const rules = desk.checkOffer(args);
  if (!rules.ok) return refuse(400, rules.reason);

  const guard = createGuard({ origin, resolveKey, ledger: store.ledger, now });
  const outcome = await guard.run(chit, chitRequest(args), async (verification) => {
    const floor = floors[args.format];
    if (typeof floor === "number" && args.amountUsd < floor) {
      return { ok: false, reason: "This offer is below Lena's minimum for this format. The chit was not used up." };
    }
    const saved = await store.addOffer(CREATOR_HANDLE, {
      brand: rules.brand,
      format: rules.format,
      formatId: args.format,
      amountUsd: args.amountUsd,
      signedBy: verification.chit.issuer,
      passedThrough: verification.chit.signers.slice(1),
      note: verification.chit.note ?? "",
      chitId: verification.chit.rootId,
      receivedAt: new Date().toISOString(),
      status: "waiting for Lena",
    });
    return { ok: true, offer: saved };
  });

  const trace = { checks: outcome.checks ?? [] };
  if (!outcome.ok) return refuse(403, `Refused: ${outcome.reason}.`, { failed: outcome.failed, ...trace });
  if (!outcome.result.ok) return refuse(422, outcome.result.reason, { failed: "minimum", ...trace });
  trace.checks.push({ id: "saved", label: "saved", ok: true, detail: outcome.result.offer.offerId });
  return { status: 201, body: { ok: true, offer: outcome.result.offer, ...trace } };
}

/** Parse a request body that may arrive as text, a Buffer or an object. */
export function parseBody(raw) {
  if (raw && typeof raw === "object" && !Buffer.isBuffer(raw)) return raw;
  const text = Buffer.isBuffer(raw) ? raw.toString("utf8") : String(raw ?? "");
  if (text.length > MAX_BODY_CHARS) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}
