// Run the demo on the live sites, in a real browser, as a visitor would:
// sign a chit on Fernwick's desk, send Lena's desk an offer over its limit (refused),
// one within it (confirmed in Lena's window and saved), and the same chit again
// (refused: its one use is spent). Then the agency: Fernwick hands a chit to Hopwell,
// Hopwell tries six tricks (each refused by Lena's site at the check it fails) and one
// honest, narrower copy (saved). It leaves two demo offers in Lena's inbox.
//
//   node scripts/live-check.mjs            # uses HTTPS_PROXY when it is set
//   node scripts/live-check.mjs --only agency               # brand or agency only
//   node scripts/live-check.mjs --shots private/evidence   # also saves screenshots

import { createRequire } from "node:module";
import { LIVE } from "../demo/sites.js";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const flag = (name) => (process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : null);
const shots = flag("--shots");
const only = flag("--only");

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

async function brandRun() {
  await page.goto(`${LIVE.brand}/`);
  await page.fill("input[name=amountUsd]", "800");
  await page.getByRole("button", { name: "Sign chit" }).click();
  const signed = page.locator("#sign-message");
  await signed.waitFor({ timeout: 30000 });
  const signedOk = (await signed.getAttribute("class")).includes("is-ok");
  report("Fernwick signs an $800 chit", signedOk, (await page.locator("#chip").innerText()).replace(/\n/g, " · "));
  if (!signedOk) throw new Error((await signed.textContent()).trim());

  // The inspector, on Lena's site, reads the chit from the link's #fragment.
  const inspectHref = await page.locator("#inspect-chit a").getAttribute("href");
  const inspector = await context.newPage();
  await inspector.goto(inspectHref);
  await inspector.locator("#verdict").filter({ hasText: /./ }).waitFor({ timeout: 30000 });
  const inspected = (await inspector.locator("#verdict").textContent()).trim();
  report("Lena's inspector reads Fernwick's chit: every check passes", inspected === "This chit passes every check." && new URL(inspector.url()).hash === "", inspected);
  await inspector.close();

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

  await page.getByRole("button", { name: "Revoke this chit" }).click();
  await page.getByRole("button", { name: "Revoked" }).waitFor({ timeout: 30000 });
  const list = await (await page.request.get(`${LIVE.brand}/.well-known/chit-revoked.json`)).json();
  popup = await send("integration", 700);
  const revokedTitle = await popup.locator("h1").textContent();
  await popup.getByRole("button", { name: "Close this window" }).click();
  v = await verdict();
  report("Revoked by Fernwick: Lena's window refuses it at revocation", revokedTitle === "This offer was refused" && /revoked link 1/.test(v.text) && list.revoked?.length > 0, v.text);

  const inbox = await (await page.request.get(`${LIVE.creator}/api/offers`)).json();
  const latest = inbox.offers?.[0];
  report("Lena's inbox shows the offer, signed by Fernwick", latest?.signedBy === LIVE.brand, JSON.stringify(latest));
}

/** Try one of Hopwell's tricks; confirm in Lena's window when it gets that far. */
async function attempt(id, confirm) {
  const card = page.locator(`[data-attempt="${id}"]`);
  const popupEvent = context.waitForEvent("page", { timeout: 45000 });
  await card.getByRole("button").click();
  await page.getByRole("button", { name: "Open Lena's window" }).click({ timeout: 45000 });
  const popup = await popupEvent;
  await popup.waitForSelector("h1.cp-title", { timeout: 45000 });
  if (shots && id === "raise") await popup.screenshot({ path: `${shots}/live-agency-window-raise.png`, fullPage: true });
  if (confirm) await popup.getByRole("button", { name: "Send the offer to Lena" }).click();
  else await popup.getByRole("button", { name: "Close this window" }).click();
  await card.locator(".stamp:not(:empty)").waitFor({ timeout: 45000 });
  const reason = (await page.locator("#stage-result .cp-verdict").textContent()).trim();
  return { stamp: (await card.locator(".stamp").textContent()).trim(), reason };
}

async function agencyRun() {
  await page.goto(`${LIVE.brand}/?for=hopwell`);
  await page.evaluate(() => sessionStorage.clear());
  await page.reload();
  await page.fill("input[name=amountUsd]", "800");
  await page.getByRole("button", { name: "Sign chit" }).click();
  await page.locator("#sign-message.is-ok").waitFor({ timeout: 30000 });
  await page.getByRole("link", { name: "Hand it to Hopwell" }).click();
  const own = page.locator("#own-checks .cp-verdict");
  await own.waitFor({ timeout: 30000 });
  report("Fernwick hands a chit to Hopwell, and Hopwell's own check passes", (await own.getAttribute("class")).includes("is-ok") && new URL(page.url()).hash === "", (await own.textContent()).trim());

  const expected = [
    ["raise", "Refused at chain"],
    ["format", "Refused at chain"],
    ["longer", "Refused at chain"],
    ["uses", "Refused at chain"],
    ["forge", "Refused at signature"],
    ["stolen", "Refused at holder"],
    ["honest", /^Accepted · SD-\d{4}$/],
    ["overlimit", "Refused at capability"],
  ];
  for (const [id, want] of expected) {
    const { stamp, reason } = await attempt(id, id === "honest");
    const ok = typeof want === "string" ? stamp === want : want.test(stamp);
    report(`Hopwell tries "${id}": ${typeof want === "string" ? want.toLowerCase() : "accepted"}`, ok, `${stamp}: ${reason}`);
  }
  if (shots) await page.screenshot({ path: `${shots}/live-agency.png`, fullPage: true });
  const inbox = await (await page.request.get(`${LIVE.creator}/api/offers`)).json();
  const latest = inbox.offers?.[0];
  report("Lena's inbox shows the honest copy, signed by Fernwick and passed on by Hopwell", latest?.signedBy === LIVE.brand && latest?.passedThrough?.[0] === LIVE.agency && latest?.amountUsd === 600, JSON.stringify(latest));
}

try {
  if (only !== "agency") await brandRun();
  if (only !== "brand") await agencyRun();
} catch (error) {
  report("the run finished", false, String(error.message || error).split("\n")[0]);
} finally {
  await browser.close();
}

const failed = results.filter((ok) => !ok).length;
console.log(failed ? `\n${failed} of ${results.length} failed` : `\nAll ${results.length} passed`);
process.exit(failed ? 1 : 0);
