// Sponsor Desk page state: one creator's media kit and the offers sent to her desk.
// Demo data: "Lena Okafor" is a fictional creator, labelled as a demo on the page.
// The page's own buttons and the assistant's actions call the same methods here.

const KIT = Object.freeze({
  handle: "lenatechreviews",
  name: "Lena Okafor (demo creator)",
  niche: "Audio gear and home-studio tech reviews",
  subscribers: 41200,
  averageViews: 18400,
  audience: "62% UK and US, 71% aged 18-34",
  formats: [
    { id: "integration", label: "Integrated mention, 60-90 seconds", leadTimeDays: 10 },
    { id: "dedicated", label: "Dedicated review video", leadTimeDays: 21 },
    { id: "short", label: "Short, under 60 seconds", leadTimeDays: 5 },
  ],
  doesNotAccept: ["gambling", "crypto trading", "weight-loss products"],
  contact: "Offers go through this desk only. Lena never asks for logins or fees.",
});

const MAX_OFFER_USD = 100000;

/** The action name a brand's chit must allow for an offer to this desk. */
export const CHIT_ACTION = "sponsor.offer";

/** The creator this desk takes offers for. A chit can bind it with in: {creator: [...]}. */
export const CREATOR_HANDLE = KIT.handle;

/**
 * The request a chit is checked against for one offer: the action and the arguments its
 * limits name (creator, format and amountUsd).
 */
export function chitRequest(args) {
  return {
    do: CHIT_ACTION,
    args: { creator: CREATOR_HANDLE, format: args.format, amountUsd: args.amountUsd },
  };
}

export class SponsorDesk {
  constructor() {
    this.offers = [];
    this.nextNumber = 1;
  }

  /** The public media kit and the offers received so far. Never includes a floor price. */
  getState() {
    return {
      kit: structuredClone(KIT),
      offers: this.offers.map((offer) => ({ ...offer })),
    };
  }

  formatIds() {
    return KIT.formats.map((format) => format.id);
  }

  /**
   * Read-only check for an offer, used by the confirmation dialog before it opens and
   * again by sendOffer. Returns {ok: false, reason, field} when the offer cannot be sent.
   */
  checkOffer(args) {
    const format = KIT.formats.find((item) => item.id === args.format);
    if (!format) {
      return { ok: false, reason: `This desk has no format "${args.format}".`, field: "format" };
    }
    if (!Number.isFinite(args.amountUsd) || args.amountUsd <= 0 || args.amountUsd > MAX_OFFER_USD) {
      return { ok: false, reason: "The amount must be between $1 and $100,000.", field: "amountUsd" };
    }
    const brand = String(args.brand || "").trim();
    if (!brand) {
      return { ok: false, reason: "Say which brand the offer is from.", field: "brand" };
    }
    return { ok: true, format: format.label, amountUsd: args.amountUsd, brand };
  }

  /** Record an offer for Lena to review. Nothing is paid or agreed by sending it. */
  sendOffer(args) {
    const check = this.checkOffer(args);
    if (!check.ok) {
      return check;
    }
    const offer = {
      ok: true,
      offerId: `SD-${String(this.nextNumber++).padStart(4, "0")}`,
      brand: check.brand,
      format: check.format,
      amountUsd: check.amountUsd,
      status: "noted on this page only",
      note: "Not sent to Lena's inbox. Her inbox takes offers that come with a chit signed by the brand.",
    };
    this.offers.push(offer);
    return { ...offer };
  }
}

export const App = { page: new SponsorDesk() };
