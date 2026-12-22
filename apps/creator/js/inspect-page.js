// The chit inspector: decode a pasted chit and run the eight checks in this browser.
// A chit can arrive in the link's #fragment (never sent to a server); the page then
// removes it from the address bar.

import { inspect, CHECKS } from "../lib/chit/verify.js";
import { wellKnownKeyResolver, wellKnownRevocationResolver } from "../lib/chit/resolve.js";
import { SITES, LOCAL } from "../demo/sites.js";

const resolveKey = wellKnownKeyResolver({ allowLocal: SITES === LOCAL });
const checkRevoked = wellKnownRevocationResolver({ allowLocal: SITES === LOCAL, cacheSeconds: 0 });

export class InspectPage {
  static CHECKS = CHECKS;

  static mount() {
    for (const link of document.querySelectorAll("[data-site]")) link.href = `${SITES[link.dataset.site]}/`;
    const form = document.querySelector("#inspect-form");
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      InspectPage.run();
    });
    const fromLink = new URLSearchParams(location.hash.slice(1)).get("chit");
    if (fromLink) {
      document.querySelector("#chit").value = fromLink;
      history.replaceState(null, "", location.pathname + location.search);
      InspectPage.run();
    }
  }

  /** Read the form, inspect the chit, and draw the result. */
  static async run() {
    const message = document.querySelector("#form-message");
    message.textContent = "";
    const chit = document.querySelector("#chit").value.trim();
    if (!chit) {
      message.textContent = "Paste a chit first.";
      return;
    }
    const site = document.querySelector("#site").value.trim();
    const action = document.querySelector("#action").value.trim();
    const rawArgs = document.querySelector("#args").value.trim();
    let args = {};
    if (rawArgs) {
      try {
        args = JSON.parse(rawArgs);
      } catch {
        message.textContent = "The arguments must be JSON, such as {\"amountUsd\": 600}.";
        return;
      }
    }
    if (rawArgs && !action) {
      message.textContent = "Name the action the arguments are for.";
      return;
    }
    message.textContent = "Checking…";
    const result = await inspect(chit, {
      audience: site || undefined,
      request: action ? { do: action, args } : undefined,
      resolveKey,
      checkRevoked,
    });
    message.textContent = "";
    InspectPage.render(result);
  }

  static render(result) {
    const box = document.querySelector("#result");
    box.hidden = false;
    const verdict = document.querySelector("#verdict");
    verdict.className = `cp-verdict ${result.ok ? "is-ok" : "is-no"}`;
    verdict.textContent = result.ok ? "This chit passes every check." : `Refused at ${result.failed}: ${result.reason}`;
    document.querySelector("#checked-against").textContent = result.links.length === 0
      ? ""
      : result.assumed.audience || result.assumed.request
        ? "Checked against what the chit itself names: its first named site, and its first capability at its own limits."
        : "Checked for the site and request you gave.";

    const wider = result.failed === "chain" ? Number(/link (\d+)/.exec(result.reason)?.[1]) : NaN;
    const links = document.querySelector("#links");
    links.replaceChildren(...result.links.map((link, index) => InspectPage.linkCard(link, index + 1 === wider)));

    const checks = document.querySelector("#checks");
    const rows = result.checks.map((check) => {
      const row = el("div", `cp-check${check.ok ? "" : " is-stop"}`);
      row.append(el("span", "", `${check.label} · ${check.detail}`), el("span", check.ok ? "is-pass" : "is-fail", check.ok ? "pass" : "fail"));
      return row;
    });
    // A site stops at the first failing check; show the rest as not reached.
    for (const id of InspectPage.CHECKS.slice(result.checks.length)) {
      const row = el("div", "cp-check is-skipped");
      row.append(el("span", "", `${id} · not reached`), el("span", "", "—"));
      rows.push(row);
    }
    checks.replaceChildren(...rows);
    box.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" });
  }

  static linkCard(link, isWider) {
    const card = el("li", `i-link${isWider ? " is-wider" : ""}`);
    card.append(el("b", "", link.iss));
    const list = el("dl");
    const row = (term, value) => list.append(el("dt", "", term), el("dd", "", value));
    for (const cap of link.can) {
      const limits = [
        ...Object.entries(cap.max ?? {}).map(([name, value]) => `${name} ≤ ${value.toLocaleString("en-US")}`),
        ...Object.entries(cap.in ?? {}).map(([name, values]) => `${name}: ${values.join(", ")}`),
        ...(cap.uses ? [`${cap.uses} use${cap.uses === 1 ? "" : "s"}`] : []),
      ];
      row("allows", `${cap.do}${limits.length ? ` · ${limits.join(" · ")}` : ""}`);
    }
    row("for", link.aud.join(", "));
    row("until", `${new Date(link.exp * 1000).toISOString().slice(0, 16).replace("T", " ")} UTC`);
    row("key", `${link.alg} · ${link.kid.slice(0, 10)}…`);
    if (link.holder) row("holder", `key ${link.holder.slice(0, 10)}…: only its holder can use this link`);
    if (link.note) row("note", link.note);
    card.append(list);
    return card;
  }
}

/** An element with a class and text. */
function el(tag, className = "", text = "") {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

if (typeof window !== "undefined") InspectPage.mount();
