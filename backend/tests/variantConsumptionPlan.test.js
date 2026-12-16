const test = require("node:test");
const assert = require("node:assert/strict");
const { buildVariantConsumptionPlan } = require("../src/utils/variantConsumptionPlan");

test("a single variant with enough stock covers the whole requirement", () => {
  const { allocations, unattributedQty } = buildVariantConsumptionPlan(
    [{ _id: "v1", stockQty: 100 }], 30,
  );
  assert.deepEqual(allocations, [{ variantId: "v1", quantity: 30 }]);
  assert.equal(unattributedQty, 0);
});

test("spills over into the next variant, oldest first, when the first doesn't have enough", () => {
  const { allocations, unattributedQty } = buildVariantConsumptionPlan(
    [{ _id: "old", stockQty: 10 }, { _id: "new", stockQty: 50 }], 30,
  );
  assert.deepEqual(allocations, [{ variantId: "old", quantity: 10 }, { variantId: "new", quantity: 20 }]);
  assert.equal(unattributedQty, 0);
});

test("a variant with zero stock is skipped entirely, not allocated a zero-quantity entry", () => {
  const { allocations } = buildVariantConsumptionPlan(
    [{ _id: "empty", stockQty: 0 }, { _id: "has-stock", stockQty: 50 }], 20,
  );
  assert.deepEqual(allocations, [{ variantId: "has-stock", quantity: 20 }]);
});

test("exhausting every variant leaves the remainder as unattributed, never allocated to a variant that doesn't have it", () => {
  const { allocations, unattributedQty } = buildVariantConsumptionPlan(
    [{ _id: "v1", stockQty: 10 }, { _id: "v2", stockQty: 5 }], 30,
  );
  assert.deepEqual(allocations, [{ variantId: "v1", quantity: 10 }, { variantId: "v2", quantity: 5 }]);
  assert.equal(unattributedQty, 15);
});

test("no variants at all - everything is unattributed (falls back to Item-only decrement)", () => {
  const { allocations, unattributedQty } = buildVariantConsumptionPlan([], 25);
  assert.deepEqual(allocations, []);
  assert.equal(unattributedQty, 25);
});

test("zero quantity needed allocates nothing", () => {
  const { allocations, unattributedQty } = buildVariantConsumptionPlan(
    [{ _id: "v1", stockQty: 100 }], 0,
  );
  assert.deepEqual(allocations, []);
  assert.equal(unattributedQty, 0);
});
