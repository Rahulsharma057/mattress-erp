const test = require("node:test");
const assert = require("node:assert/strict");
const { isWithinDeleteGraceWindow } = require("../src/utils/voucherDeleteGuard");

// Built relative to a fixed `now` using local-calendar-day arithmetic (not raw UTC millis),
// so these assertions hold no matter which timezone the test runner's machine is in - the
// function itself deliberately uses the LOCAL calendar day (see voucherDeleteGuard.js), so the
// tests must reason in local days too.
const now = new Date(2026, 10, 20, 18, 0, 0); // Nov 20, 2026, 6pm local
const startOfToday = new Date(2026, 10, 20, 0, 0, 0);
const endOfYesterday = new Date(2026, 10, 19, 23, 59, 59);
const aMonthAgo = new Date(2026, 9, 20, 9, 0, 0);

test("a voucher created earlier today is still within the grace window", () => {
  const createdAt = new Date(2026, 10, 20, 9, 15, 0);
  assert.equal(isWithinDeleteGraceWindow(createdAt, now), true);
});

test("a voucher created yesterday is outside the grace window", () => {
  assert.equal(isWithinDeleteGraceWindow(endOfYesterday, now), false);
});

test("a voucher created a month ago is outside the grace window", () => {
  assert.equal(isWithinDeleteGraceWindow(aMonthAgo, now), false);
});

test("a voucher created at exactly midnight today is still within the grace window", () => {
  assert.equal(isWithinDeleteGraceWindow(startOfToday, now), true);
});
