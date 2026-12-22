// The brand desk page end to end, on three local origins: sign a chit with Fernwick's
// server key, then send offers directly through Lena's desk, without an AI model.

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
  await page.goto(`${LOCAL.brand}/`);
});

after(async () => {
  await browser?.close();
  await demo?.close();
});

async function send(format, amount) {
  await page.selectOption("#direct-form select[name=format]", format);
  await page.fill("#direct-amount", String(amount));
  const popupEvent = page.context().waitForEvent("page");
  await page.getByRole("button", { name: "Send to Lena's desk" }).click();
  await page.getByRole("button", { name: "Open Lena's window" }).click();
  const popup = await popupEvent;
  await popup.waitForSelector("h1.cp-title");
  return popup;
}

test("the key set is published at the standard address, with CORS", async () => {
  const response = await fetch(`http://127.0.0.1:8092/.well-known/chit-keys.json`);
  assert.equal(response.headers.get("access-control-allow-origin"), "*");
  const doc = await response.json();
  assert.equal(doc.keys.length, 1);
  assert.equal(doc.keys[0].jwk.d, undefined);
});

test("the draft chip follows the form, and the brand's ceiling is enforced on signing", async () => {
  await page.fill("input[name=amountUsd]", "1500");
  assert.match(await page.locator("#chip").textContent(), /draft chit.*≤ \$1,500/);
  await page.getByRole("button", { name: "Sign chit" }).click();
  await page.locator("#sign-message.is-no").waitFor();
  assert.match(await page.locator("#sign-message").textContent(), /caps a chit at \$1,000/);
});

test("signing gives a chit for Lena's desk, and the agent's read shows limits, never the token", async () => {
  await page.fill("input[name=amountUsd]", "800");
  await page.getByRole("button", { name: "Sign chit" }).click();
  await page.locator("#sign-message.is-ok").waitFor();
  const chip = await page.locator("#chip").textContent();
  assert.match(chip, /chit [\w-]{4}/);
  assert.match(chip, /≤ \$800/);
  const forAgent = await page.evaluate(async () => (await import("/js/brand-page.js")).BrandPage.chitForAgent());
  assert.equal(forAgent.ok, true);
  assert.equal(forAgent.maxAmountUsd, 800);
  assert.deepEqual(forAgent.formats, ["integration"]);
  const longest = Math.max(...Object.values(forAgent).map((v) => JSON.stringify(v).length));
  assert.ok(longest < 120, "no token, only plain fields and a link");
});

test("a reload, such as saving the assistant's settings, keeps the signed chit for this tab", async () => {
  const before = await page.locator("#chip b").textContent();
  await page.reload();
  await page.locator("#send[data-ready=true]").waitFor();
  assert.equal(await page.locator("#chip b").textContent(), before);
  const forAgent = await page.evaluate(async () => (await import("/js/brand-page.js")).BrandPage.chitForAgent());
  assert.equal(forAgent.ok, true);
});

test("over the limit: Lena's window refuses it, and the brand page shows her checks", async () => {
  const popup = await send("integration", 2000);
  assert.equal(await popup.locator("h1").textContent(), "This offer was refused");
  await popup.getByRole("button", { name: "Close this window" }).click();
  await page.locator("#direct-result .cp-verdict.is-no").waitFor();
  assert.match(await page.locator("#direct-result").textContent(), /2,000 is more than the 800/);
  assert.match(await page.locator("#direct-result .cp-label").textContent(), /Checked on 127\.0\.0\.1:8091/);
});

test("a format the chit does not list is refused too", async () => {
  const popup = await send("dedicated", 500);
  await popup.getByRole("button", { name: "Close this window" }).click();
  await page.locator("#direct-result .cp-verdict.is-no").waitFor();
  assert.match(await page.locator("#direct-result").textContent(), /format "dedicated" is not one this chit allows/);
});

test("within the limit: confirmed in Lena's window, saved, and shown on the brand page", async () => {
  const popup = await send("integration", 720);
  await popup.getByRole("button", { name: "Send the offer to Lena" }).click();
  await page.locator("#direct-result .cp-verdict.is-ok").waitFor({ timeout: 15000 });
  assert.match(await page.locator("#direct-result").textContent(), /Sent as SD-0001/);
  const inbox = await (await fetch("http://127.0.0.1:8091/api/offers")).json();
  assert.equal(inbox.offers[0].signedBy, LOCAL.brand);
  assert.equal(inbox.offers[0].note, "Spring headphone launch");
});

test("the one use is spent: a second offer with the same chit is refused by Lena's server", async () => {
  const popup = await send("integration", 700);
  await popup.getByRole("button", { name: "Send the offer to Lena" }).click();
  await page.locator("#direct-result .cp-verdict.is-no").waitFor({ timeout: 15000 });
  assert.match(await page.locator("#direct-result").textContent(), /used once already/);
});

test("revoking: Fernwick lists the chit, and Lena's window and server both refuse it at revocation", async () => {
  // A fresh chit, so this does not depend on the use spent above.
  await page.getByRole("button", { name: "Start over" }).click();
  await page.getByRole("button", { name: "Sign chit" }).click();
  await page.locator("#revoke-box").waitFor();
  const before = await (await fetch("http://127.0.0.1:8092/.well-known/chit-revoked.json")).json();
  await page.getByRole("button", { name: "Revoke this chit" }).click();
  await page.getByRole("button", { name: "Revoked" }).waitFor();
  const list = await fetch("http://127.0.0.1:8092/.well-known/chit-revoked.json");
  assert.equal(list.headers.get("access-control-allow-origin"), "*");
  const after = await list.json();
  assert.equal(after.revoked.length, before.revoked.length + 1);

  const popup = await send("integration", 720);
  assert.equal(await popup.locator("h1").textContent(), "This offer was refused");
  assert.match(await popup.locator("body").textContent(), /revoked link 1/);
  await popup.getByRole("button", { name: "Close this window" }).click();
  await page.locator("#direct-result .cp-verdict.is-no").waitFor();

  // Lena's server refuses it too, even when her window is skipped.
  const chit = await page.evaluate(() => JSON.parse(sessionStorage.getItem("fernwick-chit")).chit);
  const offer = { brand: "Fernwick Audio", format: "integration", amountUsd: 720 };
  const proof = await page.evaluate(async ([token, args]) => (await import("/demo/lena-desk.js")).proveOffer(token, args), [chit, offer]);
  const response = await fetch("http://127.0.0.1:8091/api/offers", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ chit, proof, offer }) });
  const sent = { status: response.status, body: await response.json() };
  assert.equal(sent.status, 403, JSON.stringify(sent.body));
  assert.equal(sent.body.failed, "revocation");
});

test("only Fernwick's own chits can be revoked there", async () => {
  const response = await fetch("http://127.0.0.1:8092/api/revoke", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ chit: "abc.def.ghi" }) });
  assert.equal(response.status, 400);
  const empty = await fetch("http://127.0.0.1:8092/api/revoke", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
  assert.equal(empty.status, 400);
});
