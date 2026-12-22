// Guard a site action with a chit: verify, enforce "uses", then run the action.
//
//   const guard = createGuard({ origin: "https://lena.sponsordesk.app", resolveKey });
//   const outcome = await guard.run(chit, { do: "sponsor.offer", args }, () => saveOffer(args), { proof });
//
// Uses are counted per original chit and action, on this site, so a site in the middle
// of the chain cannot reset the count by issuing fresh narrower links.

import { verify } from "./verify.js";

/** In-memory use counts. Fine for one browser page or one server process; use shared storage across processes. */
export class MemoryUseLedger {
  constructor() {
    this.counts = new Map();
  }

  async reserve(key, limit) {
    const used = this.counts.get(key) ?? 0;
    if (used >= limit) return { ok: false, used };
    this.counts.set(key, used + 1);
    return { ok: true, used: used + 1 };
  }

  async release(key) {
    const used = this.counts.get(key) ?? 0;
    if (used > 0) this.counts.set(key, used - 1);
  }
}

/** Uses are counted per issuer, original chit and action: an id is unique only within
 *  its issuer, so another site cannot spend a chit's uses by signing one with its id. */
export function useKey(verification, request) {
  return `${verification.chit.issuer} ${verification.chit.rootId} ${request.do}`;
}

export function createGuard({ origin, resolveKey, ledger = new MemoryUseLedger(), now, requireHolder = false, checkRevoked } = {}) {
  async function check(token, request, { proof } = {}) {
    return verify(token, { audience: origin, request, resolveKey, now: typeof now === "function" ? now() : now, proof, requireHolder, checkRevoked });
  }

  /**
   * Verify, reserve a use when the capability limits uses, and run the action.
   * The use is given back when the action throws or returns {ok: false}, unless it
   * returns {ok: false, spendUse: true}: a refusal that must not be retried with the same
   * chit, such as one that would reveal a private number by trial and error.
   *
   * :param options: {proof}: the holder's proof, for a chit bound to a holder key.
   * :return: {ok, reason, checks, chit, result}.
   */
  async function run(token, request, action, { proof } = {}) {
    const verification = await check(token, request, { proof });
    if (!verification.ok) return verification;
    if (verification.proofId) {
      // A proof is good once: a copied request cannot be sent again.
      const once = await ledger.reserve(`proof ${verification.chit.holder} ${verification.proofId}`, 1);
      if (!once.ok) {
        const reason = "this proof was used already";
        const holder = verification.checks.find((item) => item.id === "holder");
        Object.assign(holder, { ok: false, detail: reason });
        return { ...verification, ok: false, reason, failed: "holder" };
      }
    }
    const limit = verification.cap.uses;
    const key = limit === undefined ? null : useKey(verification, request);
    if (key) {
      const reservation = await ledger.reserve(key, limit);
      const detail = `${Math.min(reservation.used, limit)} of ${limit}`;
      if (!reservation.ok) {
        const reason = `this chit has been used ${limit === 1 ? "once already" : `${limit} times already`}`;
        verification.checks.push({ id: "uses", label: "uses", ok: false, detail: reason });
        return { ...verification, ok: false, reason, failed: "uses" };
      }
      verification.checks.push({ id: "uses", label: "uses", ok: true, detail });
    }
    let result;
    try {
      result = await action(verification);
    } catch (error) {
      if (key) await ledger.release(key);
      throw error;
    }
    if (key && result && result.ok === false && result.spendUse !== true) await ledger.release(key);
    return { ...verification, result };
  }

  return { check, run };
}
