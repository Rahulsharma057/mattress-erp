const test = require("node:test");
const assert = require("node:assert/strict");
const { computeOutstandingBalance, capRecoveryAmount } = require("../src/utils/employeeAdvanceCalc");

// ---- computeOutstandingBalance ----

test("a single advance with no recovery is fully outstanding", () => {
  const balance = computeOutstandingBalance([{ type: "advance", amount: 5000 }]);
  assert.equal(balance, 5000);
});

test("a recovery reduces the outstanding balance", () => {
  const balance = computeOutstandingBalance([
    { type: "advance", amount: 5000 },
    { type: "recovery", amount: 2000 },
  ]);
  assert.equal(balance, 3000);
});

test("multiple advances and recoveries net out correctly", () => {
  const balance = computeOutstandingBalance([
    { type: "advance", amount: 3000 },
    { type: "advance", amount: 2000 },
    { type: "recovery", amount: 1000 },
    { type: "recovery", amount: 4000 },
  ]);
  assert.equal(balance, 0); // fully recovered, never goes negative
});

test("excludeRelatedSalarySlip leaves out exactly the recovery tied to that slip", () => {
  const slipId = "slip-1";
  const balance = computeOutstandingBalance(
    [
      { type: "advance", amount: 5000 },
      { type: "recovery", amount: 2000, relatedSalarySlip: slipId },
      { type: "recovery", amount: 500, relatedSalarySlip: "slip-2" },
    ],
    { excludeRelatedSalarySlip: slipId }
  );
  assert.equal(balance, 4500); // 5000 - 500 (slip-1's own 2000 recovery is excluded)
});

test("an empty transaction list has zero outstanding", () => {
  assert.equal(computeOutstandingBalance([]), 0);
});

// ---- capRecoveryAmount ----

test("a requested recovery within both limits is applied in full", () => {
  const applied = capRecoveryAmount({ requested: 1000, outstanding: 5000, preliminaryNetPay: 20000 });
  assert.equal(applied, 1000);
});

test("a requested recovery larger than outstanding is capped to outstanding", () => {
  const applied = capRecoveryAmount({ requested: 9000, outstanding: 3000, preliminaryNetPay: 20000 });
  assert.equal(applied, 3000);
});

test("a requested recovery larger than net pay is capped to net pay (never goes negative)", () => {
  const applied = capRecoveryAmount({ requested: 9000, outstanding: 50000, preliminaryNetPay: 1500 });
  assert.equal(applied, 1500);
});

test("zero or no outstanding means zero is recovered regardless of what was requested", () => {
  assert.equal(capRecoveryAmount({ requested: 5000, outstanding: 0, preliminaryNetPay: 20000 }), 0);
});

test("a negative or missing requested amount never recovers anything", () => {
  assert.equal(capRecoveryAmount({ requested: -500, outstanding: 5000, preliminaryNetPay: 20000 }), 0);
  assert.equal(capRecoveryAmount({ requested: undefined, outstanding: 5000, preliminaryNetPay: 20000 }), 0);
});
