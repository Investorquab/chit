// Fernwick's brand desk page: sign a chit, hand it to the assistant as private context,
// or send an offer to Lena's desk directly with it.
//
// The chit stays in this page's memory only. The assistant's model never sees it: the
// page puts it in the engine's private context (sly_data "chit"), which the front agent
// passes to Lena's network and nowhere else, and the agent reads only its limits.

import { SITES } from "../demo/sites.js";

const FORMAT_LABELS = { integration: "integrated mention", short: "short", dedicated: "dedicated video" };

export class BrandPage {
  static current = null; // {chit, summary}
  static engine = null;
  static remote = null; // Lena's shared actions, for sending directly

  // ---- state shared with the assistant --------------------------------------------

  /** What the agent may know about the chit: its limits and Lena's link, not the token. */
  static chitForAgent() {
    if (!BrandPage.current) {
      return { ok: false, reason: "No chit is signed yet. The visitor signs one in step 1 on this page first." };
    }
    const s = BrandPage.current.summary;
    return {
      ok: true,
      maxAmountUsd: s.maxAmountUsd,
      formats: s.formats,
      creator: s.creators[0],
      uses: s.uses,
      validUntil: s.validUntil,
      note: s.note,
      canPassToAgency: s.audience.includes(SITES.agency),
      lenasDesk: `${SITES.creator}/`,
    };
  }

  /** Give the chit to the assistant's engine, and again after each new chat. */
  static attachEngine(engine) {
    if (!engine) return;
    BrandPage.engine = engine;
    const reset = engine.resetHistory.bind(engine);
    engine.resetHistory = () => {
      reset();
      BrandPage.giveToEngine();
    };
    BrandPage.giveToEngine();
  }

  static giveToEngine() {
    if (BrandPage.engine && BrandPage.current) BrandPage.engine.slyData.chit = BrandPage.current.chit;
  }

  // ---- signing ------------------------------------------------------------------------

  static readForm(form) {
    const data = new FormData(form);
    return {
      amountUsd: Number(data.get("amountUsd")),
      formats: data.getAll("formats"),
      days: Number(data.get("days")),
      note: String(data.get("note") || ""),
      viaAgency: data.get("viaAgency") === "on",
    };
  }

  static async sign(form) {
    const button = form.querySelector("button[type=submit]");
    const message = document.querySelector("#sign-message");
    button.disabled = true;
    message.hidden = true;
    try {
      const response = await fetch(new URL("../api/chits", import.meta.url), {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(BrandPage.readForm(form)),
      });
      const body = await response.json().catch(() => ({ ok: false, reason: `Fernwick's server answered ${response.status}.` }));
      if (!body.ok) {
        message.textContent = body.reason;
        message.className = "cp-verdict is-no";
        message.hidden = false;
        return;
      }
      BrandPage.keep({ chit: body.chit, summary: body.summary });
      message.textContent = "Signed by Fernwick's key. Your assistant can now use it, and so can the form in step 2.";
      message.className = "cp-verdict is-ok";
      message.hidden = false;
    } catch {
      message.textContent = "Fernwick's server could not be reached. No chit was signed.";
      message.className = "cp-verdict is-no";
      message.hidden = false;
    } finally {
      button.disabled = false;
    }
  }

  // ---- keeping the chit for this tab ------------------------------------------------

  static STORE = "fernwick-chit";

  /** Use a signed chit, and keep it for this tab only, so a reload (such as saving the
   *  assistant's settings) does not lose it. Closing the tab forgets it. */
  static keep(current) {
    BrandPage.current = current;
    try {
      sessionStorage.setItem(BrandPage.STORE, JSON.stringify(current));
    } catch {
      // Storage may be off; the chit still works until the page reloads.
    }
    BrandPage.giveToEngine();
    BrandPage.renderChip(current.summary, true);
    document.querySelector("#send").dataset.ready = "true";
  }

  static restore() {
    try {
      const saved = JSON.parse(sessionStorage.getItem(BrandPage.STORE) || "null");
      if (saved?.chit && Date.parse(saved.summary?.validUntil) > Date.now()) {
        BrandPage.keep(saved);
        return true;
      }
    } catch {
      // A damaged entry is ignored.
    }
    BrandPage.forget();
    return false;
  }

  static forget() {
    BrandPage.current = null;
    try {
      sessionStorage.removeItem(BrandPage.STORE);
    } catch {
      // Nothing kept.
    }
    if (BrandPage.engine) delete BrandPage.engine.slyData.chit;
  }

  // ---- the chit chip ----------------------------------------------------------------

  static previewFromForm(form) {
    const ask = BrandPage.readForm(form);
    const until = new Date(Date.now() + (ask.days || 1) * 86400000);
    BrandPage.renderChip({
      id: "",
      maxAmountUsd: ask.amountUsd || 0,
      formats: ask.formats,
      creators: ["lenatechreviews"],
      uses: 1,
      validUntil: until.toISOString(),
      audience: ask.viaAgency ? [SITES.creator, SITES.agency] : [SITES.creator],
      note: ask.note,
    }, false);
  }

