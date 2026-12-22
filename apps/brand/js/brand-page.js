// Fernwick's brand desk page: sign a chit, hand it to the assistant as private context,
// or send an offer to Lena's desk directly with it.
//
// The chit stays in this page's memory only. The assistant's model never sees it: the
// page puts it in the engine's private context (sly_data "chit"), which the front agent
// passes to Lena's network and nowhere else, and the agent reads only its limits.

import { SITES } from "../demo/sites.js";
import { LenaDesk, el, offerRequest } from "../demo/lena-desk.js";
import { HolderKey } from "../demo/holder-key.js";
import { decode } from "../lib/chit/token.js";

const FORMAT_LABELS = { integration: "integrated mention", short: "short", dedicated: "dedicated video" };

export class BrandPage {
  static current = null; // {chit, summary}
  static engine = null;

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
        body: JSON.stringify({ ...BrandPage.readForm(form), holder: (await HolderKey.claim()).jkt }),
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
    BrandPage.renderChip(current.summary, true, current.revoked);
    BrandPage.renderHandoff();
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
    if (BrandPage.engine) {
      delete BrandPage.engine.slyData.chit;
      delete BrandPage.engine.slyData.chit_proof;
    }
    const handoff = document.querySelector("#handoff");
    if (handoff) handoff.hidden = true;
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

  static renderChip(s, signed, revoked = false) {
    const chip = document.querySelector("#chip");
    chip.classList.toggle("is-draft", !signed);
    chip.classList.toggle("is-bad", revoked);
    chip.replaceChildren(
      el("b", revoked ? `chit ${s.id.slice(0, 4)} · revoked` : signed ? `chit ${s.id.slice(0, 4)}` : "draft chit"),
      el("span", `≤ $${Number(s.maxAmountUsd).toLocaleString("en-US")}`),
      el("span", s.formats.length ? s.formats.map((f) => FORMAT_LABELS[f] ?? f).join(", ") : "no format yet"),
      el("span", `@${s.creators[0]} · ${s.uses} use`),
      el("span", `to: ${s.audience.map((o) => (o === SITES.agency ? "Hopwell, then Lena" : "Lena's desk")).join(" or ")}`),
      el("span", `till ${new Date(s.validUntil).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}`),
    );
    chip.setAttribute("aria-label", revoked ? "Revoked chit" : signed ? "Signed chit" : "Preview of the chit");
  }

  // ---- sending directly, without a model ------------------------------------------

  static async sendDirect(form) {
    const result = document.querySelector("#direct-result");
    const button = form.querySelector("button[type=submit]");
    result.replaceChildren();
    result.hidden = true;
    if (!BrandPage.current) {
      LenaDesk.showResult(result, { ok: false, reason: "Sign a chit in step 1 first." });
      return;
    }
    const data = new FormData(form);
    const args = { brand: "Fernwick Audio", format: String(data.get("format")), amountUsd: Number(data.get("amountUsd")) };
    button.disabled = true;
    button.textContent = "Waiting for Lena's window…";
    try {
      const outcome = await LenaDesk.send({ args, chit: BrandPage.current.chit, box: document.querySelector("#direct-open") });
      LenaDesk.showResult(result, outcome);
    } finally {
      button.disabled = false;
      button.textContent = "Send to Lena's desk";
    }
  }

  // ---- handing the chit to the agency -------------------------------------------------

  /** Show the hand-off link when the chit lets Hopwell pass it on. The chit travels in
   *  the link's #fragment, which the browser never sends to a server; Hopwell's page
   *  takes it out of the address at once. */
  static renderHandoff() {
    const box = document.querySelector("#handoff");
    const current = BrandPage.current;
    const show = Boolean(current?.summary.audience.includes(SITES.agency));
    box.hidden = !show;
    if (show) box.querySelector("a").href = `${SITES.agency}/#chit=${current.chit}`;
    const inspect = document.querySelector("#inspect-chit");
    inspect.hidden = !current;
    document.querySelector("#revoke-box").hidden = !current;
    const revoke = document.querySelector("#revoke");
    revoke.disabled = Boolean(current?.revoked);
    revoke.textContent = current?.revoked ? "Revoked" : "Revoke this chit";
    const note = document.querySelector("#revoke-message");
    note.dataset.first ??= note.textContent;
    if (!current?.revoked) note.textContent = note.dataset.first;
    if (current) inspect.querySelector("a").href = `${SITES.creator}/inspect#chit=${current.chit}`;
  }

  /** A proof from this page's key that it, the chit's holder, asks to revoke it. */
  static async revokeProof(chit) {
    const first = chit.split("~")[0];
    const { id } = decode(first)[0].claims;
    return HolderKey.prove(first, { audience: SITES.brand, request: { do: "chit.revoke", args: { id } } });
  }

  /** Ask Fernwick's server to revoke the current chit. The chit stays on the page, so
   *  the visitor can watch Lena's site refuse it. */
  static async revoke() {
    const current = BrandPage.current;
    if (!current) return;
    const message = document.querySelector("#revoke-message");
    const button = document.querySelector("#revoke");
    button.disabled = true;
    try {
      const response = await fetch(new URL("../api/revoke", import.meta.url), {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ chit: current.chit, proof: await BrandPage.revokeProof(current.chit) }),
      });
      const body = await response.json().catch(() => ({ ok: false, reason: `Fernwick's server answered ${response.status}.` }));
      if (!body.ok) {
        message.textContent = body.reason;
        button.disabled = false;
        return;
      }
      BrandPage.keep({ ...current, revoked: true });
      const signed = document.querySelector("#sign-message");
      signed.textContent = "Revoked by Fernwick. It is kept here only so you can watch Lena's site refuse it.";
      signed.className = "cp-verdict is-no";
      message.textContent = "Revoked. Try sending it in step 2: Lena's site now refuses it at the revocation check, and so would any copy Hopwell made.";
    } catch {
      message.textContent = "Fernwick's server could not be reached. The chit is not revoked.";
      button.disabled = false;
    }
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
    document.querySelector("#revoke").addEventListener("click", () => BrandPage.revoke());
    document.querySelector("#resign").addEventListener("click", () => {
      BrandPage.forget();
      document.querySelector("#sign-message").hidden = true;
      document.querySelector("#send").dataset.ready = "false";
      BrandPage.previewFromForm(signForm);
    });
    for (const link of document.querySelectorAll("[data-site]")) link.href = `${SITES[link.dataset.site]}/`;
    for (const link of document.querySelectorAll("[data-site-judges]")) link.href = `${SITES.creator}/judges`;
    // Arriving from Hopwell's page: tick "let Hopwell pass it on" for the visitor.
    if (new URLSearchParams(location.search).get("for") === "hopwell") signForm.elements.viaAgency.checked = true;
    if (!BrandPage.restore()) BrandPage.previewFromForm(signForm);
  }
}

