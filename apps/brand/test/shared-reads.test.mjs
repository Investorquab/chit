// The reads Fernwick and Hopwell share with every agent site, called the way another
// site's runtime calls them: from a page on Lena's origin, through each site's hidden
// bridge frame, on that site's own origin.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { startDemo } from "../../../scripts/serve-demo.mjs";
import { LOCAL } from "../demo/sites.js";
import { POLICY } from "../server/brand.js";
import { checkSchema } from "../runtime/actions.js";
import { BridgeActions as BrandBridge } from "../bridge/bridge-actions.js";
import { BridgeActions as AgencyBridge } from "../../agency/bridge/bridge-actions.js";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");

const CALLER = `<!doctype html><meta charset="utf-8"><title>caller</title><body>
<script type="module">
  import { ActionRegistry } from "/runtime/actions.js";
  import { registerRemoteActions } from "/runtime/action-transport.js";
  const registry = new ActionRegistry();
  for (const site of ${JSON.stringify([LOCAL.brand, LOCAL.agency])}) {
    const manifest = await (await fetch(site + "/agent-manifest.json")).json();
    await registerRemoteActions(registry, { base: site, network: manifest.networks[0].name }, manifest);
  }
  window.catalog = [...registry.entries.values()].map((e) => ({ name: e.name, effect: e.effect, origin: e.origin ?? e.base ?? "" }));
  window.call = (name, args, index = 0) => {
    const entry = [...registry.entries.values()].filter((e) => e.name === name)[index];
    return registry.execute([{ entry, args, slyData: {} }], async () => true, "r" + Math.random().toString(36).slice(2));
  };
  window.ready = true;
</script>`;

let demo;
let browser;
let page;

before(async () => {
  demo = await startDemo({ extra: { creator: { "/caller-reads.html": { type: "text/html; charset=utf-8", body: CALLER } } } });
  browser = await chromium.launch();
  page = await browser.newPage();
  page.on("pageerror", (error) => console.error("PAGEERROR", error.message));
  await page.goto(`${LOCAL.creator}/caller-reads.html`);
  await page.waitForFunction(() => window.ready === true, null, { timeout: 30000 });
});

after(async () => {
  await browser?.close();
  await demo?.close();
});

const result = (outcome) => outcome?.[0]?.result ?? outcome?.results?.[0]?.result ?? outcome;

test("both sites share two reads with any site, and no writes", () => {
  for (const bridge of [BrandBridge, AgencyBridge]) {
    const shared = [];
    bridge.registerActions({ register: (def) => shared.push(def) });
    assert.equal(shared.length, 2);
    for (const def of shared) {
      assert.equal(def.effect, "read");
      assert.equal(def.availability, "bridge");
      assert.deepEqual(def.callerOrigins, ["*"]);
      checkSchema(def.inputSchema);
    }
  }
});

test("another site reads Fernwick's policy through its bridge, the same policy its server enforces", async () => {
  const names = await page.evaluate(() => window.catalog.map((e) => e.name));
  for (const name of ["get_brand_policy", "get_agency_rules"]) assert.ok(names.includes(name), names.join(", "));
  assert.equal(names.filter((n) => n === "is_chit_revoked").length, 2);
  const policy = result(await page.evaluate(() => window.call("get_brand_policy", {})));
  assert.equal(policy.signs.maxAmountUsd, POLICY.maxAmountUsd);
  assert.deepEqual(policy.signs.formats, [...POLICY.formats]);
  assert.equal(policy.keySet, `${LOCAL.brand}/.well-known/chit-keys.json`);
  const rules = result(await page.evaluate(() => window.call("get_agency_rules", {})));
  assert.equal(rules.passesOn.honestCopy.maxAmountUsd, 600);
});

test("is_chit_revoked answers from Fernwick's own list, and refuses what is not an id", async () => {
  const id = "Revoke-me-" + Math.random().toString(36).slice(2, 10);
  const before = result(await page.evaluate((x) => window.call("is_chit_revoked", { id: x }), id));
  assert.deepEqual(before, { ok: true, id, revoked: false });
  const bad = await page.evaluate(() => window.call("is_chit_revoked", { id: "../../etc" }).then((r) => r, (e) => ({ error: String(e) })));
  assert.ok(bad.error || result(bad).ok === false, JSON.stringify(bad));
});

test("is_chit_revoked reports a listed id with its date, and an unreadable list as not checked", async () => {
  const list = "https://fernwick.example/.well-known/chit-revoked.json";
  const real = globalThis.fetch;
  try {
    globalThis.fetch = async () => Response.json({ revoked: [{ id: "kkirsKSzAHlztmDq", at: 1798000400 }] });
    assert.deepEqual(await BrandBridge.isRevoked(list, "kkirsKSzAHlztmDq"), { ok: true, id: "kkirsKSzAHlztmDq", revoked: true, revokedAt: "2026-12-23T04:33:20.000Z" });
    globalThis.fetch = async () => new Response("down", { status: 503 });
    const down = await BrandBridge.isRevoked(list, "kkirsKSzAHlztmDq");
    assert.equal(down.ok, false);
    assert.match(down.reason, /not checked/);
  } finally {
    globalThis.fetch = real;
  }
});
