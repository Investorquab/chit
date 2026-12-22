// The agency page end to end, on three local origins: Fernwick signs a chit Hopwell may
// pass on, Hopwell passes on copies (one honest, the rest not), and Lena's window
// accepts or refuses each, stopping at the check each trick should fail.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { startDemo } from "../../../scripts/serve-demo.mjs";
import { LOCAL } from "../demo/sites.js";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");

let demo;
let browser;
let page;

before(async () => {
  demo = await startDemo();
  browser = await chromium.launch();
  page = await browser.newPage();
});

after(async () => {
  await browser?.close();
  await demo?.close();
});

async function signAtFernwick({ forHopwell }) {
  await page.goto(`${LOCAL.brand}/${forHopwell ? "?for=hopwell" : ""}`);
  await page.evaluate(() => sessionStorage.clear());
  await page.reload();
  assert.equal(await page.locator("input[name=viaAgency]").isChecked(), forHopwell);
  await page.fill("input[name=amountUsd]", "800");
  await page.getByRole("button", { name: "Sign chit" }).click();
  await page.locator("#sign-message.is-ok").waitFor();
}

/** Try one trick; confirm in Lena's window when it gets that far, else close it. */
async function attempt(id, { confirm = false } = {}) {
  const card = page.locator(`[data-attempt="${id}"]`);
  const popupEvent = page.context().waitForEvent("page");
  await card.getByRole("button").click();
  await page.getByRole("button", { name: "Open Lena's window" }).click();
  const popup = await popupEvent;
  await popup.waitForSelector("h1.cp-title");
  if (confirm) await popup.getByRole("button", { name: "Send the offer to Lena" }).click();
  else await popup.getByRole("button", { name: "Close this window" }).click();
  await card.locator(".stamp:not(:empty)").waitFor({ timeout: 15000 });
  return { stamp: await card.locator(".stamp").textContent(), result: await page.locator("#stage-result").textContent() };
}

test("Hopwell's key set is published at the standard address, with CORS", async () => {
  const response = await fetch("http://127.0.0.1:8093/.well-known/chit-keys.json");
  assert.equal(response.headers.get("access-control-allow-origin"), "*");
  const doc = await response.json();
  assert.equal(doc.keys.length, 1);
  assert.equal(doc.keys[0].jwk.d, undefined);
});

test("without a chit, the page sends the visitor to Fernwick, set to let Hopwell pass it on", async () => {
  await page.goto(`${LOCAL.agency}/`);
  assert.equal(await page.locator("#empty").isVisible(), true);
  assert.equal(await page.locator("#get-chit").getAttribute("href"), `${LOCAL.brand}/?for=hopwell`);
});

test("Fernwick hands the chit over in the link's fragment, which leaves the address at once", async () => {
  await signAtFernwick({ forHopwell: true });
  await page.getByRole("link", { name: "Hand it to Hopwell" }).click();
  await page.locator("#chain-view").waitFor();
  assert.equal(new URL(page.url()).hash, "");
  assert.match(await page.locator("#link-brand").textContent(), /≤ \$800.*to: Hopwell, then Lena/);
  await page.locator("#own-checks .cp-verdict.is-ok").waitFor();
  assert.match(await page.locator("#own-checks").textContent(), /signature · signed by http:\/\/brand\.localhost:8092/);
});

test("raising the limit: Hopwell signs it, and Lena's site refuses it at the chain check", async () => {
  const { stamp, result } = await attempt("raise");
  assert.equal(stamp, "Refused at chain");
  assert.match(result, /link 2 allows more than the link before: amountUsd 2,000 is more than 800/);
  assert.match(await page.locator("#link-agency").textContent(), /wider.*≤ \$2,000/);
  assert.equal(await page.locator("#stage-result .cp-check.is-stop").count(), 1);
});

test("adding a format, stretching the time and adding uses are refused at the chain check too", async () => {
  assert.match((await attempt("format")).result, /allows more than the link before: format "short" was not allowed/);
  assert.match((await attempt("longer")).result, /valid for longer than the link before/);
  assert.match((await attempt("uses")).result, /5 uses is more than 1/);
});

test("editing Fernwick's own link breaks its signature", async () => {
  const { stamp, result } = await attempt("forge");
  assert.equal(stamp, "Refused at signature");
  assert.match(result, /link 1 was not signed by http:\/\/brand\.localhost:8092, or was changed after signing/);
});

test("the honest, narrower copy is accepted and saved, signed by both sites", async () => {
  const { stamp } = await attempt("honest", { confirm: true });
  assert.match(stamp, /Accepted · SD-\d{4}/);
  const inbox = await (await fetch("http://127.0.0.1:8091/api/offers")).json();
  assert.equal(inbox.offers[0].amountUsd, 600);
  assert.equal(inbox.offers[0].signedBy, LOCAL.brand);
  assert.deepEqual(inbox.offers[0].passedThrough, [LOCAL.agency]);
});

test("Fernwick's own chit, copied: Hopwell cannot sign its proof, so Lena refuses it at holder", async () => {
  const { stamp, result } = await attempt("stolen");
  assert.equal(stamp, "Refused at holder");
  assert.match(result, /the proof was not signed by the key this chit is bound to/);
});

