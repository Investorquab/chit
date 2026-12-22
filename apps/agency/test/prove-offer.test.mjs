// prove_offer signs the chit the assistant will send. On Hopwell's page that is the copy
// sign_copy put in the assistant's private context, not the chit the page started with.
// A real model run found the proof made over the page's chit: refused at holder.

import { test } from "node:test";
import assert from "node:assert/strict";
import { LenaDesk } from "../demo/lena-desk.js";
import { HolderKey } from "../demo/holder-key.js";
import { checkProof, holderClaim } from "../lib/chit/index.js";
import { SITES } from "../demo/sites.js";

const request = (amountUsd) => ({ do: "sponsor.offer", args: { creator: "lenatechreviews", format: "integration", amountUsd } });

test("the proof covers the chit in the assistant's context, not the page's", async () => {
  const engine = { slyData: { chit: "page.chit.fernwick" } };
  const result = await LenaDesk.proveForAgent(engine, { format: "integration", amountUsd: 600 }, "copy.chit.hopwell");
  assert.equal(result.ok, true);
  const { jkt } = await holderClaim((await HolderKey.get()).publicJwk);
  const ok = await checkProof(result.sly_data.chit_proof, { jkt, chit: "copy.chit.hopwell", audience: SITES.creator, request: request(600), now: Math.floor(Date.now() / 1000) });
  assert.equal(ok.ok, true, ok.reason);
  const wrong = await checkProof(result.sly_data.chit_proof, { jkt, chit: "page.chit.fernwick", audience: SITES.creator, request: request(600), now: Math.floor(Date.now() / 1000) });
  assert.equal(wrong.reason, "the proof was made for another chit");
});

test("with no chit in the assistant's context, the page's chit is proved", async () => {
  const engine = { slyData: { chit: "page.chit.fernwick" } };
  const result = await LenaDesk.proveForAgent(engine, { format: "integration", amountUsd: 600 });
  assert.equal(result.ok, true);
  assert.equal(engine.slyData.chit_proof, result.sly_data.chit_proof);
});
