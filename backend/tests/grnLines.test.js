const test = require("node:test");
const assert = require("node:assert/strict");
const { resolveLineVariantFromGRN } = require("../src/utils/grnLines");

const ITEM_A = "item-a";
const ITEM_B = "item-b";
const VARIANT_1 = "variant-1";
const VARIANT_2 = "variant-2";

test("resolves to the GRN's own variant when the item appears exactly once, no variant specified", () => {
  const grnItems = [{ item: ITEM_A, variant: VARIANT_1, quantity: 10 }];
  const result = resolveLineVariantFromGRN({ item: ITEM_A }, grnItems);
  assert.equal(result, VARIANT_1);
});

test("resolves to the explicitly named variant when the GRN has multiple sizes of the same item", () => {
  const grnItems = [
    { item: ITEM_A, variant: VARIANT_1, quantity: 10 },
    { item: ITEM_A, variant: VARIANT_2, quantity: 5 },
  ];
  const result = resolveLineVariantFromGRN({ item: ITEM_A, variant: VARIANT_2 }, grnItems);
  assert.equal(result, VARIANT_2);
});

test("throws when the item was never on the GRN at all", () => {
  const grnItems = [{ item: ITEM_A, variant: VARIANT_1, quantity: 10 }];
  assert.throws(() => resolveLineVariantFromGRN({ item: ITEM_B }, grnItems), /never received/);
});

test("throws when an explicit variant doesn't match any GRN line for that item", () => {
  const grnItems = [{ item: ITEM_A, variant: VARIANT_1, quantity: 10 }];
  assert.throws(() => resolveLineVariantFromGRN({ item: ITEM_A, variant: VARIANT_2 }, grnItems), /does not match/);
});

test("throws (asks to disambiguate) when multiple sizes exist and none was specified", () => {
  const grnItems = [
    { item: ITEM_A, variant: VARIANT_1, quantity: 10 },
    { item: ITEM_A, variant: VARIANT_2, quantity: 5 },
  ];
  assert.throws(() => resolveLineVariantFromGRN({ item: ITEM_A }, grnItems), /more than one size/);
});

test("different items on the same GRN are each resolved independently", () => {
  const grnItems = [
    { item: ITEM_A, variant: VARIANT_1, quantity: 10 },
    { item: ITEM_B, variant: VARIANT_2, quantity: 3 },
  ];
  assert.equal(resolveLineVariantFromGRN({ item: ITEM_A }, grnItems), VARIANT_1);
  assert.equal(resolveLineVariantFromGRN({ item: ITEM_B }, grnItems), VARIANT_2);
});
