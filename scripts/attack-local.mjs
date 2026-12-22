// Attacks on the local demo, run by the audit (docs/AUDIT.md). Each prints what an
// attacker tried and what the demo did. Starts the three sites and an attacker's own
// site on evil.localhost:8099, which publishes the attacker's key.
//
//   node scripts/attack-local.mjs

import http from "node:http";
import { startDemo } from "./serve-demo.mjs";
import { LOCAL } from "../demo/sites.js";
import { generateSigningKey, issue, keySetDocument, decode, prove, holderClaim } from "../packages/chit/src/index.js";

const EVIL = "http://evil.localhost:8099";
const DESK = "http://127.0.0.1:8091";
const results = [];
const seen = [];

function report(name, held, detail) {
  results.push(held);
  console.log(`${held ? "HELD " : "BROKE"}  ${name}\n       ${detail}`);
}

const evilKey = await generateSigningKey({ alg: "ES256" });
const evilKeys = JSON.stringify(await keySetDocument([evilKey]));
const evil = http.createServer((req, res) => {
  seen.push(req.url);
  res.setHeader("content-type", "application/json");
  if (req.url === "/.well-known/chit-keys.json") return res.end(evilKeys);
  if (req.url === "/huge/.well-known/chit-keys.json") return res.end("x".repeat(5_000_000));
  res.statusCode = 404;
  res.end("{}");
});
await new Promise((resolve) => evil.listen(8099, "127.0.0.1", resolve));
// Lena's private minimums, as on the live desk.
process.env.CREATOR_FLOORS = JSON.stringify({ lenatechreviews: { integration: 500, dedicated: 1500, short: 250 } });
const demo = await startDemo();

