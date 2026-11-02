// Regression tests for server-side idempotency on Sales/Purchase Bill creation (see
// utils/idempotency.js and controllers/salesBillController.createSalesBill /
// purchaseBillController.createPurchaseBill). True end-to-end concurrency (two simultaneous
// HTTP requests racing on the same key) is additionally verified live against the real dev
// DB - see the session's verification notes; this file covers the pure/mockable logic with
// node:test's built-in DB-free mocking.
const test = require("node:test");
const assert = require("node:assert/strict");
const { hashPayload, findIdempotentReplay, isIdempotencyKeyConflict } = require("../src/utils/idempotency");

// ---- hashPayload ----

test("the same payload hashes identically regardless of key order", () => {
  const a = hashPayload({ party: "p1", items: [{ item: "i1", quantity: 2 }], billType: "sales_bill" });
  const b = hashPayload({ billType: "sales_bill", items: [{ item: "i1", quantity: 2 }], party: "p1" });
  assert.equal(a, b);
});

test("a materially different payload hashes differently", () => {
  const a = hashPayload({ party: "p1", items: [{ item: "i1", quantity: 2 }] });
  const b = hashPayload({ party: "p1", items: [{ item: "i1", quantity: 3 }] }); // different quantity
  assert.notEqual(a, b);
});

// ---- isIdempotencyKeyConflict ----

test("recognizes our own idempotencyKey unique-index violation", () => {
  assert.equal(isIdempotencyKeyConflict({ code: 11000, message: "E11000 duplicate key error ... idempotencyKey_1 dup key" }), true);
});

test("does not misidentify an unrelated unique-index violation (e.g. billNumber) as an idempotency conflict", () => {
  assert.equal(isIdempotencyKeyConflict({ code: 11000, message: "E11000 duplicate key error ... billNumber_1 dup key" }), false);
});

test("does not misidentify a non-duplicate-key error at all", () => {
  assert.equal(isIdempotencyKeyConflict({ code: 121, message: "validation failed" }), false);
  assert.equal(isIdempotencyKeyConflict(null), false);
});

// ---- findIdempotentReplay (DB-free via a minimal mock Model) ----

const mockModel = (existingDoc) => ({
  findOne: async () => existingDoc,
  calls: [],
});

test("no key given: never queries the database, always treated as a genuinely new request", async () => {
  let queried = false;
  const Model = { findOne: async () => { queried = true; return null; } };
  const result = await findIdempotentReplay(Model, undefined, { party: "p1" });
  assert.equal(queried, false, "must not query the DB at all when there's no key to look up");
  assert.equal(result.existing, null);
  assert.ok(result.requestHash);
});

test("a genuinely new key (no existing document) is treated as a fresh request to proceed with", async () => {
  const Model = mockModel(null);
  const result = await findIdempotentReplay(Model, "key-123", { party: "p1" });
  assert.equal(result.existing, null);
  assert.ok(result.requestHash);
});

test("same key + same payload: returns the existing document as a replay, not a conflict", async () => {
  const payload = { party: "p1", items: [{ item: "i1", quantity: 2 }] };
  const requestHash = hashPayload(payload);
  const existingDoc = { _id: "bill1", idempotencyRequestHash: requestHash };
  const Model = mockModel(existingDoc);
  const result = await findIdempotentReplay(Model, "key-123", payload);
  assert.equal(result.existing, existingDoc);
});

test("same key + DIFFERENT payload: throws a conflict, never returns the mismatched document", async () => {
  const originalPayload = { party: "p1", items: [{ item: "i1", quantity: 2 }] };
  const differentPayload = { party: "p1", items: [{ item: "i1", quantity: 99 }] };
  const existingDoc = { _id: "bill1", idempotencyRequestHash: hashPayload(originalPayload) };
  const Model = mockModel(existingDoc);
  await assert.rejects(
    () => findIdempotentReplay(Model, "key-123", differentPayload),
    (err) => err.isIdempotencyConflict === true,
  );
});

test("two DIFFERENT keys for the same party/items are never conflated - both proceed as new", async () => {
  const payload = { party: "p1", items: [{ item: "i1", quantity: 2 }] };
  const ModelA = mockModel(null); // key "A" has never been used
  const ModelB = mockModel(null); // key "B" has never been used either
  const resultA = await findIdempotentReplay(ModelA, "key-A", payload);
  const resultB = await findIdempotentReplay(ModelB, "key-B", payload);
  assert.equal(resultA.existing, null);
  assert.equal(resultB.existing, null);
  assert.equal(resultA.requestHash, resultB.requestHash, "identical legitimate bills should still hash the same - only the KEY distinguishes separate submissions");
});
