import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { startDemo } from "../../../scripts/serve-demo.mjs";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
let demo, browser, page;

before(async () => {
  demo = await startDemo();
  browser = await chromium.launch();
  page = await browser.newPage();
});
after(async () => {
  await browser?.close();
  await demo?.close();
});

async function signAtFernwick() {
  await page.goto("http://brand.localhost:8092/?for=hopwell");
  await page.fill("input[name=amountUsd]", "800");
  await page.getByRole("button", { name: "Sign chit" }).click();
  await page.locator("#sign-message.is-ok").waitFor();
}

test("Fernwick links its chit to the inspector, which shows both signers' checks pass", async () => {
  await signAtFernwick();
  const href = await page.locator("#inspect-chit a").getAttribute("href");
  assert.match(href, /^http:\/\/127\.0\.0\.1:8091\/inspect#chit=/);
  await page.goto(href);
  await page.locator("#verdict.is-ok").waitFor();
  assert.equal(await page.locator("#verdict").textContent(), "This chit passes every check.");
  assert.equal(new URL(page.url()).hash, "", "the chit leaves the address bar");
  assert.equal(await page.locator("#checks .cp-check").count(), 7);
  assert.match(await page.locator("#checks .cp-check").last().textContent(), /holder · bound to key .*each request needs a proof/);
  assert.match(await page.locator("#links .i-link b").first().textContent(), /brand\.localhost:8092/);
});

test("the inspector checks a request, refuses a wider amount and says why", async () => {
  await page.locator("#request-box summary").click();
  await page.fill("#site", "http://127.0.0.1:8091");
  await page.fill("#action", "sponsor.offer");
  await page.fill("#args", '{"amountUsd": 900, "format": "integration", "creator": "lenatechreviews"}');
  await page.getByRole("button", { name: "Inspect" }).click();
  await page.locator("#verdict.is-no").waitFor();
  assert.match(await page.locator("#verdict").textContent(), /Refused at capability: amountUsd 900 is more than the 800/);
  assert.equal(await page.locator(".cp-check.is-stop").count(), 1);
});

test("Hopwell's raised copy opens in the inspector with its wider link marked", async () => {
  await signAtFernwick();
  await page.getByRole("link", { name: "Hand it to Hopwell" }).click();
  await page.locator("#own-checks .cp-verdict.is-ok").waitFor();
  const signed = await page.evaluate(async () => {
    const r = await fetch("/api/pass", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ chit: sessionStorage.getItem("hopwell-chit"), attempt: "raise", holder: "H".repeat(43) }) });
    return r.json();
  });
  await page.goto(`http://127.0.0.1:8091/inspect#chit=${signed.chit}`);
  await page.locator("#verdict.is-no").waitFor();
  assert.match(await page.locator("#verdict").textContent(), /Refused at chain: link 2 allows more than the link before: amountUsd 2,000 is more than 800/);
  assert.equal(await page.locator(".i-link").count(), 2);
  assert.equal(await page.locator(".i-link.is-wider").count(), 1);
  assert.equal(await page.locator("#checks .cp-check").count(), 7);
  assert.equal(await page.locator("#checks .is-skipped").count(), 4);
});

test("junk and empty input get a plain answer, and the page fits a phone", async () => {
  await page.goto("http://127.0.0.1:8091/inspect");
  await page.getByRole("button", { name: "Inspect" }).click();
  assert.equal(await page.locator("#form-message").textContent(), "Paste a chit first.");
  await page.fill("#chit", "not.a.chit");
  await page.getByRole("button", { name: "Inspect" }).click();
  await page.locator("#verdict.is-no").waitFor();
  assert.match(await page.locator("#verdict").textContent(), /Refused at format/);
  await page.setViewportSize({ width: 390, height: 844 });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0);
  await page.setViewportSize({ width: 1280, height: 900 });
});
