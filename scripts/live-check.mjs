// Run the demo on the live sites, in a real browser, as a visitor would:
// sign a chit on Fernwick's desk, send Lena's desk an offer over its limit (refused),
// one within it (confirmed in Lena's window and saved), and the same chit again
// (refused: its one use is spent). It leaves one demo offer in Lena's inbox.
//
//   node scripts/live-check.mjs            # uses HTTPS_PROXY when it is set
//   node scripts/live-check.mjs --shots private/evidence   # also saves screenshots

import { createRequire } from "node:module";
import { LIVE } from "../demo/sites.js";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const shots = process.argv.includes("--shots") ? process.argv[process.argv.indexOf("--shots") + 1] : null;

function proxyOption() {
  const raw = process.env.HTTPS_PROXY || process.env.https_proxy;
  if (!raw) return {};
  const url = new URL(raw);
  return {
    proxy: {
      server: `${url.protocol}//${url.host}`,
      ...(url.username ? { username: decodeURIComponent(url.username), password: decodeURIComponent(url.password) } : {}),
    },
  };
}

const results = [];
function report(name, ok, detail) {
  results.push(ok);
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}\n      ${detail}`);
}

const browser = await chromium.launch(proxyOption());
const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
const page = await context.newPage();

async function send(format, amount) {
  await page.selectOption("#direct-form select[name=format]", format);
  await page.fill("#direct-amount", String(amount));
  const popupEvent = context.waitForEvent("page", { timeout: 45000 });
  await page.getByRole("button", { name: "Send to Lena's desk" }).click();
  await page.getByRole("button", { name: "Open Lena's window" }).click({ timeout: 45000 });
  const popup = await popupEvent;
  await popup.waitForSelector("h1.cp-title", { timeout: 45000 });
  return popup;
}

async function verdict() {
  const box = page.locator("#direct-result .cp-verdict");
  await box.waitFor({ timeout: 45000 });
  return { ok: (await box.getAttribute("class")).includes("is-ok"), text: (await box.textContent()).trim() };
}

try {
  await page.goto(`${LIVE.brand}/`);
  await page.fill("input[name=amountUsd]", "800");
  await page.getByRole("button", { name: "Sign chit" }).click();
  const signed = page.locator("#sign-message");
  await signed.waitFor({ timeout: 30000 });
  const signedOk = (await signed.getAttribute("class")).includes("is-ok");
  report("Fernwick signs an $800 chit", signedOk, (await page.locator("#chip").innerText()).replace(/\n/g, " · "));
  if (!signedOk) throw new Error((await signed.textContent()).trim());

  let popup = await send("integration", 2000);
  const windowTitle = await popup.locator("h1").textContent();
  if (shots) await popup.screenshot({ path: `${shots}/live-window-refused.png`, fullPage: true });
  await popup.getByRole("button", { name: "Close this window" }).click();
  let v = await verdict();
  report("$2,000 is refused in Lena's window", !v.ok && windowTitle === "This offer was refused", v.text);

  popup = await send("integration", 720);
  if (shots) await popup.screenshot({ path: `${shots}/live-window-send.png`, fullPage: true });
  await popup.getByRole("button", { name: "Send the offer to Lena" }).click();
  v = await verdict();
  report("$720 is confirmed in Lena's window and saved by her server", v.ok && /Sent as SD-\d{4}/.test(v.text), v.text);
  if (shots) await page.screenshot({ path: `${shots}/live-brand-sent.png`, fullPage: true });

  popup = await send("integration", 700);
  await popup.getByRole("button", { name: "Send the offer to Lena" }).click();
  v = await verdict();
  report("The same chit again is refused by Lena's server", !v.ok && /used once already/.test(v.text), v.text);

  const inbox = await (await page.request.get(`${LIVE.creator}/api/offers`)).json();
  const latest = inbox.offers?.[0];
  report("Lena's inbox shows the offer, signed by Fernwick", latest?.signedBy === LIVE.brand, JSON.stringify(latest));
} catch (error) {
  report("the run finished", false, String(error.message || error).split("\n")[0]);
} finally {
  await browser.close();
}

const failed = results.filter((ok) => !ok).length;
console.log(failed ? `\n${failed} of ${results.length} failed` : `\nAll ${results.length} passed`);
process.exit(failed ? 1 : 0);
