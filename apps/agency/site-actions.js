// Hopwell's own actions for its assistant. The chit is private context (sly_data
// "chit"): the page puts Fernwick's chit there, and sign_copy reads it and writes back
// the copy Hopwell signed. The model sees only limits, never a chit.

import { AgencyPage } from "./js/agency-page.js";
import { LenaDesk } from "./demo/lena-desk.js";

const FORMATS = ["integration", "short", "dedicated"];

class SiteActions {
  static registerActions(actions) {
    actions.register(SiteActions.readChitAction());
    actions.register(SiteActions.signCopyAction());
    actions.register(LenaDesk.proveAction(() => AgencyPage.engine));
  }

  static readChitAction() {
    return {
      name: "get_received_chit",
      description:
        "Read what the chit Fernwick handed to Hopwell allows: the most in US dollars, the formats, the creator, the uses, when it ends, whether Fernwick let Hopwell pass it on, and Lena's desk link. Never returns the chit itself. Changes nothing. Call it first.",
      effect: "read",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      execute: () => AgencyPage.chitForAgent(),
    };
  }

  static signCopyAction() {
    return {
      name: "sign_copy",
      description:
        "Sign a copy of Fernwick's chit with Hopwell's key, with the limits given, and use it for the next offer to Lena's desk. Hopwell signs even limits wider than Fernwick's; Lena's site checks. Returns the copy's limits and which are wider than Fernwick's.",
      effect: "write",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["maxAmountUsd", "formats"],
        properties: {
          maxAmountUsd: { type: "number", minimum: 1, maximum: 100000, description: "The most the copy allows, in US dollars." },
          formats: { type: "array", minItems: 1, maxItems: 3, items: { type: "string", enum: FORMATS }, description: "Formats the copy allows." },
          days: { type: "integer", minimum: 1, maximum: 60, description: "How many days the copy lasts. Default 2." },
          uses: { type: "integer", minimum: 1, maximum: 20, description: "How many offers it allows. Default 1." },
        },
      },
      slyData: { writes: ["chit"] },
      execute: (args) => AgencyPage.signForAgent(args),
    };
  }
}

export const registerActions = SiteActions.registerActions;
