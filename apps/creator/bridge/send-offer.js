// send_offer, as other agent sites call it: a sponsorship offer that comes with a chit.
//
// A partner's write runs in a window on this site, not on the partner's page. This
// window checks the chit here, in this site's own code: who signed it, that each hop
// only narrowed it, that it names this desk, that it has not expired, and that the offer
// fits its limits. It shows those checks, and asks the visitor to confirm. The desk's
// server then checks everything again, counts the chit's one use, and saves the offer.
//
// The chit arrives as private context (sly_data "chit"), so the model never sees it.
// Lena's desk takes only chits bound to a holder key: with each one comes a proof
// (sly_data "chit_proof"), signed by that key for this exact offer, so a copied chit is
// not enough.

import { SponsorDesk, chitRequest } from "../script.js";
import { verify } from "../lib/chit/verify.js";
import { wellKnownKeyResolver, wellKnownRevocationResolver } from "../lib/chit/resolve.js";
import { SITES, LOCAL } from "../demo/sites.js";

const resolveKey = wellKnownKeyResolver({ allowLocal: SITES === LOCAL });
const checkRevoked = wellKnownRevocationResolver({ allowLocal: SITES === LOCAL, cacheSeconds: 0 });

export class SendOffer {
  /** The sites that may send offers with a chit. Never "*" for a write. */
  static CALLERS = [SITES.brand, SITES.agency];

