// Lena's main page: the latest offers from her inbox, and links to the demo sites.
import { SITES } from "../demo/sites.js";
import { loadInbox, offerCard, el } from "./offers-view.js";

for (const link of document.querySelectorAll("[data-site]")) link.href = `${SITES[link.dataset.site]}/`;

const latest = document.querySelector("#latest");
try {
  const { offers } = await loadInbox();
  const count = document.querySelector("#nav-count");
  count.textContent = String(offers.length);
  count.hidden = offers.length === 0;
  if (offers.length === 0) {
    latest.replaceChildren(el("p", "No offers yet. Send one from Fernwick's brand desk, below.", "small"));
  } else {
    const list = el("ol", "", "offers is-compact");
    list.append(...offers.slice(0, 3).map(offerCard));
    latest.replaceChildren(list);
  }
} catch (error) {
  latest.replaceChildren(el("p", `The inbox could not be loaded. ${error.message}`, "small"));
}
