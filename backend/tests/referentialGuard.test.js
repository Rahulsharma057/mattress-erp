const test = require("node:test");
const assert = require("node:assert/strict");
const { findReferenceBlockers, buildDeleteBlockMessage } = require("../src/utils/referentialGuard");

// A fake "model" only ever needs `.countDocuments` - no real database required to test the
// counting/aggregation logic itself.
const fakeModel = (count) => ({ countDocuments: async () => count });

test("no blockers when nothing references the record", async () => {
  const blockers = await findReferenceBlockers([
    { model: fakeModel(0), query: {}, label: "Sales Bill(s)" },
    { model: fakeModel(0), query: {}, label: "Voucher(s)" },
  ]);
  assert.deepEqual(blockers, []);
});

test("a single referencing collection is reported with its count", async () => {
  const blockers = await findReferenceBlockers([
    { model: fakeModel(3), query: {}, label: "Sales Bill(s)" },
    { model: fakeModel(0), query: {}, label: "Voucher(s)" },
  ]);
  assert.deepEqual(blockers, ["3 Sales Bill(s)"]);
});

test("multiple referencing collections are all reported", async () => {
  const blockers = await findReferenceBlockers([
    { model: fakeModel(3), query: {}, label: "Sales Bill(s)" },
    { model: fakeModel(2), query: {}, label: "Voucher(s)" },
    { model: fakeModel(0), query: {}, label: "Collection(s)" },
  ]);
  assert.deepEqual(blockers, ["3 Sales Bill(s)", "2 Voucher(s)"]);
});

test("an empty blocker list produces no block message (safe to delete)", () => {
  assert.equal(buildDeleteBlockMessage("Ledger", []), null);
});

test("a non-empty blocker list produces a clear, specific block message", () => {
  const message = buildDeleteBlockMessage("Ledger", ["3 Sales Bill(s)", "2 Voucher(s)"]);
  assert.match(message, /Cannot delete this Ledger/);
  assert.match(message, /3 Sales Bill\(s\)/);
  assert.match(message, /2 Voucher\(s\)/);
});