  static renderChip(s, signed) {
    const chip = document.querySelector("#chip");
    chip.classList.toggle("is-draft", !signed);
    chip.replaceChildren(
      el("b", signed ? `chit ${s.id.slice(0, 4)}` : "draft chit"),
      el("span", `≤ $${Number(s.maxAmountUsd).toLocaleString("en-US")}`),
      el("span", s.formats.length ? s.formats.map((f) => FORMAT_LABELS[f] ?? f).join(", ") : "no format yet"),
      el("span", `@${s.creators[0]} · ${s.uses} use`),
      el("span", `to: ${s.audience.map((o) => (o === SITES.agency ? "Hopwell, then Lena" : "Lena's desk")).join(" or ")}`),
      el("span", `till ${new Date(s.validUntil).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}`),
    );
    chip.setAttribute("aria-label", signed ? "Signed chit" : "Preview of the chit");
  }

  // ---- sending directly, without a model ------------------------------------------

  static async lenasActions() {
    if (BrandPage.remote) return BrandPage.remote;
    // A second copy of the bridge client, by its own URL, so its window prompt is this
    // form's button and the chat's prompt stays the chat's.
    const [{ ActionRegistry }, { registerRemoteActions, setActionWindowPrompt }] = await Promise.all([
      import("../runtime/actions.js"),
      import("../runtime/action-transport.js?direct-send"),
    ]);
    setActionWindowPrompt(BrandPage.windowPrompt);
    const registry = new ActionRegistry();
    const manifest = await (await fetch(`${SITES.creator}/agent-manifest.json`)).json();
    await registerRemoteActions(registry, { base: SITES.creator, network: manifest.networks[0].name }, manifest);
    BrandPage.remote = registry;
    return registry;
  }

  /** Ask the visitor to open Lena's window, next to the form, in their own click. */
  static windowPrompt({ url, origin, signal }) {
    return new Promise((resolve, reject) => {
      const box = document.querySelector("#direct-open");
      const open = box.querySelector("button[data-open]");
      const cancel = box.querySelector("button[data-cancel]");
      box.querySelector("[data-host]").textContent = new URL(origin).host;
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
          box.querySelector("[data-note]").textContent = "Allow pop-ups for this page, then try again.";
          return;
        }
        done();
        resolve(popup);
      };
    });
  }

  static async sendDirect(form) {
    const result = document.querySelector("#direct-result");
    const button = form.querySelector("button[type=submit]");
    result.replaceChildren();
    result.hidden = true;
    if (!BrandPage.current) {
      BrandPage.showResult(result, { ok: false, reason: "Sign a chit in step 1 first." }, []);
      return;
    }
    const data = new FormData(form);
    const args = { brand: "Fernwick Audio", format: String(data.get("format")), amountUsd: Number(data.get("amountUsd")) };
    button.disabled = true;
    button.textContent = "Waiting for Lena's window…";
    try {
      const registry = await BrandPage.lenasActions();
      const entry = [...registry.entries.values()].find((e) => e.name === "send_offer");
      if (!entry) throw new Error("Lena's desk does not share send_offer with this site.");
      const receipts = await registry.execute(
        [{ entry, args, slyData: { chit: BrandPage.current.chit } }],
        async () => true,
        `direct-${crypto.randomUUID()}`,
      );
      const receipt = receipts?.[0];
      if (receipt?.status === "succeeded") BrandPage.showResult(result, receipt.result, receipt.result.checks ?? []);
      else BrandPage.showResult(result, { ok: false, reason: receipt?.error || "Nothing was sent." }, []);
    } catch (error) {
      BrandPage.showResult(result, { ok: false, reason: String(error.message || error) }, []);
    } finally {
      button.disabled = false;
      button.textContent = "Send to Lena's desk";
    }
  }

  static showResult(box, outcome, checks) {
    const list = el("div", "", "cp-checks cp-reveal");
    list.setAttribute("role", "list");
    checks.forEach((line, index) => {
      const match = line.match(/^([^:]+): (pass|fail), (.*)$/);
      const row = el("div", "", "cp-check");
      row.setAttribute("role", "listitem");
      row.style.setProperty("--i", String(index));
      if (match) row.append(el("span", `${match[1]} · ${match[3]}`), el("span", match[2], match[2] === "pass" ? "is-pass" : "is-fail"));
      else row.append(el("span", line));
      list.append(row);
    });
    const verdict = outcome.ok
      ? el("p", `Sent as ${outcome.offerId}. ${outcome.summary}`, "cp-verdict is-ok")
      : el("p", outcome.reason, "cp-verdict is-no");
    const label = el("p", `Checked on ${new URL(SITES.creator).host}, in Lena's code`, "cp-label");
    box.replaceChildren(...(checks.length ? [label, list] : []), verdict);
    box.hidden = false;
  }

  // ---- wiring -----------------------------------------------------------------------

  static mount() {
    const signForm = document.querySelector("#sign-form");
    signForm.addEventListener("input", () => {
      if (!BrandPage.current) BrandPage.previewFromForm(signForm);
    });
    signForm.addEventListener("submit", (event) => {
      event.preventDefault();
      BrandPage.sign(signForm);
    });
    const direct = document.querySelector("#direct-form");
    direct.addEventListener("submit", (event) => {
      event.preventDefault();
      BrandPage.sendDirect(direct);
    });
    document.querySelector("#resign").addEventListener("click", () => {
      BrandPage.forget();
      document.querySelector("#sign-message").hidden = true;
      document.querySelector("#send").dataset.ready = "false";
      BrandPage.previewFromForm(signForm);
    });
    for (const link of document.querySelectorAll("[data-site=creator]")) link.href = `${SITES.creator}/`;
    if (!BrandPage.restore()) BrandPage.previewFromForm(signForm);
  }
}

function el(tag, text, className = "") {
  const node = document.createElement(tag);
  node.textContent = text;
  if (className) node.className = className;
  return node;
}
