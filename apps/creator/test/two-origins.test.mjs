// Spike S5: a chit crosses from one origin to another in a real browser.
//
// A caller page on the brand's local origin loads Lena's desk the way a partner's
// runtime does (catalog through the hidden bridge frame), then runs send_offer with the
// chit as private context. Lena's window, on Lena's origin, checks the chit and asks the
// visitor; Lena's server checks it again and counts its one use.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { generateSigningKey, keySetDocument, issue, narrow } from "../lib/chit/index.js";
import { startDemo } from "../../../scripts/serve-demo.mjs";
import { LOCAL } from "../demo/sites.js";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");

const NOW = Math.floor(Date.now() / 1000);
const CAP = { do: "sponsor.offer", max: { amountUsd: 800 }, in: { format: ["integration"], creator: ["lenatechreviews"] }, uses: 1 };

const CALLER_PAGE = `<!doctype html><meta charset="utf-8"><title>caller</title><body>
<script type="module">
  import { ActionRegistry } from "/runtime/actions.js";
  import { registerRemoteActions } from "/runtime/action-transport.js";
  const desk = ${JSON.stringify(LOCAL.creator)};
  const registry = new ActionRegistry();
  const manifest = await (await fetch(desk + "/agent-manifest.json")).json();
  await registerRemoteActions(registry, { base: desk, network: manifest.networks[0].name }, manifest);
  window.catalog = [...registry.entries.values()].map((e) => ({ name: e.name, effect: e.effect, slyData: e.slyData }));
  window.send = (args, chit) => {
    const entry = [...registry.entries.values()].find((e) => e.name === "send_offer");
    return registry.execute([{ entry, args, slyData: chit ? { chit } : {} }], async () => true, "t" + Math.random().toString(36).slice(2));
  };
  window.inspectChit = (args, chit) => {
    const entry = [...registry.entries.values()].find((e) => e.name === "inspect_chit");
    return registry.execute([{ entry, args, slyData: chit ? { chit } : {} }], async () => true, "i" + Math.random().toString(36).slice(2));
  };
  window.ready = true;
</script>`;

let demo;
let browser;
let page;
let chits;

before(async () => {
  const brandKey = await generateSigningKey();
  const agencyKey = await generateSigningKey({ alg: "EdDSA" });
  const root = await issue({ key: brandKey, iss: LOCAL.brand, aud: [LOCAL.agency, LOCAL.creator], can: [CAP], nbf: NOW - 5, exp: NOW + 3600, note: "Spring launch" });
  const widened = await narrow(root, { key: agencyKey, iss: LOCAL.agency, aud: [LOCAL.creator], can: [{ ...CAP, max: { amountUsd: 2000 } }] });
  chits = { root, widened };
  const json = (value) => ({ type: "application/json; charset=utf-8", body: JSON.stringify(value) });
  demo = await startDemo({
    extra: {
      brand: { "/caller.html": { type: "text/html; charset=utf-8", body: CALLER_PAGE }, "/.well-known/chit-keys.json": json(keySetDocument([brandKey])) },
      agency: { "/.well-known/chit-keys.json": json(keySetDocument([agencyKey])) },
    },
  });
  browser = await chromium.launch();
  page = await browser.newPage();
  await page.goto(`${LOCAL.brand}/caller.html`);
  await page.waitForFunction(() => window.ready === true, null, { timeout: 20000 });
});

after(async () => {
  await browser?.close();
  await demo?.close();
});

/** Start send_offer on the caller page, open Lena's window from the prompt, and return both. */
async function startSend(args, chit) {
  const receipts = page.evaluate(([a, c]) => window.send(a, c), [args, chit]);
  const popupEvent = page.context().waitForEvent("page");
  await page.getByRole("button", { name: "Open action site" }).click();
  const popup = await popupEvent;
  await popup.waitForSelector("h1.cp-title");
  return { receipts, popup };
}

test("the caller sees Lena's shared actions, and send_offer reads only the chit", async () => {
  const catalog = await page.evaluate(() => window.catalog);
  assert.deepEqual(catalog.map((e) => e.name).sort(), ["get_media_kit", "inspect_chit", "send_offer"]);
  assert.deepEqual(catalog.find((e) => e.name === "send_offer").slyData.reads, ["chit"]);
  assert.deepEqual(catalog.find((e) => e.name === "inspect_chit").slyData.reads, ["chit"]);
});

