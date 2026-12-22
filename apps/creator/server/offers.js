// The desk's server check for an offer that comes with a chit.
//
// The bridge window on this site checks the chit first, so the visitor sees why an offer
// would be refused. This check runs again here, before anything is saved, because a
// page's code can be changed by whoever runs it: only this server's answer counts.
//
// Order: the offer's own rules, then the chit (signature, chain, audience, time,
// limits, and the holder's proof for this offer), then one use of the chit, then the
// creator's private minimum. Only chits bound to a holder key are taken, so a copied
// chit is not enough. An offer below
// that minimum is refused without saying the number, and spends the use, so the number
// cannot be found by retrying one chit.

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
 * :param body: The parsed request body: {chit, proof, offer: {brand, format, amountUsd}}.
 * :param origin: This desk's own origin, which the chit must name.
 * :param resolveKey: Finds the public key of each signer.
 * :param checkRevoked: Reads each signer's revocation list.
 * :param store: Offers and use counts, or null when storage is not set up.
 * :param floors: The creator's private minimums by format.
 * :return: {status, body} for the HTTP answer.
 */
export async function handleOffer(body, { origin, resolveKey, checkRevoked, store, floors = {}, now }) {
  if (!store) return refuse(503, "This desk's storage is not set up, so it takes no offers yet.");
  if (!body || typeof body !== "object") return refuse(400, "Send a JSON body with chit and offer.");
  const { chit, offer } = body;
  const proof = typeof body.proof === "string" ? body.proof : undefined;
  if (typeof chit !== "string" || chit.length === 0) {
    const reason = "No chit. Offers from other sites need a chit signed by the brand.";
    await logRefusal(store, { failed: "chit", reason, args: offer ?? {} });
    return refuse(401, reason);
  }
  if (!offer || typeof offer !== "object") return refuse(400, "Send the offer: brand, format and amountUsd.");

  const desk = new SponsorDesk();
  const args = { brand: offer.brand, format: offer.format, amountUsd: offer.amountUsd };
  const rules = desk.checkOffer(args);
  if (!rules.ok) return refuse(400, rules.reason);

  const guard = createGuard({ origin, resolveKey, checkRevoked, ledger: store.ledger, now, requireHolder: true });
  const outcome = await guard.run(chit, chitRequest(args), async (verification) => {
    const floor = floors[args.format];
    if (typeof floor === "number" && args.amountUsd < floor) {
      // The use is spent, so one chit cannot be retried at lower and higher amounts
      // to find the minimum by trial and error.
      return { ok: false, spendUse: true, reason: "This offer is below Lena's minimum for this format. The chit's use is spent." };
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
  }, { proof });

  const trace = { checks: outcome.checks ?? [] };
  if (!outcome.ok || !outcome.result.ok) {
    const failed = outcome.ok ? "minimum" : outcome.failed;
    const reason = outcome.ok ? outcome.result.reason : `Refused: ${outcome.reason}.`;
    await logRefusal(store, { failed, reason, args, chit: outcome.chit });
    return refuse(outcome.ok ? 422 : 403, reason, { failed, ...trace });
  }
  trace.checks.push({ id: "saved", label: "saved", ok: true, detail: outcome.result.offer.offerId });
  return { status: 201, body: { ok: true, offer: outcome.result.offer, ...trace } };
}

/**
 * Keep a short record of a refused offer for Lena's inbox: what was offered, which
 * check refused it and who signed the chit, if that much was known. Never the chit,
 * and never the minimum price.
 */
async function logRefusal(store, { failed, reason, args, chit }) {
  try {
    await store.addRefusal(CREATOR_HANDLE, {
      failed,
      reason: failed === "minimum" ? "Below Lena's minimum for this format." : String(reason).slice(0, 200),
      brand: typeof args.brand === "string" ? args.brand.slice(0, 80) : "",
      format: typeof args.format === "string" ? args.format.slice(0, 40) : "",
      amountUsd: Number.isFinite(args.amountUsd) ? args.amountUsd : null,
      signedBy: chit?.issuer ?? null,
      passedThrough: chit?.signers?.slice(1) ?? [],
      at: new Date().toISOString(),
    });
  } catch (error) {
    // The refusal stands even if the log cannot be written.
    console.error("could not log a refusal", error);
  }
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
