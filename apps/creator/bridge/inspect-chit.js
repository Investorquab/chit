// inspect_chit, shared with every agent site: explain a chit without acting on it.
//
// Any site's assistant can ask Lena's desk to check a chit it holds. The chit arrives as
// private context (sly_data "chit"), so neither site's model sees it; the answer gives
// each signer, what each link allows and the eight checks. It changes nothing and counts
// no uses: it says whether a chit would pass, not that anything was done with it.

import { inspect } from "../lib/chit/verify.js";
import { wellKnownKeyResolver, wellKnownRevocationResolver } from "../lib/chit/resolve.js";
import { SITES, LOCAL } from "../demo/sites.js";

const resolveKey = wellKnownKeyResolver({ allowLocal: SITES === LOCAL });
const revocations = wellKnownRevocationResolver({ allowLocal: SITES === LOCAL, cacheSeconds: 0 });

export class InspectChit {
  static definition() {
    return {
      name: "inspect_chit",
      description:
        "Explain the chit your site holds, passed as private context (sly_data \"chit\"), never as an argument: who signed each link, what each allows, until when, and eight checks (format, signature, chain, audience, time, revocation, capability, holder). Optionally name the site that would act on it, and an action with its arguments. Changes nothing and spends no uses.",
      effect: "read",
      availability: "bridge",
      callerOrigins: ["*"],
      slyData: { reads: ["chit"] },
      inputSchema: {
        type: "object",
        additionalProperties: false,
        properties: {
          site: { type: "string", maxLength: 200, description: "Optional: the https origin that would act on the chit." },
          action: { type: "string", maxLength: 100, description: "Optional: the action, such as sponsor.offer." },
          argsJson: { type: "string", maxLength: 2000, description: "Optional: the action's arguments as JSON, such as {\"amountUsd\": 500, \"format\": \"integration\"}." },
        },
      },
      execute: (args, context) => InspectChit.run(args, context?.slyData?.chit),
    };
  }

  static async run(args = {}, chit, keys = resolveKey, checkRevoked = revocations) {
    if (typeof chit !== "string" || chit.length === 0) {
      return { ok: false, reason: "No chit arrived. Pass it as private context (sly_data \"chit\") and allow it downstream; never as an argument." };
    }
    let actionArgs = {};
    if (args.argsJson) {
      try {
        actionArgs = JSON.parse(args.argsJson);
      } catch {
        return { ok: false, reason: "argsJson is not valid JSON." };
      }
      if (!actionArgs || typeof actionArgs !== "object" || Array.isArray(actionArgs)) return { ok: false, reason: "argsJson must be a JSON object." };
    }
    const request = args.action ? { do: args.action, args: actionArgs } : undefined;
    const result = await inspect(chit, { audience: args.site, request, resolveKey: keys, checkRevoked });
    return {
      ok: result.ok,
      ...(result.ok ? {} : { failed: result.failed, reason: result.reason }),
      checks: result.checks.map(({ id, ok, detail }) => ({ check: id, ok, detail })),
      links: result.links.map(({ iss, aud, can, exp, note }) => ({ signedBy: iss, for: aud, allows: can, until: new Date(exp * 1000).toISOString(), ...(note ? { note } : {}) })),
      checkedAgainst: result.assumed.audience || result.assumed.request ? "what the chit itself names, at its own limits" : "the site and request given",
    };
  }
}
