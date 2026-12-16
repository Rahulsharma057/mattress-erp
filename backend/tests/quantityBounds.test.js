const test = require("node:test");
const assert = require("node:assert/strict");
const { lineKey, checkQuantityBound, computeAvailability } = require("../src/utils/quantityBounds");

const ITEM_A = "item-a";
const VARIANT_1 = "variant-1";
const VARIANT_2 = "variant-2";

test("lineKey combines item and variant into one composite key", () => {
  assert.equal(lineKey({ item: ITEM_A, variant: VARIANT_1 }), `${ITEM_A}:${VARIANT_1}`);
});

test("lineKey uses 'none' for a line with no variant, never merging it with a real variant", () => {
  assert.equal(lineKey({ item: ITEM_A }), `${ITEM_A}:none`);
});

test("checkQuantityBound allows a request within what's available with no prior consumption", () => {
  const source = [{ item: ITEM_A, variant: VARIANT_1, quantity: 10 }];
  assert.doesNotThrow(() => checkQuantityBound(source, [], [{ item: ITEM_A, variant: VARIANT_1, quantity: 10 }]));
});

test("checkQuantityBound rejects a request exceeding what's available", () => {
  const source = [{ item: ITEM_A, variant: VARIANT_1, quantity: 10 }];
  assert.throws(() => checkQuantityBound(source, [], [{ item: ITEM_A, variant: VARIANT_1, quantity: 11 }]), /only 10/);
});

test("checkQuantityBound nets off prior consumptions from multiple earlier documents", () => {
  const source = [{ item: ITEM_A, variant: VARIANT_1, quantity: 10 }];
  const prior = [
    [{ item: ITEM_A, variant: VARIANT_1, quantity: 3 }],
    [{ item: ITEM_A, variant: VARIANT_1, quantity: 4 }],
  ];
  assert.doesNotThrow(() => checkQuantityBound(source, prior, [{ item: ITEM_A, variant: VARIANT_1, quantity: 3 }]));
  assert.throws(() => checkQuantityBound(source, prior, [{ item: ITEM_A, variant: VARIANT_1, quantity: 4 }]), /only 3/);
});

test("checkQuantityBound never merges two different variants of the same item", () => {
  const source = [
    { item: ITEM_A, variant: VARIANT_1, quantity: 10 },
    { item: ITEM_A, variant: VARIANT_2, quantity: 2 },
  ];
  const prior = [[{ item: ITEM_A, variant: VARIANT_1, quantity: 10 }]]; // variant 1 fully consumed
  // variant 2 must still have its own full 2 available, unaffected by variant 1 being spent
  assert.doesNotThrow(() => checkQuantityBound(source, prior, [{ item: ITEM_A, variant: VARIANT_2, quantity: 2 }]));
  assert.throws(() => checkQuantityBound(source, prior, [{ item: ITEM_A, variant: VARIANT_1, quantity: 1 }]), /only 0/);
});

test("checkQuantityBound rejects a line for an item/variant never on the source document", () => {
  const source = [{ item: ITEM_A, variant: VARIANT_1, quantity: 10 }];
  assert.throws(() => checkQuantityBound(source, [], [{ item: ITEM_A, variant: VARIANT_2, quantity: 1 }]), /never on the source document/);
});

test("checkQuantityBound tolerates floating-point rounding at the exact boundary", () => {
  const source = [{ item: ITEM_A, variant: VARIANT_1, quantity: 0.1 + 0.2 }]; // 0.30000000000000004
  assert.doesNotThrow(() => checkQuantityBound(source, [], [{ item: ITEM_A, variant: VARIANT_1, quantity: 0.3 }]));
});

test("computeAvailability reports the correct remaining amount per line directly", () => {
  const source = [{ item: ITEM_A, variant: VARIANT_1, quantity: 10 }];
  const prior = [[{ item: ITEM_A, variant: VARIANT_1, quantity: 4 }]];
  const { availableByLine, remainingByLine } = computeAvailability(source, prior);
  const key = lineKey({ item: ITEM_A, variant: VARIANT_1 });
  assert.equal(availableByLine[key], 10);
  assert.equal(remainingByLine[key], 6);
});

test("computeAvailability with no prior consumption returns the full available amount as remaining", () => {
  const source = [{ item: ITEM_A, variant: VARIANT_1, quantity: 7 }];
  const { remainingByLine } = computeAvailability(source, []);
  assert.equal(remainingByLine[lineKey({ item: ITEM_A, variant: VARIANT_1 })], 7);
});
