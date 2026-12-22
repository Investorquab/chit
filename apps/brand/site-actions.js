// The brand desk's own action for its assistant: what the signed chit allows.
// The chit itself is private context (sly_data "chit"), set by the page after signing;
// this read gives the agent only its limits, so it can stay within them.

import { BrandPage } from "./js/brand-page.js";
import { LenaDesk } from "./demo/lena-desk.js";

class SiteActions {
  static registerActions(actions) {
    actions.register(SiteActions.readChitAction());
    actions.register(LenaDesk.proveAction(() => BrandPage.engine));
  }

  static readChitAction() {
    return {
      name: "get_chit",
      description:
        "Read what the chit signed on this page allows: the most you may offer in US dollars, the formats, the creator, the uses, when it ends, and Lena's desk link. Never returns the chit itself. Changes nothing. Call it first in every conversation.",
      effect: "read",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      execute: () => BrandPage.chitForAgent(),
    };
  }
}

export const registerActions = SiteActions.registerActions;
