// The actions Lena's desk shares with other agent sites, through its action bridge.
// The bridge loads this module in a hidden frame (reads) or a window (writes) on this
// site's origin. Nothing here reads the page: the frame has none.

import { SponsorDesk } from "../script.js";
import { SendOffer } from "./send-offer.js";
import { InspectChit } from "./inspect-chit.js";

class BridgeActions {
  static registerActions(actions) {
    actions.register(BridgeActions.readKitAction());
    actions.register(SendOffer.definition());
    actions.register(InspectChit.definition());
  }

  /** The public media kit, the same facts the page shows, for any site. */
  static readKitAction() {
    return {
      name: "get_media_kit",
      description:
        "Read the creator's media kit: niche, audience, subscribers, average views, formats and what she does not accept. Changes nothing. Call it before answering any question about the creator or making an offer.",
      effect: "read",
      availability: "bridge",
      callerOrigins: ["*"],
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      execute: () => ({ kit: new SponsorDesk().getState().kit }),
    };
  }
}

export const registerActions = BridgeActions.registerActions;
