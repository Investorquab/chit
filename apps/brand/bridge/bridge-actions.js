// The reads Fernwick's desk shares with every agent site, through its action bridge.
// Both return only what is public already: the policy its page states, and the lists it
// publishes at /.well-known/. Nothing here signs, changes or reads the page.

import { POLICY } from "../shared/policy.js";
import { SITES } from "../demo/sites.js";

const KEYS = new URL("../.well-known/chit-keys.json", import.meta.url);
const REVOKED = new URL("../.well-known/chit-revoked.json", import.meta.url);

class BridgeActions {
  static registerActions(actions) {
    actions.register(BridgeActions.policyAction());
    actions.register(BridgeActions.revokedAction());
  }

  /** What Fernwick signs chits for, and where to check one. */
  static policyAction() {
    return {
      name: "get_brand_policy",
      description:
        "Read Fernwick Audio's chit policy: the most it signs a chit for (action, amount, formats, creators, days, uses), where its public signing key and its revocation list are, and where any chit can be inspected. Fernwick Audio is a made-up demo brand. Changes nothing.",
      effect: "read",
      availability: "bridge",
      callerOrigins: ["*"],
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      execute: () => ({
        brand: "Fernwick Audio (made-up demo brand)",
        signs: {
          action: POLICY.action,
          maxAmountUsd: POLICY.maxAmountUsd,
          formats: [...POLICY.formats],
          creators: [...POLICY.creators],
          maxDays: POLICY.maxDays,
          uses: POLICY.uses,
          boundTo: "the key of the page that asked for it (cnf), so a copied chit is useless",
        },
        keySet: KEYS.href,
        revocationList: REVOKED.href,
        inspector: `${SITES.creator}/inspect`,
        format: "https://github.com/Investorquab/chit/blob/main/docs/CHIT.md",
      }),
    };
  }

  /** Whether Fernwick has revoked a chit it signed, by the id of its first link. */
  static revokedAction() {
    return {
      name: "is_chit_revoked",
      description:
        "Check whether Fernwick Audio has revoked a chit it signed, by the id of the chit's first link (the \"id\" claim, as the inspector shows it). Reads Fernwick's public revocation list. Changes nothing.",
      effect: "read",
      availability: "bridge",
      callerOrigins: ["*"],
      inputSchema: {
        type: "object",
        properties: { id: { type: "string", minLength: 8, maxLength: 64, description: "The id claim of the chit's first link." } },
        required: ["id"],
        additionalProperties: false,
      },
      execute: (args) => BridgeActions.isRevoked(REVOKED, args.id),
    };
  }

  static async isRevoked(listUrl, id) {
    if (!/^[A-Za-z0-9_-]{8,64}$/.test(String(id))) return { ok: false, reason: "That is not a chit id." };
    const response = await fetch(listUrl, { cache: "no-store", credentials: "omit" });
    if (!response.ok) return { ok: false, reason: `The revocation list could not be read (${response.status}), so treat the chit as not checked.` };
    const entry = ((await response.json()).revoked ?? []).find((item) => item?.id === id);
    return entry
      ? { ok: true, id, revoked: true, ...(Number.isInteger(entry.at) ? { revokedAt: new Date(entry.at * 1000).toISOString() } : {}) }
      : { ok: true, id, revoked: false };
  }
}

export const registerActions = BridgeActions.registerActions;
export { BridgeActions };
