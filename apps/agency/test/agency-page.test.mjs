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

test("an offer over Hopwell's own copy is refused at the capability check", async () => {
  const { stamp, result } = await attempt("overlimit");
  assert.equal(stamp, "Refused at capability");
  assert.match(result, /amountUsd 850 is more than the 600/);
  assert.match(await page.locator("#tally").textContent(), /7 tries · 6 refused by Lena's site · 1 accepted/);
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