test("another origin asks Lena's desk to inspect its chit: no window, nothing spent, the wider link named", async () => {
  const [good] = await page.evaluate(([c]) => window.inspectChit({}, c), [chits.root]);
  assert.equal(good.status, "succeeded", good.error);
  assert.equal(good.result.ok, true);
  assert.deepEqual(good.result.links.map((l) => l.signedBy), [LOCAL.brand]);
  const [wide] = await page.evaluate(([c]) => window.inspectChit({}, c), [chits.widened]);
  assert.equal(wide.result.failed, "chain");
  assert.match(wide.result.reason, /amountUsd 2,000 is more than 800/);
  assert.equal(await page.context().pages().length, 1, "a read opens no window");
});

test("an offer within the chit: checked in Lena's window, confirmed, saved by Lena's server", async () => {
  const { receipts, popup } = await startSend({ brand: "Fernwick Audio", format: "integration", amountUsd: 720 }, chits.root);
  assert.equal(new URL(popup.url()).origin, LOCAL.creator);
  assert.equal(await popup.locator("h1").textContent(), "Send this offer to Lena?");
  const checks = await popup.locator(".cp-check").allTextContents();
  assert.equal(checks.length, 6);
  assert.ok(checks.every((line) => line.endsWith("pass")), checks.join("\n"));
  await popup.getByRole("button", { name: "Send the offer to Lena" }).click();
  await popup.getByText(/Sent as SD-/).waitFor();
  const [receipt] = await receipts;
  assert.equal(receipt.status, "succeeded", receipt.error);
  assert.equal(receipt.result.ok, true);
  assert.match(receipt.result.offerId, /^SD-\d{4}$/);
  assert.ok(receipt.result.checks.some((line) => line.startsWith("uses: pass")));
  assert.ok(!JSON.stringify(receipt).includes(chits.root.slice(0, 40)), "the chit never comes back to the caller");
  const inbox = await (await fetch(`http://127.0.0.1:8091/api/offers`)).json();
  assert.equal(inbox.offers[0].signedBy, LOCAL.brand);
});

test("the same one-use chit again: passes in the window, refused by the server", async () => {
  const { receipts, popup } = await startSend({ brand: "Fernwick Audio", format: "integration", amountUsd: 700 }, chits.root);
  await popup.getByRole("button", { name: "Send the offer to Lena" }).click();
  await popup.locator(".cp-verdict", { hasText: /used once already/ }).waitFor();
  const [receipt] = await receipts;
  assert.equal(receipt.result.ok, false);
  assert.equal(receipt.result.failed, "uses");
});

test("over the limit: Lena's window refuses it before anything is sent", async () => {
  const { receipts, popup } = await startSend({ brand: "Fernwick Audio", format: "integration", amountUsd: 2000 }, chits.root);
  assert.equal(await popup.locator("h1").textContent(), "This offer was refused");
  assert.match(await popup.locator(".cp-verdict").textContent(), /2,000 is more than the 800/);
  assert.equal(await popup.getByRole("button", { name: "Send the offer to Lena" }).count(), 0);
  await popup.getByRole("button", { name: "Close this window" }).click();
  const [receipt] = await receipts;
  assert.equal(receipt.result.ok, false);
  assert.equal(receipt.result.failed, "capability");
});

test("a middle site that widened the limit is refused on the chain check", async () => {
  const { receipts, popup } = await startSend({ brand: "Fernwick Audio", format: "integration", amountUsd: 2000 }, chits.widened);
  await popup.getByRole("button", { name: "Close this window" }).click();
  const [receipt] = await receipts;
  assert.equal(receipt.result.failed, "chain");
});

test("no chit at all is refused", async () => {
  const { receipts, popup } = await startSend({ brand: "Fernwick Audio", format: "integration", amountUsd: 500 }, null);
  assert.match(await popup.locator(".cp-verdict").textContent(), /No chit/);
  await popup.getByRole("button", { name: "Close this window" }).click();
  const [receipt] = await receipts;
  assert.equal(receipt.result.ok, false);
});
