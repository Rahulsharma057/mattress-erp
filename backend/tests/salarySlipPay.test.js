const test = require("node:test");
const assert = require("node:assert/strict");
const { canPaySalarySlip } = require("../src/utils/salarySlipPay");

test("an unpaid slip can be paid", () => {
  assert.deepEqual(canPaySalarySlip({ paymentVoucher: null }), { ok: true });
});

test("an already-paid slip cannot be paid again", () => {
  const r = canPaySalarySlip({ paymentVoucher: "someVoucherId" });
  assert.equal(r.ok, false);
  assert.match(r.error, /already been marked paid/);
});
