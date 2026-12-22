import { test } from "node:test";
import assert from "node:assert/strict";
import { SendOffer } from "../bridge/send-offer.js";
import { registerActions } from "../bridge/bridge-actions.js";
import { LIVE } from "../demo/sites.js";

const OFFER = { brand: "Fernwick Audio", format: "integration", amountUsd: 720 };
const CONTEXT = { callerOrigin: LIVE.brand, slyData: { chit: "a.b.c" } };
const view = () => {
  const seen = {};
  return { seen, showWindow: (v) => { Object.assign(seen, v); return "shown"; } };
};

test("the shared actions: a public read, and a chit-checked write for the two demo partners only", () => {
  const defs = [];
  registerActions({ register: (d) => defs.push(d) });
  assert.deepEqual(defs.map((d) => d.name), ["get_media_kit", "send_offer", "inspect_chit"]);
  const write = defs[1];
  assert.equal(write.effect, "irreversible");
  assert.equal(write.availability, "bridge");
  assert.equal(write.confirmsInWindow, true);
  assert.deepEqual(write.slyData, { reads: ["chit", "chit_proof"] });
  assert.deepEqual(write.callerOrigins, [LIVE.brand, LIVE.agency]);
  assert.ok(!write.callerOrigins.includes("*"));
  assert.ok(!JSON.stringify(defs[0].execute()).match(/floor|minimum/i));
});

test("no chit: the window shows a refusal and nothing is checked", async () => {
  const v = view();
  assert.equal(await SendOffer.start(OFFER, { callerOrigin: LIVE.brand, slyData: {} }, v), "shown");
  assert.match(v.seen.refused.reason, /No chit/);
  assert.equal(v.seen.caller, "fernwick-desk.vercel.app");
});

test("a chit that fails here is refused in the window, with its checks", async () => {
  const v = view();
  const verifyChit = async () => ({ ok: false, reason: "amountUsd 2,000 is more than the 800 this chit allows", failed: "capability", checks: [{ id: "capability", label: "capability", ok: false, detail: "x" }] });
  await SendOffer.start({ ...OFFER, amountUsd: 2000 }, CONTEXT, { ...v, verifyChit });
  assert.equal(v.seen.refused.failed, "capability");
  assert.equal(v.seen.refused.checks.length, 1);
  assert.equal(v.seen.submit, undefined);
});

test("a chit that passes here still goes to the server, which has the last word", async () => {
  const v = view();
  const verifyChit = async (chit, args) => ({ ok: true, checks: [], chit: { issuer: LIVE.brand, signers: [LIVE.brand] }, args });
  await SendOffer.start(OFFER, CONTEXT, { ...v, verifyChit, submit: async () => ({ ok: true }) });
  assert.equal(v.seen.chit, "a.b.c");
  assert.equal(typeof v.seen.submit, "function");
  assert.equal(v.seen.refused, undefined);
});

test("an offer this desk would refuse anyway gets no window", async () => {
  const result = await SendOffer.start({ ...OFFER, format: "podcast" }, CONTEXT, view());
  assert.equal(result.ok, false);
  assert.match(result.reason, /no format/);
});

test("the result for the calling assistant carries the checks in words, never the chit", () => {
  const rules = { brand: "Fernwick Audio", format: "Integrated mention, 60-90 seconds", amountUsd: 720 };
  const ok = SendOffer.result({ ok: true, offer: { offerId: "SD-0007" }, checks: [{ label: "uses", ok: true, detail: "1 of 1" }] }, rules);
  assert.equal(ok.offerId, "SD-0007");
  assert.deepEqual(ok.checks, ["uses: pass, 1 of 1"]);
  assert.match(ok.summary, /\$720/);
  const no = SendOffer.result({ ok: false, reason: "Refused: expired.", failed: "time", checks: [] }, rules);
  assert.equal(no.failed, "time");
  assert.ok(!JSON.stringify({ ok, no }).includes("a.b.c"));
});