  static definition() {
    return {
      name: "send_offer",
      description:
        "Send a sponsorship offer to Lena's desk in one call. Use a format id from get_media_kit. The brand's chit travels with the request on its own, so never ask for it or type it. A window opens on Lena's site, which checks the chit and shows the visitor the checks; they confirm there. Returns the offer number and the checks, or ok false with the reason, such as an amount over the chit's limit.",
      effect: "irreversible",
      availability: "bridge",
      callerOrigins: SendOffer.CALLERS,
      confirmsInWindow: true,
      slyData: { reads: ["chit", "chit_proof"] },
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["brand", "format", "amountUsd"],
        properties: {
          brand: { type: "string", minLength: 1, maxLength: 80, description: "The brand making the offer." },
          format: { type: "string", enum: new SponsorDesk().formatIds(), description: "Format id from get_media_kit." },
          amountUsd: { type: "number", minimum: 1, maximum: 100000, description: "The offer in US dollars." },
        },
      },
      execute: SendOffer.start,
    };
  }

  /**
   * Check the offer and its chit, then show the checks and wait for the visitor.
   *
   * :param args: The validated offer.
   * :param context: The bridge's details: callerOrigin, and slyData with the chit.
   * :param deps: For tests: verifyChit and showWindow replace the real ones.
   * :return: A promise of the result the calling assistant reads.
   */
  static async start(args, context, deps = {}) {
    const rules = new SponsorDesk().checkOffer(args);
    if (!rules.ok) return { ok: false, reason: rules.reason };
    const caller = SendOffer.hostOf(context?.callerOrigin);
    const chit = context?.slyData?.chit;
    const showWindow = deps.showWindow ?? SendOffer.showWindow;
    if (typeof chit !== "string" || !chit) {
      const reason = "No chit came with this offer. Lena's desk takes offers from other sites only with a chit signed by the brand.";
      return showWindow({ args, rules, caller, refused: { reason, checks: [] } });
    }
    const proof = typeof context?.slyData?.chit_proof === "string" ? context.slyData.chit_proof : undefined;
    const verifyChit = deps.verifyChit ?? SendOffer.verifyChit;
    const check = await verifyChit(chit, args, proof);
    if (!check.ok) {
      return showWindow({ args, rules, caller, refused: { reason: check.reason, failed: check.failed, checks: check.checks } });
    }
    return showWindow({ args, rules, caller, chit, proof, check, submit: deps.submit ?? SendOffer.submit });
  }

  static verifyChit(chit, args, proof) {
    return verify(chit, { audience: SITES.creator, request: chitRequest(args), resolveKey, proof, requireHolder: true, checkRevoked });
  }

  /** Ask the desk's server, which checks everything again before it saves anything. */
  static async submit(chit, args, proof) {
    let response;
    try {
      response = await fetch(new URL("../api/offers", import.meta.url), {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ chit, proof, offer: { brand: args.brand, format: args.format, amountUsd: args.amountUsd } }),
      });
    } catch {
      return { ok: false, reason: "Lena's desk could not be reached. Nothing was sent." };
    }
    try {
      return await response.json();
    } catch {
      return { ok: false, reason: `Lena's desk answered ${response.status}. Nothing was sent.` };
    }
  }

  /** The result the calling assistant reads: what happened and why, never the chit. */
  static result(outcome, rules) {
    if (outcome.ok) {
      return {
        ok: true,
        offerId: outcome.offer.offerId,
        summary: `${rules.brand}: ${rules.format}, $${rules.amountUsd.toLocaleString("en-US")}. Waiting for Lena to review it.`,
        checks: SendOffer.plainChecks(outcome.checks),
      };
    }
    return {
      ok: false,
      reason: outcome.reason,
      ...(outcome.failed ? { failed: outcome.failed } : {}),
      checks: SendOffer.plainChecks(outcome.checks),
    };
  }

  static plainChecks(checks = []) {
    return checks.map((item) => `${item.label}: ${item.ok ? "pass" : "fail"}, ${item.detail}`);
  }

  static hostOf(origin) {
    try {
      return new URL(origin).host;
    } catch {
      return "another site";
    }
  }

  // ---- The window ---------------------------------------------------------------

  /**
   * Show the checks and either the confirm buttons or the refusal, and resolve with the
   * result once the visitor confirms, cancels or closes the window.
   */
  static showWindow(view) {
    return new Promise((resolve) => {
      let done = false;
      const finish = (value) => {
        if (done) return;
        done = true;
        resolve(value);
      };
      SendOffer.render(view, finish);
      // Closing the window counts as not sending.
      window.addEventListener("pagehide", () => finish(view.refused
        ? SendOffer.result({ ok: false, ...view.refused }, view.rules)
        : { ok: false, reason: "The visitor closed Lena's window. Nothing was sent." }), { once: true });
    });
  }

  static render(view, finish) {
    document.title = "Sponsor Desk: check this offer";
    const sheet = document.createElement("link");
    sheet.rel = "stylesheet";
    sheet.href = new URL("../design/checkpoint.css", import.meta.url).href;
    document.head.append(sheet);
    document.body.replaceChildren(SendOffer.header(), SendOffer.main(view, finish));
  }

  static header() {
    const header = el("header", "", "cp-header");
    const brand = el("span", "Sponsor Desk", "cp-brand");
    header.append(brand, el("span", "Lena Okafor · demo creator", "cp-demo"));
    return header;
  }

  static main(view, finish) {
    const main = el("main", "", "cp-main");
    main.setAttribute("aria-live", "polite");
    main.append(
      el("h1", view.refused ? "This offer was refused" : "Send this offer to Lena?", "cp-title"),
      el("p", `The assistant on ${view.caller} asked Lena's desk to send this. Lena's site checked the brand's chit here, in its own code.`, "cp-sub"),
      SendOffer.offerPanel(view),
      SendOffer.checkList(view.refused ? view.refused.checks : view.check.checks),
    );
    if (view.refused) {
      main.append(el("p", `Refused: ${view.refused.reason}.`.replace(/\.\.$/, "."), "cp-verdict is-no"));
      const close = el("button", "Close this window", "cp-btn");
      close.type = "button";
      close.addEventListener("click", () => {
        finish(SendOffer.result({ ok: false, ...view.refused }, view.rules));
      });
      const actions = el("div", "", "cp-actions");
      actions.append(close);
      main.append(actions);
      return main;
    }
    const send = el("button", "Send the offer to Lena", "cp-btn");
    send.type = "button";
    const cancel = el("button", "Don't send", "cp-btn is-outline");
    cancel.type = "button";
    const actions = el("div", "", "cp-actions");
    actions.append(send, cancel);
    main.append(actions);
    cancel.addEventListener("click", () => finish({ ok: false, reason: "The visitor chose not to send it, in Lena's window. Nothing was sent." }));
    send.addEventListener("click", async () => {
      send.disabled = true;
      cancel.disabled = true;
      send.textContent = "Lena's server is checking…";
      const outcome = await view.submit(view.chit, view.args, view.proof);
      actions.remove();
      main.querySelector(".cp-checks")?.replaceWith(SendOffer.checkList(outcome.checks ?? []));
      main.querySelector("h1").textContent = outcome.ok ? "Offer sent" : "This offer was refused";
      const verdict = outcome.ok
        ? el("p", `Sent as ${outcome.offer.offerId}. Lena reviews every offer herself. This window closes in a moment.`, "cp-verdict is-ok")
        : el("p", outcome.reason, "cp-verdict is-no");
      main.append(verdict);
      setTimeout(() => finish(SendOffer.result(outcome, view.rules)), outcome.ok ? 2500 : 4000);
    });
    queueMicrotask(() => send.focus());
    return main;
  }

  static offerPanel(view) {
    const panel = el("section", "", "cp-panel");
    panel.setAttribute("aria-label", "The offer");
    panel.append(
      el("p", "The offer", "cp-label"),
      el("p", `${view.rules.brand} · ${view.rules.format} · $${view.rules.amountUsd.toLocaleString("en-US")}`),
    );
    if (view.check?.chit) {
      const who = view.check.chit.signers.length > 1
        ? `Signed by ${view.check.chit.issuer}, passed on by ${view.check.chit.signers.slice(1).join(", ")}`
        : `Signed by ${view.check.chit.issuer}`;
      panel.append(el("p", who, "cp-origin"));
    }
    return panel;
  }

  static checkList(checks = []) {
    const list = el("div", "", "cp-checks cp-reveal");
    list.setAttribute("role", "list");
    list.setAttribute("aria-label", "Checks on Lena's site");
    checks.forEach((item, index) => {
      const row = el("div", "", "cp-check");
      row.setAttribute("role", "listitem");
      row.style.setProperty("--i", String(index));
      row.append(el("span", `${item.label} · ${item.detail}`), el("span", item.ok ? "pass" : "fail", item.ok ? "is-pass" : "is-fail"));
      list.append(row);
    });
    return list;
  }
}

function el(tag, text, className = "") {
  const node = document.createElement(tag);
  node.textContent = text;
  if (className) node.className = className;
  return node;
}
