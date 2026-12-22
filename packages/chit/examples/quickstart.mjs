// The README's example, runnable: node examples/quickstart.mjs
import { generateSigningKey, keySetDocument, issue, narrow, verify, createGuard, staticKeyResolver, prove, holderClaim } from "../src/index.js";

// 1. A brand signs a chit for its agent, with a key whose public half it publishes at
//    https://brand.example/.well-known/chit-keys.json.
const brandKey = await generateSigningKey();
const chit = await issue({
  key: brandKey,
  iss: "https://brand.example",
  aud: ["https://agency.example", "https://creator.example"],
  can: [{ do: "sponsor.offer", max: { amountUsd: 800 }, in: { format: ["integration", "short"] }, uses: 1 }],
  exp: new Date(Date.now() + 7 * 864e5),
});

// 2. An agency passes on a narrower copy, signed with its own key, and bound to the key
//    of the agent that will use it: a copy of the chit is useless without that key.
const agencyKey = await generateSigningKey();
const agentKey = await generateSigningKey();
const copy = await narrow(chit, {
  key: agencyKey,
  iss: "https://agency.example",
  aud: ["https://creator.example"],
  can: [{ do: "sponsor.offer", max: { amountUsd: 600 }, in: { format: ["integration"] }, uses: 1 }],
  exp: new Date(Date.now() + 2 * 864e5),
  cnf: await holderClaim(agentKey.publicJwk),
});

// 3. The agent signs a proof for each request with its key. The creator's site checks
//    the chit and the proof in its own code. In production, use
//    wellKnownKeyResolver(), which fetches each issuer's published key set.
const resolveKey = staticKeyResolver({
  "https://brand.example": await keySetDocument([brandKey]),
  "https://agency.example": await keySetDocument([agencyKey]),
});
const request = { do: "sponsor.offer", args: { amountUsd: 550, format: "integration" } };
const creator = "https://creator.example";
const proofFor = (req, key = agentKey) => prove(copy, { key, audience: creator, request: req });
const result = await verify(copy, { audience: creator, request, resolveKey, proof: await proofFor(request) });
console.log(result.ok, result.checks.map((c) => `${c.label} ${c.ok ? "pass" : "fail"}`).join(", "));

const bigger = { ...request, args: { amountUsd: 700, format: "integration" } };
const tooMuch = await verify(copy, { audience: creator, request: bigger, resolveKey, proof: await proofFor(bigger) });
console.log(tooMuch.ok, tooMuch.failed, tooMuch.reason);

// Someone who copied the chit, but not the agent's key, signs with their own.
const stolen = await verify(copy, { audience: creator, request, resolveKey, proof: await proofFor(request, await generateSigningKey()) });
console.log(stolen.ok, stolen.failed, stolen.reason);

// 4. Guard a site action: verify, count the chit's one use, then act.
const guard = createGuard({ origin: creator, resolveKey, requireHolder: true });
const first = await guard.run(copy, request, async () => ({ ok: true, offerId: "SD-0001" }), { proof: await proofFor(request) });
const again = await guard.run(copy, request, async () => ({ ok: true, offerId: "SD-0002" }), { proof: await proofFor(request) });
console.log(first.result.offerId, again.ok, again.reason);
