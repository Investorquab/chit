import { test } from "node:test";
import assert from "node:assert/strict";
import { SponsorDesk } from "../script.js";

test("a valid offer is recorded and numbered", () => {
  const desk = new SponsorDesk();
  const offer = desk.sendOffer({ brand: "Northbeam Audio", format: "integration", amountUsd: 720 });
  assert.equal(offer.ok, true);
  assert.equal(offer.offerId, "SD-0001");
  assert.equal(desk.getState().offers.length, 1);
});

test("an unknown format is refused without recording anything", () => {
  const desk = new SponsorDesk();
  const result = desk.sendOffer({ brand: "Northbeam Audio", format: "podcast", amountUsd: 720 });
  assert.equal(result.ok, false);
  assert.equal(result.field, "format");
  assert.equal(desk.getState().offers.length, 0);
});

test("amounts outside $1 to $100,000 are refused", () => {
  const desk = new SponsorDesk();
  for (const amountUsd of [0, -5, 100001, Number.NaN]) {
    assert.equal(desk.checkOffer({ brand: "X", format: "short", amountUsd }).ok, false);
  }
});

test("the public state never carries a floor price", () => {
  const state = JSON.stringify(new SponsorDesk().getState()).toLowerCase();
  assert.equal(state.includes("floor"), false);
});
