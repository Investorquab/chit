// The judges' page: the crossing animation, links to the three live sites, and a live
// check that each site answers and publishes its keys.

import { SITES } from "../demo/sites.js";

// ---- the crossing ------------------------------------------------------------------

// Each scene: where the token is, what it says, and the caption read out.
const SCENES = [
  { at: "brand", title: "chit", limit: "≤ $800", state: "", caption: "Fernwick signs a chit: at most $800, one integrated mention, for Lena, valid three days." },
  { at: "agency", title: "Hopwell's copy", limit: "≤ $600", state: "is-narrow", caption: "Hopwell passes on a narrower copy, $600, signed with its own key. It may only make the chit smaller." },
  { at: "gate", title: "Hopwell's copy", limit: "≤ $600", state: "is-narrow", caption: "Lena's desk checks every link in its own code: signature, chain, audience, time, limits, one use." },
  { at: "creator", title: "Hopwell's copy", limit: "≤ $600", state: "is-ok", verdict: "Accepted", caption: "Every check passes. The $600 offer lands in Lena's inbox, signed Fernwick → Hopwell." },
  { at: "agency", title: "Hopwell's copy", limit: "≤ $2,000", state: "is-wide", caption: "Now Hopwell cheats: it signs a copy that allows $2,000." },
  { at: "gate", title: "Hopwell's copy", limit: "≤ $2,000", state: "is-wide", caption: "Lena's desk checks the chain: link 2 allows more than the link before." },
  { at: "stopped", title: "Hopwell's copy", limit: "≤ $2,000", state: "is-refused", verdict: "Refused at chain", caption: "Refused at chain: amountUsd 2,000 is more than 800. Nothing is sent, whatever the agent was told." },
];
const SCENE_MS = 2600;

export class Crossing {
  constructor(root, caption, button) {
    this.root = root;
    this.caption = caption;
    this.button = button;
    this.index = 0;
    this.timer = null;
    this.paused = matchMedia("(prefers-reduced-motion: reduce)").matches;
    button.addEventListener("click", () => this.toggle());
    this.show(0);
    if (this.paused) this.button.textContent = "Play";
    else this.play();
  }

  show(index) {
    const scene = SCENES[index];
    this.index = index;
    this.root.dataset.scene = String(index);
    this.root.dataset.at = scene.at;
    const token = this.root.querySelector(".token");
    token.className = `token ${scene.state}`;
    token.querySelector("[data-token-title]").textContent = scene.title;
    token.querySelector("[data-token-limit]").textContent = scene.limit;
    const verdict = this.root.querySelector(".verdict-pop");
    verdict.textContent = scene.verdict ?? "";
    verdict.className = `verdict-pop ${scene.verdict ? (scene.state === "is-ok" ? "is-ok" : "is-no") : ""}`;
    this.caption.textContent = scene.caption;
  }

  play() {
    this.paused = false;
    this.button.textContent = "Pause";
    this.button.setAttribute("aria-pressed", "false");
    clearInterval(this.timer);
    this.timer = setInterval(() => this.show((this.index + 1) % SCENES.length), SCENE_MS);
  }

  pause() {
    this.paused = true;
    clearInterval(this.timer);
    this.button.textContent = "Play";
    this.button.setAttribute("aria-pressed", "true");
  }

  toggle() {
    if (this.paused) this.play();
    else this.pause();
  }
}

// ---- the three sites, live ---------------------------------------------------------

/** Ask a site for its agent manifest and, for a site that signs, its chit keys. */
export async function siteStatus(origin, { signs = true } = {}) {
  const get = async (path) => {
    const response = await fetch(`${origin}${path}`, { cache: "no-store" });
    if (!response.ok) throw new Error(String(response.status));
    return response.json();
  };
  const [manifest, keys] = await Promise.allSettled([get("/agent-manifest.json"), signs ? get("/.well-known/chit-keys.json") : Promise.resolve({ keys: [] })]);
  return {
    agentic: manifest.status === "fulfilled" && Array.isArray(manifest.value.networks),
    keys: keys.status === "fulfilled" ? keys.value.keys ?? [] : null,
  };
}

async function renderLive() {
  await Promise.all(["brand", "agency", "creator"].map(async (name) => {
    const row = document.querySelector(`[data-live="${name}"]`);
    row.querySelector(".host").textContent = new URL(SITES[name]).host;
    const state = row.querySelector(".state");
    try {
      // Lena's desk checks chits and signs none, so it publishes no key set.
      const status = await siteStatus(SITES[name], { signs: name !== "creator" });
      const parts = [];
      if (status.agentic) parts.push("agent manifest");
      if (status.keys?.length) parts.push(`signing key ${status.keys[0].alg} ${status.keys[0].kid.slice(0, 8)}…`);
      else if (name === "creator") parts.push("checks chits, signs none");
      else parts.push("no signing key yet");
      state.textContent = parts.join(" · ");
      const up = name === "creator" ? status.agentic : Boolean(status.keys?.length) && (name === "agency" || status.agentic);
      row.classList.add(up ? "is-up" : "is-partial");
    } catch {
      state.textContent = "not answering";
      row.classList.add("is-down");
    }
  }));
}

// ---- wiring ------------------------------------------------------------------------

for (const link of document.querySelectorAll("[data-site]")) link.href = `${SITES[link.dataset.site]}${link.dataset.path ?? "/"}`;
export const crossing = new Crossing(document.querySelector("#crossing"), document.querySelector("#crossing-caption"), document.querySelector("#crossing-pause"));
renderLive();
