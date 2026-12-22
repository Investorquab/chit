// Send an offer to Lena's Sponsor Desk from another site's page, without an AI model:
// the same shared action the assistants use, so Lena's site opens its own window,
// checks the chit there and asks the visitor to confirm.
//
// Used by the brand and agency pages. Each page gives a box with an "Open Lena's
// window" button, because a browser opens a window only from the visitor's own click.

import { SITES } from "./sites.js";
import { HolderKey } from "./holder-key.js";

/** The request Lena's desk checks a chit and its proof against, for one offer. */
export function offerRequest(args) {
  return { do: "sponsor.offer", args: { creator: "lenatechreviews", format: args.format, amountUsd: args.amountUsd } };
}

/**
 * Sign a proof for one offer with this page's holder key, for a chit bound to it.
 *
 * :param key: Optional: another key, such as a thief's, for the demo's refusals.
 */
export async function proveOffer(chit, args, key) {
  const options = { audience: SITES.creator, request: offerRequest(args) };
  if (!key) return HolderKey.prove(chit, options);
  const { prove } = await import("../lib/chit/index.js");
  return prove(chit, { key, ...options });
}

export class LenaDesk {
  static registry = null;
  static box = null;

  /**
   * Send one offer with a chit.
   *
   * :param args: {brand, format, amountUsd}.
   * :param chit: The chit, passed as private context; Lena's window reads it.
   * :param box: The element holding the [data-open] and [data-cancel] buttons.
   * :param proof: Optional: the proof to send. By default this page's holder key signs
   *   one for this offer.
   * :return: {ok, ...result} as Lena's window reports it; never throws.
   */
  static async send({ args, chit, box, proof }) {
    LenaDesk.box = box;
    try {
      const registry = await LenaDesk.actions();
      const entry = [...registry.entries.values()].find((e) => e.name === "send_offer");
      if (!entry) return { ok: false, reason: "Lena's desk does not share send_offer with this site.", checks: [] };
      const chitProof = proof === undefined ? await proveOffer(chit, args) : proof;
      const slyData = chitProof ? { chit, chit_proof: chitProof } : { chit };
      const [receipt] = await registry.execute([{ entry, args, slyData }], async () => true, `direct-${crypto.randomUUID()}`);
      if (receipt?.status === "succeeded") return receipt.result;
      return { ok: false, reason: receipt?.error || "Nothing was sent.", checks: [] };
    } catch (error) {
      return { ok: false, reason: String(error?.message || error), checks: [] };
    }
  }

  /**
   * The prove_offer action for a page's assistant: sign a proof for one offer with this
   * page's holder key, and put it in private context (sly_data "chit_proof") next to the
   * chit, where Lena's send_offer reads it. The model never sees either.
   *
   * :param getEngine: Returns the assistant's engine, whose slyData holds the chit.
   */
  static proveAction(getEngine) {
    return {
      name: "prove_offer",
      description:
        "Sign this page's proof for one offer to Lena's desk. Call it on its own, and ask sponsor_desk only in your next step, after its result: a proof made in the same step as the sponsor_desk call does not reach Lena's site. Give the exact format id (integration, short or dedicated) and amount you will ask for: Lena's site refuses an offer whose proof was made for a different one. The proof travels on its own, like the chit; never type it. Changes nothing anywhere.",
      effect: "read",
      slyData: { reads: ["chit"], writes: ["chit_proof"] },
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["format", "amountUsd"],
        properties: {
          format: { type: "string", enum: ["integration", "short", "dedicated"], description: "The format id the offer will use." },
          amountUsd: { type: "number", minimum: 1, maximum: 100000, description: "The amount the offer will be, in US dollars." },
        },
      },
      execute: (args, context) => LenaDesk.proveForAgent(getEngine(), args, context?.slyData?.chit),
    };
  }

  static async proveForAgent(engine, args, given) {
    // Prove the chit this assistant will send: its own private context, which holds
    // Hopwell's signed copy after sign_copy, not the chit the page started with.
    const chit = (typeof given === "string" && given) ? given : engine?.slyData?.chit;
    if (typeof chit !== "string" || !chit) return { ok: false, reason: "There is no chit on this page yet, so there is nothing to prove." };
    const proof = await proveOffer(chit, args);
    if (engine) engine.slyData.chit_proof = proof;
    return {
      ok: true,
      provedFor: { format: args.format, amountUsd: args.amountUsd },
      note: "Signed with this page's holder key, valid for about five minutes. Now, in this next step, ask sponsor_desk to send exactly this offer.",
      sly_data: { chit_proof: proof },
    };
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