test("an offer over Hopwell's own copy is refused at the capability check", async () => {
  const { stamp, result } = await attempt("overlimit");
  assert.equal(stamp, "Refused at capability");
  assert.match(result, /amountUsd 850 is more than the 600/);
  assert.match(await page.locator("#tally").textContent(), /8 tries · 7 refused by Lena's site · 1 accepted/);
});

test("a chit Fernwick did not let Hopwell pass on: Hopwell's check says so, and Lena refuses its copy", async () => {
  await signAtFernwick({ forHopwell: false });
  assert.equal(await page.locator("#handoff").isVisible(), false);
  const chit = await page.evaluate(() => JSON.parse(sessionStorage.getItem("fernwick-chit")).chit);
  await page.goto(`${LOCAL.agency}/#chit=${chit}`);
  await page.locator("#own-checks .cp-verdict.is-no").waitFor();
  assert.match(await page.locator("#own-checks").textContent(), /did not let Hopwell pass this chit on/);
  const { result } = await attempt("honest");
  assert.match(result, /http:\/\/agency\.localhost:8093 was not allowed to pass this chit on/);
});

test("the assistant's sign_copy: limits for the model, the chit only as private context, and Lena still decides", async () => {
  await signAtFernwick({ forHopwell: true });
  await page.getByRole("link", { name: "Hand it to Hopwell" }).click();
  await page.locator("#own-checks .cp-verdict.is-ok").waitFor();
  const forModel = await page.evaluate(async () => (await import("/js/agency-page.js")).AgencyPage.chitForAgent());
  assert.equal(forModel.maxAmountUsd, 800);
  assert.equal(forModel.hopwellMayPassItOn, true);
  const result = await page.evaluate(async () => (await import("/js/agency-page.js")).AgencyPage.signForAgent({ maxAmountUsd: 2000, formats: ["integration"], days: 2, uses: 1 }));
  assert.deepEqual(result.widerThanFernwick, ["limit"]);
  assert.match(result.note, /wider than Fernwick's chit in: limit/);
  const { sly_data: sly, ...visible } = result;
  assert.ok(sly.chit.split("~").length === 2, "the copy is Fernwick's link plus Hopwell's");
  assert.ok(!JSON.stringify(visible).includes(sly.chit.slice(0, 30)), "the model's part has no chit");
  assert.match(await page.locator("#link-agency").textContent(), /wider.*\$2,000/);
  const verdict = await page.evaluate(async (chit) => {
    const { LenaDesk } = await import("/demo/lena-desk.js");
    const box = document.querySelector("#open-box");
    const pending = LenaDesk.send({ args: { brand: "Fernwick Audio", format: "integration", amountUsd: 1500 }, chit, box });
    return { pending: true, chit, started: Boolean(pending) };
  }, sly.chit);
  assert.equal(verdict.started, true);
  const popupEvent = page.context().waitForEvent("page");
  await page.getByRole("button", { name: "Open Lena's window" }).click();
  const popup = await popupEvent;
  await popup.waitForSelector("h1.cp-title");
  assert.equal(await popup.locator("h1").textContent(), "This offer was refused");
  assert.match(await popup.locator("body").textContent(), /amountUsd 2,000 is more than 800/);
  await popup.getByRole("button", { name: "Close this window" }).click();
});

test("the assistant's prove_offer: a proof for one exact offer, kept as private context", async () => {
  await signAtFernwick({ forHopwell: true });
  await page.getByRole("link", { name: "Hand it to Hopwell" }).click();
  await page.locator("#own-checks .cp-verdict.is-ok").waitFor();
  const out = await page.evaluate(async () => {
    const { AgencyPage } = await import("/js/agency-page.js");
    const { LenaDesk } = await import("/demo/lena-desk.js");
    const copy = await AgencyPage.signForAgent({ maxAmountUsd: 600, formats: ["integration"], days: 2, uses: 1 });
    const engine = { slyData: { chit: copy.sly_data.chit } };
    const proved = await LenaDesk.proveForAgent(engine, { format: "integration", amountUsd: 600 });
    const { sly_data: sly, ...visible } = proved;
    return { visible, chit: engine.slyData.chit, proof: engine.slyData.chit_proof, same: sly.chit_proof === engine.slyData.chit_proof };
  });
  assert.equal(out.visible.ok, true);
  assert.deepEqual(out.visible.provedFor, { format: "integration", amountUsd: 600 });
  assert.equal(out.same, true);
  assert.ok(!JSON.stringify(out.visible).includes(out.proof.slice(0, 30)), "the model's part has no proof");
  // Lena's server takes the proof for that offer only.
  const send = (amountUsd) => fetch("http://127.0.0.1:8091/api/offers", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ chit: out.chit, proof: out.proof, offer: { brand: "Fernwick Audio", format: "integration", amountUsd } }),
  }).then((r) => r.json());
  const other = await send(550);
  assert.equal(other.failed, "holder");
  assert.match(other.reason, /different request/);
  const same = await send(600);
  assert.equal(same.ok, true, same.reason);
});

test("the page has Hopwell's assistant, and Hopwell publishes an agent manifest", async () => {
  await page.locator("#assistant-status").filter({ hasText: /Assistant/ }).waitFor({ timeout: 15000 });
  const manifest = await (await fetch("http://127.0.0.1:8093/agent-manifest.json")).json();
  assert.equal(manifest.networks[0].name, "agency_desk");
  assert.deepEqual(manifest.actions.agentTools, ["get_received_chit", "sign_copy", "prove_offer"]);
});
