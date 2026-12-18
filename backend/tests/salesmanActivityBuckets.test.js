const test = require("node:test");
const assert = require("node:assert/strict");
const { buildMonthBuckets, monthKey } = require("../src/utils/salesmanActivityBuckets");

test("builds N month buckets ending at the given month, oldest first", () => {
  const buckets = buildMonthBuckets(3, new Date(2026, 2, 15)); // March 2026 (0-indexed month 2)
  assert.deepEqual(buckets, [
    { year: 2026, month: 1 },
    { year: 2026, month: 2 },
    { year: 2026, month: 3 },
  ]);
});

test("buckets correctly roll back across a year boundary", () => {
  const buckets = buildMonthBuckets(3, new Date(2026, 1, 1)); // February 2026
  assert.deepEqual(buckets, [
    { year: 2025, month: 12 },
    { year: 2026, month: 1 },
    { year: 2026, month: 2 },
  ]);
});

test("monthKey pads single-digit months", () => {
  assert.equal(monthKey(2026, 1), "2026-01");
  assert.equal(monthKey(2026, 12), "2026-12");
});
