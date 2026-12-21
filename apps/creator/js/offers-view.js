// Shared by Lena's pages: read her inbox from her server and draw an offer card.
// Offers carry who signed the chit (signedBy, then passedThrough), never the chit.

import { SITES } from "../demo/sites.js";

const NAMES = { [SITES.brand]: "Fernwick Audio", [SITES.agency]: "Hopwell Media" };

/** A signer's name when it is one of the demo sites, else its host. */
export function signerName(origin) {
  if (NAMES[origin]) return NAMES[origin];
  try {
    return new URL(origin).host;
  } catch {
    return String(origin ?? "unknown");
  }
}

export async function loadInbox() {
  const response = await fetch(new URL("../api/offers", import.meta.url), { cache: "no-store" });
  const body = await response.json().catch(() => ({ ok: false }));
  if (!body.ok) throw new Error(body.reason || `Lena's server answered ${response.status}.`);
  return { offers: body.offers ?? [], refusals: body.refusals ?? [] };
}

export function money(amount) {
  return Number.isFinite(amount) ? `$${amount.toLocaleString("en-US")}` : "–";
}

export function when(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}

/** The chain of signers, ending at this desk: Fernwick → Hopwell → Lena's desk. */
export function chainLine(offer) {
  const line = el("p", "", "chainline");
  line.setAttribute("aria-label", "Who signed the chit, in order");
  const signers = [offer.signedBy, ...(offer.passedThrough ?? [])].filter(Boolean);
  signers.forEach((origin, index) => {
    const hop = el("span", signerName(origin), index === 0 ? "hop is-root" : "hop");
    hop.title = origin;
    line.append(hop, el("span", "→", "to"));
  });
  line.append(el("span", "Lena's desk", "hop is-desk"));
  return line;
}

/** One offer as a list item. */
export function offerCard(offer) {
  const item = el("li", "", "offer");
  item.dataset.offer = offer.offerId;
  const top = el("div", "", "offer-top");
  top.append(el("span", offer.offerId, "offer-id"), el("span", money(offer.amountUsd), "offer-amount"));
  item.append(
    top,
    el("p", `${offer.brand} · ${offer.format}`, "offer-what"),
    chainLine(offer),
  );
  if (offer.note) item.append(el("p", `“${offer.note}”`, "offer-note"));
  const foot = el("p", "", "offer-foot");
  foot.append(el("span", offer.status ?? "waiting for Lena", "status"), el("span", when(offer.receivedAt), "time"));
  item.append(foot);
  return item;
}

export function el(tag, text, className = "") {
  const node = document.createElement(tag);
  node.textContent = text;
  if (className) node.className = className;
  return node;
}
