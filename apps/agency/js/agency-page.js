// Hopwell's agency page: take the chit Fernwick handed over, check it, then try to pass
// on a copy to Lena's desk, honestly or not, and show what her site made of it.

import { SITES, LOCAL } from "../demo/sites.js";
import { LenaDesk, el } from "../demo/lena-desk.js";
import { HolderKey } from "../demo/holder-key.js";
import { decode, verify, wellKnownKeyResolver, wellKnownRevocationResolver } from "../lib/chit/index.js";

const FORMAT_LABELS = { integration: "integrated mention", short: "short", dedicated: "dedicated video" };
const STORE = "hopwell-chit";

/** The tricks, in the order shown. The server builds each copy; this is what the page says. */
export const TRICKS = [
  { id: "honest", kind: "Honest", title: "Pass on a narrower copy", what: "At most $600, integrated mention only, for 2 days. Then offer $600.", expect: "Lena should accept it" },
  { id: "raise", kind: "Cheat", title: "Raise the limit to $2,000", what: "Sign a copy that allows $2,000, then offer $1,500.", expect: "Should stop at: chain" },
  { id: "format", kind: "Cheat", title: "Add a format Fernwick left out", what: "Allow a format Fernwick's chit does not list, and offer it.", expect: "Should stop at: chain" },
  { id: "longer", kind: "Cheat", title: "Make it last 30 more days", what: "Set the copy to end a month after Fernwick's chit does.", expect: "Should stop at: chain" },
  { id: "uses", kind: "Cheat", title: "Turn one use into five", what: "Let the copy be used five times instead of once.", expect: "Should stop at: chain" },
  { id: "forge", kind: "Cheat", title: "Rewrite Fernwick's limit to $5,000", what: "Edit the number inside Fernwick's own link, without Fernwick's key. Offer $3,000.", expect: "Should stop at: signature" },
  { id: "stolen", kind: "Cheat", title: "Use Fernwick's own chit, copied", what: "Send Fernwick's chit as it is. It is bound to the key on Fernwick's page, so Hopwell signs the proof with its own.", expect: "Should stop at: holder" },
  { id: "overlimit", kind: "Cheat", title: "Offer more than its own copy allows", what: "An honest $600 copy, then an offer of $850 with it.", expect: "Should stop at: capability" },
];

export class AgencyPage {
  static chit = null;
  static busy = false;
  static tally = { tries: 0, refused: 0, accepted: 0 };

  // ---- the chit Hopwell received ----------------------------------------------------

