// Runs the library in a real browser (headless Chromium): issue, narrow and verify with
// WebCrypto there, and verify the browser's chit back in Node. Skipped when Playwright
// is not installed.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import http from "node:http";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { verify, staticKeyResolver } from "../src/index.js";

const require = createRequire(import.meta.url);
let chromium = null;
try {
  ({ chromium } = require("playwright"));
} catch {
  chromium = null;
}

const SRC = path.join(path.dirname(fileURLToPath(import.meta.url)), "../src");

function serve() {
  const server = http.createServer(async (req, res) => {
    const name = req.url === "/" ? null : path.basename(req.url);
    if (!name) {
      res.writeHead(200, { "content-type": "text/html" }).end("<!doctype html><title>chit</title>");
      return;
    }
    try {
      const body = await readFile(path.join(SRC, name));
      res.writeHead(200, { "content-type": "text/javascript" }).end(body);
    } catch {
      res.writeHead(404).end();
    }
  });
  return new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve(server)));
}

test("issue, narrow and verify in Chromium, then verify the same chit in Node", { skip: !chromium && "Playwright is not installed" }, async () => {
  const server = await serve();
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.goto(`http://127.0.0.1:${server.address().port}/`);
    const out = await page.evaluate(async () => {
      const chit = await import("/index.js");
      const brand = await chit.generateSigningKey();
      const desk = await chit.generateSigningKey({ alg: "EdDSA" });
      const keys = {
        "https://northbeam-audio.example": chit.keySetDocument([brand]),
        "https://brand-desk.example": chit.keySetDocument([desk]),
      };
      const cap = { do: "sponsor.offer", max: { amountUsd: 800 }, uses: 1 };
      const root = await chit.issue({ key: brand, iss: "https://northbeam-audio.example", aud: ["https://brand-desk.example", "https://lena.sponsordesk.example"], can: [cap], exp: Date.now() / 1000 + 3600 });
      const token = await chit.narrow(root, { key: desk, iss: "https://brand-desk.example", aud: ["https://lena.sponsordesk.example"], can: [{ ...cap, max: { amountUsd: 750 } }] });
      const result = await chit.verify(token, {
        audience: "https://lena.sponsordesk.example",
        request: { do: "sponsor.offer", args: { amountUsd: 700 } },
        resolveKey: chit.staticKeyResolver(keys),
      });
      return { token, keys, ok: result.ok, reason: result.reason, extractable: brand.privateKey.extractable };
    });
    assert.equal(out.ok, true, out.reason);
    assert.equal(out.extractable, false);
    const inNode = await verify(out.token, {
      audience: "https://lena.sponsordesk.example",
      request: { do: "sponsor.offer", args: { amountUsd: 760 } },
      resolveKey: staticKeyResolver(out.keys),
    });
    assert.equal(inNode.ok, false);
    assert.equal(inNode.failed, "capability");
  } finally {
    await browser.close();
    server.close();
  }
});
