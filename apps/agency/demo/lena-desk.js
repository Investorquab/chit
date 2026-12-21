// Send an offer to Lena's Sponsor Desk from another site's page, without an AI model:
// the same shared action the assistants use, so Lena's site opens its own window,
// checks the chit there and asks the visitor to confirm.
//
// Used by the brand and agency pages. Each page gives a box with an "Open Lena's
// window" button, because a browser opens a window only from the visitor's own click.

import { SITES } from "./sites.js";

export class LenaDesk {
  static registry = null;
  static box = null;

  /**
   * Send one offer with a chit.
   *
   * :param args: {brand, format, amountUsd}.
   * :param chit: The chit, passed as private context; Lena's window reads it.
   * :param box: The element holding the [data-open] and [data-cancel] buttons.
   * :return: {ok, ...result} as Lena's window reports it; never throws.
   */
  static async send({ args, chit, box }) {
    LenaDesk.box = box;
    try {
      const registry = await LenaDesk.actions();
      const entry = [...registry.entries.values()].find((e) => e.name === "send_offer");
      if (!entry) return { ok: false, reason: "Lena's desk does not share send_offer with this site.", checks: [] };
      const [receipt] = await registry.execute([{ entry, args, slyData: { chit } }], async () => true, `direct-${crypto.randomUUID()}`);
      if (receipt?.status === "succeeded") return receipt.result;
      return { ok: false, reason: receipt?.error || "Nothing was sent.", checks: [] };
    } catch (error) {
      return { ok: false, reason: String(error?.message || error), checks: [] };
    }
  }

  static async actions() {
    if (LenaDesk.registry) return LenaDesk.registry;
    // A copy of the bridge client by its own URL, so its window prompt is this page's
    // button, and an assistant's chat on the same page keeps its own prompt.
    const [{ ActionRegistry }, { registerRemoteActions, setActionWindowPrompt }] = await Promise.all([
      import("../runtime/actions.js"),
      import("../runtime/action-transport.js?direct-send"),
    ]);
    setActionWindowPrompt(LenaDesk.windowPrompt);
    const registry = new ActionRegistry();
    const manifest = await (await fetch(`${SITES.creator}/agent-manifest.json`)).json();
    await registerRemoteActions(registry, { base: SITES.creator, network: manifest.networks[0].name }, manifest);
    LenaDesk.registry = registry;
    return registry;
  }

  /** Ask the visitor to open Lena's window, with the page's own button. */
  static windowPrompt({ url, origin, signal }) {
    return new Promise((resolve, reject) => {
      const box = LenaDesk.box;
      const open = box.querySelector("[data-open]");
      const cancel = box.querySelector("[data-cancel]");
      const host = box.querySelector("[data-host]");
      if (host) host.textContent = new URL(origin).host;
      box.hidden = false;
      open.focus();
      const done = () => {
        box.hidden = true;
        open.onclick = null;
        cancel.onclick = null;
      };
      const stop = () => {
        done();
        reject(new Error("You did not open Lena's window, so nothing was sent."));
      };
      signal?.addEventListener("abort", stop, { once: true });
      cancel.onclick = stop;
      open.onclick = () => {
        const popup = window.open(url, "_blank", "popup,width=720,height=760");
        if (!popup) {
          const note = box.querySelector("[data-note]");
          if (note) note.textContent = "Allow pop-ups for this page, then try again.";
          return;
        }
        done();
        resolve(popup);
      };
    });
  }

  /**
   * Show Lena's checks and the verdict in box, with the check that refused marked.
   *
   * :param outcome: What send() returned.
   */
  static showResult(box, outcome) {
    const checks = outcome.checks ?? [];
    const list = el("div", "", "cp-checks cp-reveal");
    list.setAttribute("role", "list");
    checks.forEach((line, index) => {
      const match = line.match(/^([^:]+): (pass|fail), (.*)$/);
      const row = el("div", "", "cp-check");
      row.setAttribute("role", "listitem");
      row.style.setProperty("--i", String(index));
      if (match) {
        row.dataset.check = match[1];
        if (match[2] === "fail") row.classList.add("is-stop");
        row.append(el("span", `${match[1]} · ${match[3]}`), el("span", match[2], match[2] === "pass" ? "is-pass" : "is-fail"));
      } else {
        row.append(el("span", line));
      }
      list.append(row);
    });
    const verdict = outcome.ok
      ? el("p", `Sent as ${outcome.offerId}. ${outcome.summary}`, "cp-verdict is-ok")
      : el("p", outcome.reason, "cp-verdict is-no");
    const label = el("p", `Checked on ${new URL(SITES.creator).host}, in Lena's code`, "cp-label");
    box.replaceChildren(...(checks.length ? [label, list] : []), verdict);
    box.hidden = false;
  }
}

export function el(tag, text, className = "") {
  const node = document.createElement(tag);
  node.textContent = text;
  if (className) node.className = className;
  return node;
}
