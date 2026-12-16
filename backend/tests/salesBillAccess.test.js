const test = require("node:test");
const assert = require("node:assert/strict");
const { resolveDealerBillFilter, dealerOwnsBill } = require("../src/utils/salesBillAccess");

test("a non-dealer role gets no list filter (sees every bill the rest of the controller lets through)", () => {
  assert.deepEqual(resolveDealerBillFilter("admin", null), {});
  assert.deepEqual(resolveDealerBillFilter("salesman", "some-ledger"), {});
});

test("a dealer's list filter is forced to their own linked ledger", () => {
  assert.deepEqual(resolveDealerBillFilter("dealer", "ledger-123"), { party: "ledger-123" });
});

test("a dealer with no linked ledger gets a filter that matches nothing, not everyone", () => {
  assert.deepEqual(resolveDealerBillFilter("dealer", null), { party: null });
});

test("a non-dealer role always owns the bill (no restriction applies)", () => {
  assert.equal(dealerOwnsBill("admin", null, "any-party-id"), true);
  assert.equal(dealerOwnsBill("super_admin", "ledger-123", "different-party-id"), true);
});

test("a dealer owns a bill whose party matches their own linked ledger", () => {
  assert.equal(dealerOwnsBill("dealer", "ledger-123", "ledger-123"), true);
});

test("a dealer does NOT own a bill belonging to a different party", () => {
  assert.equal(dealerOwnsBill("dealer", "ledger-123", "ledger-456"), false);
});

test("a dealer with no linked ledger owns nothing, even if a billPartyId is somehow supplied", () => {
  assert.equal(dealerOwnsBill("dealer", null, "ledger-456"), false);
});

test("a dealer is rejected if the bill has no party at all (defensive - should never happen, party is required)", () => {
  assert.equal(dealerOwnsBill("dealer", "ledger-123", null), false);
});
