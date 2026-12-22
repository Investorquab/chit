// Lena's redesigned pages on the local demo: the media kit matches the desk's data, and
// the inbox shows each offer with who signed its chit, and the server's refusals.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { startDemo } from "../../../scripts/serve-demo.mjs";
import { LOCAL } from "../demo/sites.js";
import { App, chitRequest } from "../script.js";
import { generateSigningKey, holderClaim, prove } from "../lib/chit/index.js";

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

// The key Fernwick's page would hold: Fernwick binds each chit to it, and each offer
// carries a proof signed with it.
const holder = await generateSigningKey();

async function signedChit(body) {
  const withHolder = { ...body, holder: (await holderClaim(holder.publicJwk)).jkt };
  const response = await fetch("http://127.0.0.1:8092/api/chits", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(withHolder) });
  return (await response.json()).chit;
}

async function offer(chit, amountUsd) {
  const offered = { brand: "Fernwick Audio", format: "integration", amountUsd };
  const proof = chit ? await prove(chit, { key: holder, audience: LOCAL.creator, request: chitRequest(offered) }) : undefined;
  const response = await fetch("http://127.0.0.1:8091/api/offers", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ chit, proof, offer: offered }),
  });
  return response.status;
}

test("with no offers yet, the home page says so and shows the media kit", async () => {
  await page.goto(`${LOCAL.creator}/`);
  await page.locator("#latest p").filter({ hasText: "No offers yet" }).waitFor();
  const kit = App.page.getState().kit;
  assert.equal(await page.locator('[data-kit="subscribers"]').textContent(), `${(kit.subscribers / 1000).toFixed(1)}K`);
  assert.equal(await page.locator('[data-kit="averageViews"]').textContent(), `${(kit.averageViews / 1000).toFixed(1)}K`);
  assert.equal(await page.locator(".formats li").count(), kit.formats.length);
  assert.equal(await page.locator("#nav-count").isHidden(), true);
  assert.equal(await page.locator('a[data-site="brand"]').getAttribute("href"), `${LOCAL.brand}/`);
});

test("the inbox lists offers with their signers, and the refusals on the server", async () => {
  const direct = await signedChit({ amountUsd: 800, formats: ["integration"], days: 3, note: "Spring headphone launch" });
  assert.equal(await offer(direct, 720), 201);
  assert.equal(await offer(direct, 700), 403);
  assert.equal(await offer("", 700), 401);

  await page.goto(`${LOCAL.creator}/@lenatechreviews/inbox`);
  await page.locator("#offers .offer").first().waitFor();
  assert.equal(await page.locator('[data-stat="offers"]').textContent(), "1");
  assert.equal(await page.locator('[data-stat="refused"]').textContent(), "2");
  const card = await page.locator('[data-offer="SD-0001"]').textContent();
  assert.match(card, /\$720/);
  assert.match(card, /Fernwick Audio→Lena's desk/);
  assert.match(card, /“Spring headphone launch”/);
  const rows = await page.locator("#refusals tbody tr").allTextContents();
  assert.match(rows[0], /no chit/);
  assert.match(rows[1], /one use.*used once already.*Fernwick Audio/);
});

test("the home page shows the latest offers and the inbox count", async () => {
  await page.goto(`${LOCAL.creator}/`);
  await page.locator("#latest .offer").first().waitFor();
  assert.equal(await page.locator("#nav-count").textContent(), "1");
  const html = await page.content();
  assert.ok(!/eyJ[\w-]{20,}\./.test(html), "no chit on the page");
});