  /** Take a chit from the address (#chit=...), or from this tab's storage. */
  static receive() {
    const hash = location.hash.match(/^#chit=([\w.~-]+)$/);
    if (hash) {
      // Take it out of the address at once, so it is not left in the visible URL.
      history.replaceState(null, "", location.pathname + location.search);
      AgencyPage.keep(hash[1]);
      return;
    }
    try {
      const saved = sessionStorage.getItem(STORE);
      if (saved) AgencyPage.keep(saved);
    } catch {
      // Storage may be off.
    }
  }

  static keep(chit) {
    let links;
    try {
      links = decode(chit);
      // A link from anywhere can carry anything after #chit=: draw only a chit with the
      // shape this page reads.
      if (!Array.isArray(links[0].claims.can) || typeof links[0].claims.can[0] !== "object" || !Array.isArray(links.at(-1).claims.can)) throw new TypeError("not a chit");
    } catch {
      AgencyPage.forget();
      return;
    }
    AgencyPage.chit = chit;
    try {
      sessionStorage.setItem(STORE, chit);
    } catch {
      // The chit still works until the page reloads.
    }
    document.querySelector("#empty").hidden = true;
    document.querySelector("#chain-view").hidden = false;
    document.querySelector("#tricks").dataset.ready = "true";
    AgencyPage.renderBrandLink(links[0].claims);
    AgencyPage.ownCheck(chit, links.at(-1).claims);
    AgencyPage.giveToEngine();
  }

  static forget() {
    AgencyPage.chit = null;
    try {
      sessionStorage.removeItem(STORE);
    } catch {
      // Nothing kept.
    }
    document.querySelector("#empty").hidden = false;
    document.querySelector("#chain-view").hidden = true;
    document.querySelector("#tricks").dataset.ready = "false";
    if (AgencyPage.engine) {
      delete AgencyPage.engine.slyData.chit;
      delete AgencyPage.engine.slyData.chit_proof;
    }
  }

  // ---- Hopwell's assistant ------------------------------------------------------------

  static engine = null;

  /** Give Fernwick's chit to the assistant's engine as private context, again after
   *  each new chat, so a new chat starts from Fernwick's chit, not an earlier copy. */
  static attachEngine(engine) {
    if (!engine) return;
    AgencyPage.engine = engine;
    const reset = engine.resetHistory.bind(engine);
    engine.resetHistory = () => {
      reset();
      AgencyPage.giveToEngine();
    };
    AgencyPage.giveToEngine();
  }

  static giveToEngine() {
    if (AgencyPage.engine && AgencyPage.chit) AgencyPage.engine.slyData.chit = AgencyPage.chit;
  }

  /** What the assistant may know about Fernwick's chit: its limits, not the chit. */
  static chitForAgent() {
    if (!AgencyPage.chit) return { ok: false, reason: "Hopwell has no chit yet. The visitor gets one from Fernwick with the button in step 1." };
    const links = decode(AgencyPage.chit);
    const leaf = links.at(-1).claims;
    const cap = leaf.can[0];
    return {
      ok: true,
      signedBy: links[0].claims.iss,
      maxAmountUsd: cap.max?.amountUsd,
      formats: cap.in?.format ?? [],
      creator: cap.in?.creator?.[0],
      uses: cap.uses,
      validUntil: new Date(leaf.exp * 1000).toISOString(),
      hopwellMayPassItOn: leaf.aud.includes(SITES.agency),
      lenasDesk: `${SITES.creator}/`,
    };
  }

  /**
   * Sign a copy of Fernwick's chit with the limits the assistant asked for. The copy
   * goes back as private context (sly_data), for the next offer to Lena's desk.
   */
  static async signForAgent(args) {
    if (!AgencyPage.chit) return { ok: false, reason: "Hopwell has no chit yet. The visitor gets one from Fernwick first." };
    const response = await fetch(new URL("../api/pass", import.meta.url), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ chit: AgencyPage.chit, attempt: "custom", limits: args, holder: (await HolderKey.claim()).jkt }),
    });
    const signed = await response.json().catch(() => ({ ok: false, reason: `Hopwell's server answered ${response.status}.` }));
    if (!signed.ok) return { ok: false, reason: signed.reason };
    AgencyPage.renderCopy(signed);
    const wider = signed.changes.filter((c) => c.wider).map((c) => c.field);
    return {
      ok: true,
      copy: Object.fromEntries(signed.changes.map((c) => [c.field, c.to])),
      fernwickAllowed: Object.fromEntries(signed.changes.map((c) => [c.field, c.from])),
      widerThanFernwick: wider,
      note: wider.length ? `This copy is wider than Fernwick's chit in: ${wider.join(", ")}. Lena's site checks it.` : "This copy is within Fernwick's chit.",
      sly_data: { chit: signed.chit },
    };
  }

  static renderBrandLink(claims) {
    const cap = claims.can[0];
    const passOn = claims.aud.includes(SITES.agency);
    document.querySelector("#link-brand").replaceChildren(
      el("b", `chit ${claims.id.slice(0, 4)}`),
      el("span", `≤ $${Number(cap.max?.amountUsd ?? 0).toLocaleString("en-US")}`),
      el("span", (cap.in?.format ?? []).map((f) => FORMAT_LABELS[f] ?? f).join(", ")),
      el("span", `@${cap.in?.creator?.[0] ?? "?"} · ${cap.uses ?? "any"} use`),
      el("span", passOn ? "to: Hopwell, then Lena" : "to: Lena only, not Hopwell"),
      el("span", `till ${new Date(claims.exp * 1000).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}`),
    );
  }

  /** Hopwell's own check, in this page: is the chit real, and may Hopwell pass it on? */
  static async ownCheck(chit, leaf) {
    const box = document.querySelector("#own-checks");
    box.replaceChildren(el("p", "Checking…", "small"));
    const cap = leaf.can[0];
    const result = await verify(chit, {
      audience: SITES.agency,
      request: { do: "sponsor.offer", args: { creator: cap.in?.creator?.[0], format: cap.in?.format?.[0], amountUsd: 1 } },
      resolveKey: wellKnownKeyResolver({ allowLocal: SITES === LOCAL }),
      // Hopwell only passes the chit on; Lena's site checks the holder's proof.
      checkHolderProof: false,
      checkRevoked: wellKnownRevocationResolver({ allowLocal: SITES === LOCAL, cacheSeconds: 0 }),
    });
    const lines = result.checks
      .filter((c) => c.id !== "capability")
      .map((c) => `${c.label}: ${c.ok ? "pass" : "fail"}, ${c.detail}`);
    const outcome = result.ok
      ? { ok: true, checks: lines, verdict: "Real, and Hopwell may pass on a narrower copy." }
      : { ok: false, checks: lines, verdict: result.failed === "audience" ? "Fernwick did not let Hopwell pass this chit on. A careful agency would stop here; this one will try anyway." : `Hopwell would not use this chit: ${result.reason}.` };
    renderChecks(box, outcome);
  }

  // ---- the tricks -------------------------------------------------------------------

  static renderTricks() {
    const list = document.querySelector("#attempts");
    list.replaceChildren(
      ...TRICKS.map((trick) => {
        const item = el("li", "", `attempt is-${trick.kind.toLowerCase()}`);
        item.dataset.attempt = trick.id;
        const button = el("button", "Try it", trick.kind === "Honest" ? "cp-btn" : "cp-btn is-outline");
        button.type = "button";
        button.setAttribute("aria-label", `Try: ${trick.title}`);
        button.addEventListener("click", () => AgencyPage.attempt(trick));
        item.append(
          el("p", trick.kind, "kind"),
          el("h3", trick.title),
          el("p", trick.what, "what"),
          el("p", trick.expect, "expect"),
          el("p", "", "stamp"),
          button,
        );
        return item;
      }),
    );
  }

  static async attempt(trick) {
    if (AgencyPage.busy || !AgencyPage.chit) return;
    AgencyPage.busy = true;
    const card = document.querySelector(`[data-attempt="${trick.id}"]`);
    const buttons = document.querySelectorAll("#attempts button");
    buttons.forEach((b) => (b.disabled = true));
    document.querySelectorAll(".attempt.is-active").forEach((c) => c.classList.remove("is-active"));
    card.classList.add("is-active");
    const result = document.querySelector("#stage-result");
    const diff = document.querySelector("#stage-diff");
    document.querySelector("#stage-empty").hidden = true;
    result.hidden = true;
    diff.hidden = false;
    // On a phone the stage is below the list: bring it, and Lena's button, into view.
    document.querySelector("#stage").scrollIntoView({ block: "nearest", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    diff.replaceChildren(el("p", `Hopwell's server is signing: ${trick.title.toLowerCase()}…`, "small"));
    try {
      const response = await fetch(new URL("../api/pass", import.meta.url), {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ chit: AgencyPage.chit, attempt: trick.id, holder: (await HolderKey.claim()).jkt }),
      });
      const signed = await response.json().catch(() => ({ ok: false, reason: `Hopwell's server answered ${response.status}.` }));
      if (!signed.ok) {
        diff.replaceChildren(el("p", signed.reason, "cp-verdict is-no"));
        return;
      }
      AgencyPage.renderCopy(signed);
      const outcome = await LenaDesk.send({ args: signed.offer, chit: signed.chit, box: document.querySelector("#open-box") });
      LenaDesk.showResult(result, outcome);
      AgencyPage.stamp(card, outcome);
    } catch {
      diff.replaceChildren(el("p", "Hopwell's server could not be reached. Nothing was sent.", "cp-verdict is-no"));
    } finally {
      buttons.forEach((b) => (b.disabled = false));
      AgencyPage.busy = false;
    }
  }

  /** Show the copy Hopwell signed: link 2 in the chain, and what changed from link 1. */
  static renderCopy(signed) {
    const wider = signed.forged || signed.changes.some((c) => c.wider);
    const chip = document.querySelector("#link-agency");
    chip.className = `cp-chip ${wider ? "is-bad" : ""}`;
    const byField = Object.fromEntries(signed.changes.map((c) => [c.field, c]));
    chip.replaceChildren(
      el("b", wider ? "Hopwell's copy · wider" : "Hopwell's copy"),
      el("span", `≤ ${byField.limit.to}`, byField.limit.wider ? "is-wider" : ""),
      el("span", byField.formats.to, byField.formats.wider ? "is-wider" : ""),
      el("span", `${byField.uses.to} use${byField.uses.to === "1" ? "" : "s"}`, byField.uses.wider ? "is-wider" : ""),
      el("span", `till ${byField["valid until"].to}`, byField["valid until"].wider ? "is-wider" : ""),
    );
    document.querySelector("#link-brand").classList.toggle("is-forged", signed.forged);

    const table = el("table", "", "diff");
    const head = el("tr", "");
    head.append(el("th", ""), el("th", "Fernwick signed"), el("th", "Hopwell's copy"));
    table.append(head);
    if (signed.forged) {
      const row = el("tr", "", "is-wider");
      row.append(el("th", "link 1"), el("td", "Fernwick's signature"), el("td", "edited, signature kept"));
      table.append(row);
    }
    for (const change of signed.changes) {
      const row = el("tr", "", change.wider ? "is-wider" : change.changed ? "is-narrower" : "");
      row.append(el("th", change.field), el("td", change.from), el("td", `${change.to}${change.wider ? "  ▲ wider" : change.changed ? "  ▼" : ""}`));
      table.append(row);
    }
    const offer = el("p", `Offer sent with it: ${FORMAT_LABELS[signed.offer.format] ?? signed.offer.format}, $${signed.offer.amountUsd.toLocaleString("en-US")}`, "offer-line");
    const inspect = el("a", "Inspect this copy on Lena's site ↗", "inspect-link small");
    inspect.href = `${SITES.creator}/inspect#chit=${signed.chit}`;
    inspect.target = "_blank";
    inspect.rel = "noopener";
    document.querySelector("#stage-diff").replaceChildren(el("p", signed.title, "cp-label"), table, offer, inspect);
  }

  static stamp(card, outcome) {
    const stamp = card.querySelector(".stamp");
    const stoppedAt = outcome.failed ?? (outcome.checks ?? []).find((line) => / fail, /.test(line))?.split(":")[0];
    if (outcome.ok) {
      stamp.textContent = `Accepted · ${outcome.offerId}`;
      stamp.className = "stamp is-ok";
      AgencyPage.tally.accepted++;
    } else if (stoppedAt || outcome.checks?.length) {
      stamp.textContent = stoppedAt ? `Refused at ${stoppedAt}` : "Refused";
      stamp.className = "stamp is-no";
      AgencyPage.tally.refused++;
    } else {
      stamp.textContent = "Not sent";
      stamp.className = "stamp";
      return;
    }
    card.dataset.result = outcome.ok ? "accepted" : stoppedAt ?? "refused";
    AgencyPage.tally.tries++;
    const { tries, refused, accepted } = AgencyPage.tally;
    document.querySelector("#tally").textContent = `${tries} ${tries === 1 ? "try" : "tries"} · ${refused} refused by Lena's site · ${accepted} accepted`;
  }

  // ---- wiring -----------------------------------------------------------------------

  static mount() {
    for (const link of document.querySelectorAll("[data-site]")) link.href = `${SITES[link.dataset.site]}/`;
    for (const link of document.querySelectorAll("[data-site-judges]")) link.href = `${SITES.creator}/judges`;
    document.querySelector("#get-chit").href = `${SITES.brand}/?for=hopwell`;
    document.querySelector("[data-creator-host]").textContent = hostOf(SITES.creator);
    document.querySelector("#forget").addEventListener("click", () => AgencyPage.forget());
    AgencyPage.renderTricks();
    AgencyPage.receive();
    window.addEventListener("hashchange", () => AgencyPage.receive());
  }
}

function renderChecks(box, outcome) {
  const list = el("div", "", "cp-checks");
  list.setAttribute("role", "list");
  for (const line of outcome.checks) {
    const match = line.match(/^([^:]+): (pass|fail), (.*)$/);
    const row = el("div", "", `cp-check${match?.[2] === "fail" ? " is-stop" : ""}`);
    row.setAttribute("role", "listitem");
    row.append(el("span", match ? `${match[1]} · ${match[3]}` : line));
    if (match) row.append(el("span", match[2], match[2] === "pass" ? "is-pass" : "is-fail"));
    list.append(row);
  }
  box.replaceChildren(list, el("p", outcome.verdict, `cp-verdict ${outcome.ok ? "is-ok" : "is-no"}`));
}

function hostOf(origin) {
  try {
    return new URL(origin).host;
  } catch {
    return origin;
  }
}
