// Server-side idempotency for Sales/Purchase Bill creation - see controllers/
// salesBillController.createSalesBill and controllers/purchaseBillController.createPurchaseBill.
//
// Design: the client optionally sends a stable key (header `Idempotency-Key`, or body field
// `idempotencyKey` as a fallback) it generates once per logical "create this bill" action
// (e.g. when the create button is first clicked) and resends unchanged on every retry of that
// SAME action (double-click, network retry, etc.) - a genuinely new bill the user creates
// afterward must use a NEW key. The key is stored on the created document with a database-
// level UNIQUE SPARSE index (see models/SalesBill.js / PurchaseBill.js) - sparse so documents
// with no key (every existing caller, unaffected) never collide with each other, and unique
// so two concurrent requests racing to insert the SAME new key can only ever have one winner,
// enforced by MongoDB itself, not by any in-process lock this server could lose track of.
//
// A request's "payload hash" - the fields that materially define what's being posted - is
// stored alongside the key, so a key reused with a DIFFERENT request is rejected (409) rather
// than silently returning the wrong bill, while a key reused with the SAME request transparently
// returns the original bill without re-validating stock/credit or re-posting anything.
const crypto = require("crypto");

// Recursively sorts object keys at EVERY nesting level before serializing, so the same
// logical payload always hashes identically regardless of key order anywhere inside it -
// including inside `items`, which is where this actually matters (two bills with the same
// top-level fields but different line items/quantities must never hash the same).
//
// NOTE: `JSON.stringify(obj, Object.keys(obj).sort())` looks like it would do this but does
// NOT - passing an array as JSON.stringify's second argument treats it as a single property
// allow-list applied at EVERY level of the object, not just the top level, so any nested key
// not in that top-level list (e.g. `item`, `quantity` inside `items`) is silently dropped
// from the output entirely. That bug would have made two materially different bills (same
// party, different item lines) hash identically - caught by this file's own regression test.
const stableStringify = (value) => {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  const keys = Object.keys(value).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(value[k])}`).join(",")}}`;
};

const hashPayload = (payload) => {
  return crypto.createHash("sha256").update(stableStringify(payload)).digest("hex");
};

// Reads the idempotency key the client sent, if any - header takes precedence (the standard
// REST convention), body field is a fallback for a caller that can't easily set a custom
// header. Returns undefined (not the empty string) when none was sent, so `idempotencyKey:
// undefined` in a `.create()` call correctly leaves the field unset rather than storing "".
const readIdempotencyKey = (req) => {
  const fromHeader = req.header("Idempotency-Key");
  const key = fromHeader || req.body?.idempotencyKey;
  return key ? String(key).trim() : undefined;
};

// Looks up whether `idempotencyKey` was already used on this Model (SalesBill vs PurchaseBill
// are separate collections/indexes, so a key can never collide across operation types).
// @returns { requestHash, existing: null } for a genuinely new key - the caller should
//   proceed to create, storing `requestHash` alongside the key.
// @returns { requestHash, existing: <doc> } when the SAME key + SAME payload was already
//   used - the caller must return `existing` as-is, never re-post anything.
// @throws an Error with `.isIdempotencyConflict = true` when the SAME key was used with a
//   DIFFERENT payload - the caller should respond 409, not create or retry anything.
const findIdempotentReplay = async (Model, idempotencyKey, payload) => {
  const requestHash = hashPayload(payload);
  if (!idempotencyKey) return { requestHash, existing: null };

  const existing = await Model.findOne({ idempotencyKey });
  if (!existing) return { requestHash, existing: null };

  if (existing.idempotencyRequestHash !== requestHash) {
    const err = new Error("This idempotency key was already used for a different request. Use a new key for a genuinely different bill.");
    err.isIdempotencyConflict = true;
    throw err;
  }
  return { requestHash, existing };
};

// True when a MongoDB write failed because of OUR idempotencyKey unique index specifically
// (code 11000 = duplicate key), as opposed to some other unrelated unique-index violation
// (e.g. a bill-number collision) that happens to fire during the same insert.
const isIdempotencyKeyConflict = (err) => !!err && err.code === 11000 && /idempotencyKey/.test(err.message || err.errmsg || "");

module.exports = { hashPayload, readIdempotencyKey, findIdempotentReplay, isIdempotencyKeyConflict };