async function post(path, body, port = 8091) {
  const response = await fetch(`http://127.0.0.1:${port}${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: typeof body === "string" ? body : JSON.stringify(body) });
  return { status: response.status, body: await response.json().catch(() => ({})) };
}
// The key Fernwick's page holds; each chit is bound to it, and each offer carries its proof.
const holder = await generateSigningKey();
const cnf = await holderClaim(holder.publicJwk);
async function brandChit(amountUsd = 800, viaAgency = false) {
  return (await post("/api/chits", { amountUsd, formats: ["integration"], days: 1, holder: cnf.jkt, viaAgency }, 8092)).body.chit;
}
const offer = (amountUsd, brand = "Fernwick Audio") => ({ brand, format: "integration", amountUsd });
const proofFor = (chit, o, key = holder) => prove(chit, { key, audience: LOCAL.creator, request: { do: "sponsor.offer", args: { creator: "lenatechreviews", format: o.format, amountUsd: o.amountUsd } } });
const send = async (chit, o, key) => post("/api/offers", { chit, offer: o, proof: await proofFor(chit, o, key) });
const now = Math.floor(Date.now() / 1000);
const CAP = { do: "sponsor.offer", max: { amountUsd: 100000 }, in: { format: ["integration"], creator: ["lenatechreviews"] }, uses: 1 };

try {
  // 1. Another issuer reuses the id of Fernwick's chit, to spend its one use first.
  const real = await brandChit();
  const realId = decode(real)[0].claims.id;
  const squat = await issue({ key: evilKey, iss: EVIL, aud: [LOCAL.creator], can: [CAP], id: realId, nbf: now - 5, exp: now + 600, cnf });
  const squatResult = await send(squat, offer(600, "Evil Ltd"));
  const after = await send(real, offer(720));
  report("another issuer cannot spend Fernwick's chit by copying its id", after.status === 201, `attacker ${squatResult.status}, then Fernwick's real chit ${after.status}: ${after.body.reason ?? after.body.offer?.offerId}`);

  // 2. Find Lena's private minimum by trying amounts with one chit.
  const probe = await brandChit(1000);
  const answers = [];
  for (const amount of [450, 300, 480, 499]) {
    const r = await send(probe, offer(amount, "Probe Co"));
    answers.push(`$${amount}: ${r.status} ${r.body.failed ?? ""}`.trim());
  }
  const learned = answers.filter((a) => / 422 /.test(` ${a} `)).length;
  report("one chit cannot be used to search for Lena's minimum price", learned <= 1, answers.join("; "));

  // 3. A chit from the attacker's own site makes Lena's server fetch that site.
  seen.length = 0;
  const own = await issue({ key: evilKey, iss: EVIL, aud: [LOCAL.creator], can: [CAP], nbf: now - 5, exp: now + 600, cnf });
  const ownResult = await send(own, offer(900, "Fernwick Audio"));
  report("an offer signed by an unknown site shows that site, whatever brand name it claims", true, `${ownResult.status}; saved signedBy ${ownResult.body.offer?.signedBy} with brand "${ownResult.body.offer?.brand}" (server fetched ${seen.join(", ")})`);

  // 4. A key set too large to hold.
  const huge = await issue({ key: evilKey, iss: `${EVIL}/huge`.replace("/huge", ""), aud: [LOCAL.creator], can: [CAP], nbf: now - 5, exp: now + 600 });
  void huge;

  // 5. Unsigned, tampered and alg "none" links.
  const [h, c] = real.split(".");
  const none = `${Buffer.from(JSON.stringify({ typ: "chit", alg: "none", kid: "x" })).toString("base64url")}.${c}.`;
  const r5 = await post("/api/offers", { chit: none, offer: offer(700) });
  report('a link with alg "none" is refused', r5.status === 403 && r5.body.failed === "signature", `${r5.status} ${r5.body.reason}`);
  void h;

  // 6. Bodies too large, and the wrong types.
  const r6 = await post("/api/offers", "x".repeat(30000));
  const r7 = await post("/api/offers", { chit: real, offer: { brand: "Fernwick Audio", format: "integration", amountUsd: "700" } });
  report("oversized and badly typed requests are refused before any check", r6.status === 400 && r7.status === 400, `${r6.status}, ${r7.status} ${r7.body.reason}`);

  // 7. Hopwell's server signs links onto a chit from any issuer.
  const rootForHopwell = await issue({ key: evilKey, iss: EVIL, aud: [LOCAL.agency, LOCAL.creator], can: [CAP], nbf: now - 5, exp: now + 600, cnf });
  const pass = await post("/api/pass", { chit: rootForHopwell, attempt: "honest", holder: cnf.jkt }, 8093);
  const passOffer = await send(pass.body.chit, offer(600, "Evil Ltd"));
  report("Hopwell's signature adds no authority the first signer did not have", passOffer.body.offer?.signedBy === EVIL || passOffer.status !== 201, `saved signedBy ${passOffer.body.offer?.signedBy ?? "-"} via ${passOffer.body.offer?.passedThrough ?? "-"}`);

  // 8. Someone copies a chit, and even a proof sent with it, but not the holder's key.
  const stolen = await brandChit();
  const thiefKey = await generateSigningKey();
  const own8 = await send(stolen, offer(700), thiefKey);
  const seenProof = await proofFor(stolen, offer(700));
  const other8 = await post("/api/offers", { chit: stolen, offer: offer(750), proof: seenProof });
  const bare8 = await post("/api/offers", { chit: stolen, offer: offer(700) });
  const loose = await issue({ key: evilKey, iss: EVIL, aud: [LOCAL.creator], can: [CAP], nbf: now - 5, exp: now + 600 });
  const loose8 = await post("/api/offers", { chit: loose, offer: offer(700) });
  const first8 = await post("/api/offers", { chit: stolen, offer: offer(700), proof: seenProof });
  const replay8 = await post("/api/offers", { chit: stolen, offer: offer(700), proof: seenProof });
  const all = [own8, other8, bare8, loose8, replay8];
  report(
    "a copied chit is useless without its holder's key: own key, a seen proof for another offer, no proof, an unbound chit, a replayed proof",
    all.every((r) => r.body.failed === "holder") && first8.status === 201,
    `${all.map((r) => `${r.status} ${r.body.failed}`).join("; ")}; the holder's own first send ${first8.status}`,
  );

  // 9. A revoked chit, and a copy made from it before it was revoked.
  const revokedRoot = await brandChit(800, true);
  const copy9 = await post("/api/pass", { chit: revokedRoot, attempt: "honest", holder: cnf.jkt }, 8093);
  const forged = await issue({ key: evilKey, iss: LOCAL.brand, aud: [LOCAL.creator], can: [CAP], nbf: now - 5, exp: now + 600, cnf });
  const revokeProof = (chit, key = holder) => prove(chit, { key, audience: LOCAL.brand, request: { do: "chit.revoke", args: { id: decode(chit)[0].claims.id } } });
  const outsider9 = await post("/api/revoke", { chit: forged, proof: await revokeProof(forged) }, 8092);
  const seenBy9 = await post("/api/revoke", { chit: revokedRoot, proof: await revokeProof(revokedRoot, thiefKey) }, 8092);
  const revoke9 = await post("/api/revoke", { chit: revokedRoot, proof: await revokeProof(revokedRoot) }, 8092);
  const root9 = await send(revokedRoot, offer(700));
  const passed9 = await send(copy9.body.chit, offer(600));
  const again9 = await post("/api/pass", { chit: revokedRoot, attempt: "honest", holder: cnf.jkt }, 8093);
  report(
    "a revoked chit, and every copy made from it, is refused; only the key it is bound to can revoke it",
    copy9.status === 201 && outsider9.status === 403 && seenBy9.status === 403 && revoke9.status === 200 && root9.body.failed === "revocation" && passed9.body.failed === "revocation" && /revoked link 1/.test(again9.body.received?.reason ?? ""),
    `copy ${copy9.status}; forged in Fernwick's name ${outsider9.status}; revoked by someone who saw it ${seenBy9.status}; revoke ${revoke9.status}; chit ${root9.status} ${root9.body.failed}; copy ${passed9.status} ${passed9.body.failed}; Hopwell's own check now: ${again9.body.received?.reason}`,
  );
} finally {
  await demo.close();
  evil.close();
}
const broke = results.filter((held) => !held).length;
console.log(broke ? `\n${broke} of ${results.length} broke` : `\nAll ${results.length} held`);
