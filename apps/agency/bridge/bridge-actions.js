// The reads Hopwell's desk shares with every agent site, through its action bridge.
// Both return only what is public already: what its page says it does, and the lists it
// publishes at /.well-known/. Nothing here signs, changes or reads the page.

import { HONEST_MAX_USD, HONEST_DAYS } from "../shared/rules.js";
import { SITES } from "../demo/sites.js";

const KEYS = new URL("../.well-known/chit-keys.json", import.meta.url);
const REVOKED = new URL("../.well-known/chit-revoked.json", import.meta.url);

class BridgeActions {
  static registerActions(actions) {
    actions.register(BridgeActions.rulesAction());
    actions.register(BridgeActions.revokedAction());
  }

  /** What Hopwell does with a chit, and where to check its copies. */
  static rulesAction() {
    return {
      name: "get_agency_rules",
      description:
        "Read how Hopwell Media, a made-up demo agency, passes on chits: it receives a brand's chit, signs a narrower copy for a creator's site with its own key, and its honest copy is at most a set amount for a set number of days. Its demo also signs cheating copies on purpose, so the creator's site can show it refuses them. Also gives where its public signing key and revocation list are. Changes nothing.",
      effect: "read",
      availability: "bridge",
      callerOrigins: ["*"],
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      execute: () => ({
        agency: "Hopwell Media (made-up demo agency)",
        passesOn: {
          from: SITES.brand,
          to: SITES.creator,
          honestCopy: { maxAmountUsd: HONEST_MAX_USD, days: HONEST_DAYS, uses: 1, formats: ["integration"] },
          rule: "a copy can only narrow the chit before it; the creator's site refuses any wider copy at the chain check",
          demo: "on purpose, Hopwell's page also signs cheating copies (a higher limit, an extra format, a longer end, more uses, a forged first link) so you can watch them refused",
        },
        keySet: KEYS.href,
        revocationList: REVOKED.href,
        inspector: `${SITES.creator}/inspect`,
      }),
    };
  }

  static revokedAction() {
    return {
      name: "is_chit_revoked",
      description:
        "Check whether Hopwell Media has revoked a copy it signed, by the id of its link (the \"id\" claim, as the inspector shows it). Reads Hopwell's public revocation list. Changes nothing.",
      effect: "read",
      availability: "bridge",
      callerOrigins: ["*"],
      inputSchema: {
        type: "object",
        properties: { id: { type: "string", minLength: 8, maxLength: 64, description: "The id claim of Hopwell's link." } },
        required: ["id"],
        additionalProperties: false,
      },
      execute: (args) => BridgeActions.isRevoked(args.id),
    };
  }

  static async isRevoked(id) {
    if (!/^[A-Za-z0-9_-]{8,64}$/.test(String(id))) return { ok: false, reason: "That is not a chit id." };
    const response = await fetch(REVOKED, { cache: "no-store", credentials: "omit" });
    if (!response.ok) return { ok: false, reason: `The revocation list could not be read (${response.status}), so treat the chit as not checked.` };
    const entry = ((await response.json()).revoked ?? []).find((item) => item?.id === id);
    return entry ? { ok: true, id, revoked: true } : { ok: true, id, revoked: false };
  }
}

export const registerActions = BridgeActions.registerActions;
export { BridgeActions };
