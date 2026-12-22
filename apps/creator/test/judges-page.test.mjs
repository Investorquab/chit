// The judges' page on the local demo: the route, the links to the three sites, the
// live status of each, and the crossing animation's pause button.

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
  await page.goto(`${LOCAL.creator}/judges`);
});

after(async () => {
  await browser?.close();
  await demo?.close();
});

test("the path links to the three local sites, Lena's inbox and the inspector", async () => {
  const hrefs = await page.locator(".path .cp-btn").evaluateAll((links) => links.map((a) => a.href));
  assert.deepEqual(hrefs, [`${LOCAL.brand}/`, `${LOCAL.agency}/`, `${LOCAL.creator}/@lenatechreviews/inbox`, `${LOCAL.creator}/inspect`]);
});

test("the live status shows every site answering, with the two signers' keys", async () => {
  await page.locator(".live li.is-up").nth(2).waitFor({ timeout: 10000 });
  assert.match(await page.locator('[data-live="brand"]').textContent(), /agent manifest · signing key ES256/);
  assert.match(await page.locator('[data-live="agency"]').textContent(), /signing key ES256/);
  assert.match(await page.locator('[data-live="creator"]').textContent(), /checks chits, signs none/);
});

test("the crossing can be paused, and its caption says what happens", async () => {
  const pause = page.getByRole("button", { name: "Pause" });
  await pause.click();
  assert.equal(await page.getByRole("button", { name: "Play" }).getAttribute("aria-pressed"), "true");
  const caption = await page.locator("#crossing-caption").textContent();
  await page.waitForTimeout(3000);
  assert.equal(await page.locator("#crossing-caption").textContent(), caption);
});

test("the other sites link here", async () => {
  await page.goto(`${LOCAL.brand}/`);
  assert.equal(await page.locator("[data-site-judges]").getAttribute("href"), `${LOCAL.creator}/judges`);
});
