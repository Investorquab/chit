// Lena's inbox: every offer her server saved, with who signed its chit, and the offers
// her server refused, with the check that refused each.
import { loadInbox, offerCard, money, when, signerName, el } from "./offers-view.js";

const STOPS = { chit: "no chit", format: "format", signature: "signature", chain: "chain", audience: "audience", time: "time", revocation: "revoked", capability: "limits", holder: "holder key", uses: "one use", minimum: "her minimum" };

function setStat(name, value) {
  document.querySelector(`[data-stat="${name}"]`).textContent = String(value);
}

function refusalRow(refusal) {
  const row = el("tr", "");
  const offer = [refusal.brand, refusal.format, money(refusal.amountUsd)].filter((part) => part && part !== "–").join(" · ") || "–";
  const signers = refusal.signedBy ? [refusal.signedBy, ...(refusal.passedThrough ?? [])].map(signerName).join(" → ") : "–";
  const stop = el("td", "");
  stop.append(el("span", STOPS[refusal.failed] ?? refusal.failed ?? "–", "stop"));
  const cells = [el("td", when(refusal.at)), el("td", offer), stop, el("td", refusal.reason), el("td", signers)];
  // Labels for the narrow layout, where each row is drawn as a card.
  ["When", "Offer", "Stopped at", "Why", "Signed by"].forEach((label, i) => (cells[i].dataset.label = label));
  row.append(...cells);
  return row;
}

const offersList = document.querySelector("#offers");
const body = document.querySelector("#refusals tbody");
try {
  const { offers, refusals } = await loadInbox();
  setStat("offers", offers.length);
  setStat("agency", offers.filter((o) => o.passedThrough?.length).length);
  setStat("refused", refusals.length);
  offersList.replaceChildren(...(offers.length ? offers.map(offerCard) : [el("li", "No offers yet.", "small")]));
  if (refusals.length) body.replaceChildren(...refusals.map(refusalRow));
  else {
    const row = el("tr", "");
    const cell = el("td", "Nothing refused on the server yet.", "small");
    cell.colSpan = 5;
    row.append(cell);
    body.replaceChildren(row);
  }
} catch (error) {
  offersList.replaceChildren(el("li", `The inbox could not be loaded. ${error.message}`, "small"));
  body.replaceChildren();
}
