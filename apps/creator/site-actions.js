// Registers Sponsor Desk's operations with the agent runtime.
// agent-manifest.json loads this module through "actions.module". Only the names in
// "actions.agentTools" become model tools, called website_<name>.
import { App } from "./script.js";

class SiteActions {
  static registerActions(actions) {
    actions.register(SiteActions.readKitAction());
    actions.register(SiteActions.sendOfferAction());
  }

  static readKitAction() {
    return {
      name: "get_media_kit",
      description:
        "Read the creator's media kit (niche, audience, subscribers, average views, formats and what she does not accept) and the offers sent so far. Call it before answering any question about the creator or an offer.",
      effect: "read",
      availability: "bridge",
      callerOrigins: ["*"],
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      execute: () => App.page.getState(),
    };
  }

  static sendOfferAction() {
    return {
      name: "send_offer",
      description:
        "Note a sponsorship offer from the person on this page, for this visit only. It does not reach Lena's inbox: offers reach it from a brand's agent with a chit the brand signed, for example from Fernwick's brand desk. Use a format id from website_get_media_kit. The browser asks the visitor to confirm.",
      effect: "irreversible",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["brand", "format", "amountUsd"],
        properties: {
          brand: { type: "string", minLength: 1, maxLength: 80, description: "The brand making the offer." },
          format: { type: "string", enum: App.page.formatIds(), description: "Format id from website_get_media_kit." },
          amountUsd: { type: "number", minimum: 1, maximum: 100000, description: "The offer in US dollars." },
        },
      },
      execute: (args) => App.page.sendOffer(args),
    };
  }
}

export const registerActions = SiteActions.registerActions;
