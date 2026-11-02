const test = require("node:test");
const assert = require("node:assert/strict");
const {
  computeHeldQuantities, checkWithinHeldQuantity,
  stockDeltaForReturnCondition, stockTransactionTypeForReturnCondition,
} = require("../src/utils/sampleCustody");

const ITEM_A = "item-a";
const VARIANT_1 = "variant-1";
const VARIANT_2 = "variant-2";
const SALESMAN_A = "salesman-a";
const SALESMAN_B = "salesman-b";

test("a plain issue with no returns/transfers is fully held by the original salesman", () => {
  const issue = { _id: "iss-1", salesman: SALESMAN_A, items: [{ item: ITEM_A, variant: VARIANT_1, quantity: 10 }] };
  const held = computeHeldQuantities(issue, [], SALESMAN_A);
  assert.equal(held[`${ITEM_A}:${VARIANT_1}`], 10);
});

test("someone other than the issued salesman holds nothing from it", () => {
  const issue = { _id: "iss-1", salesman: SALESMAN_A, items: [{ item: ITEM_A, variant: VARIANT_1, quantity: 10 }] };
  const held = computeHeldQuantities(issue, [], SALESMAN_B);
  assert.equal(held[`${ITEM_A}:${VARIANT_1}`] || 0, 0);
});

test("a return (any condition) reduces the returning salesman's held quantity", () => {
  const issue = { _id: "iss-1", salesman: SALESMAN_A, items: [{ item: ITEM_A, variant: VARIANT_1, quantity: 10 }] };
  const ret = { type: "return", salesman: SALESMAN_A, items: [{ item: ITEM_A, variant: VARIANT_1, quantity: 4, condition: "unused" }] };
  const held = computeHeldQuantities(issue, [ret], SALESMAN_A);
  assert.equal(held[`${ITEM_A}:${VARIANT_1}`], 6);
});

test("damaged/missing/retained returns reduce custody exactly like unused (custody leaves either way)", () => {
  const issue = { _id: "iss-1", salesman: SALESMAN_A, items: [{ item: ITEM_A, variant: VARIANT_1, quantity: 10 }] };
  const damaged = { type: "return", salesman: SALESMAN_A, items: [{ item: ITEM_A, variant: VARIANT_1, quantity: 3, condition: "damaged" }] };
  const held = computeHeldQuantities(issue, [damaged], SALESMAN_A);
  assert.equal(held[`${ITEM_A}:${VARIANT_1}`], 7);
});

test("a transfer removes custody from the sender and adds it to the recipient", () => {
  const issue = { _id: "iss-1", salesman: SALESMAN_A, items: [{ item: ITEM_A, variant: VARIANT_1, quantity: 10 }] };
  const transfer = { type: "transfer", salesman: SALESMAN_A, toSalesman: SALESMAN_B, items: [{ item: ITEM_A, variant: VARIANT_1, quantity: 6 }] };
  const heldA = computeHeldQuantities(issue, [transfer], SALESMAN_A);
  const heldB = computeHeldQuantities(issue, [transfer], SALESMAN_B);
  assert.equal(heldA[`${ITEM_A}:${VARIANT_1}`], 4);
  assert.equal(heldB[`${ITEM_A}:${VARIANT_1}`], 6);
});

test("multi-hop chain: issue to A, A transfers some to B, B returns some - all net correctly", () => {
  const issue = { _id: "iss-1", salesman: SALESMAN_A, items: [{ item: ITEM_A, variant: VARIANT_1, quantity: 10 }] };
  const transfer = { type: "transfer", salesman: SALESMAN_A, toSalesman: SALESMAN_B, items: [{ item: ITEM_A, variant: VARIANT_1, quantity: 6 }] };
  const bReturn = { type: "return", salesman: SALESMAN_B, items: [{ item: ITEM_A, variant: VARIANT_1, quantity: 2, condition: "unused" }] };
  const related = [transfer, bReturn];
  assert.equal(computeHeldQuantities(issue, related, SALESMAN_A)[`${ITEM_A}:${VARIANT_1}`], 4);
  assert.equal(computeHeldQuantities(issue, related, SALESMAN_B)[`${ITEM_A}:${VARIANT_1}`], 4);
});

test("two different variants of the same item are tracked independently, never merged", () => {
  const issue = {
    _id: "iss-1", salesman: SALESMAN_A,
    items: [
      { item: ITEM_A, variant: VARIANT_1, quantity: 10 },
      { item: ITEM_A, variant: VARIANT_2, quantity: 5 },
    ],
  };
  const ret = { type: "return", salesman: SALESMAN_A, items: [{ item: ITEM_A, variant: VARIANT_1, quantity: 10, condition: "unused" }] };
  const held = computeHeldQuantities(issue, [ret], SALESMAN_A);
  assert.equal(held[`${ITEM_A}:${VARIANT_1}`], 0);
  assert.equal(held[`${ITEM_A}:${VARIANT_2}`], 5);
});

test("checkWithinHeldQuantity passes when the request is within what's held", () => {
  const held = { [`${ITEM_A}:${VARIANT_1}`]: 5 };
  assert.doesNotThrow(() => checkWithinHeldQuantity(held, [{ item: ITEM_A, variant: VARIANT_1, quantity: 5 }]));
});

test("checkWithinHeldQuantity throws when the request exceeds what's held", () => {
  const held = { [`${ITEM_A}:${VARIANT_1}`]: 5 };
  assert.throws(() => checkWithinHeldQuantity(held, [{ item: ITEM_A, variant: VARIANT_1, quantity: 6 }]), /only 5/);
});

test("checkWithinHeldQuantity throws for a line with no held balance at all (never seen from this issue)", () => {
  const held = { [`${ITEM_A}:${VARIANT_1}`]: 5 };
  assert.throws(() => checkWithinHeldQuantity(held, [{ item: ITEM_A, variant: VARIANT_2, quantity: 1 }]), /only 0/);
});

test("floating point tolerance: a request equal to held within epsilon is not rejected", () => {
  const held = { [`${ITEM_A}:${VARIANT_1}`]: 0.1 + 0.2 }; // 0.30000000000000004
  assert.doesNotThrow(() => checkWithinHeldQuantity(held, [{ item: ITEM_A, variant: VARIANT_1, quantity: 0.3 }]));
});

test("stockDeltaForReturnCondition: 'unused' returns the full quantity back to stock", () => {
  assert.equal(stockDeltaForReturnCondition("unused", 5), 5);
});

for (const condition of ["damaged", "missing", "retained"]) {
  test(`stockDeltaForReturnCondition: '${condition}' never adds anything back to stock`, () => {
    assert.equal(stockDeltaForReturnCondition(condition, 5), 0);
  });
}

test("stockTransactionTypeForReturnCondition: 'unused' logs as sample_return", () => {
  assert.equal(stockTransactionTypeForReturnCondition("unused"), "sample_return");
});

for (const condition of ["damaged", "missing", "retained"]) {
  test(`stockTransactionTypeForReturnCondition: '${condition}' logs as sample_written_off`, () => {
    assert.equal(stockTransactionTypeForReturnCondition(condition), "sample_written_off");
  });
}
