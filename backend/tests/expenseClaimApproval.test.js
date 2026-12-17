const test = require("node:test");
const assert = require("node:assert/strict");
const { computeApprovalTransition, canPayExpenseClaim } = require("../src/utils/expenseClaimApproval");

test("admin approving a pending claim sets only the admin stage", () => {
  const t = computeApprovalTransition({ role: "admin", status: "pending" });
  assert.deepEqual(t, { ok: true, setAdminStage: true, setFinalStage: false });
});

test("admin cannot act on an already admin_approved claim", () => {
  const t = computeApprovalTransition({ role: "admin", status: "admin_approved" });
  assert.equal(t.ok, false);
  assert.match(t.error, /only a pending claim can be admin-approved/);
});

test("super_admin approving an already admin_approved claim only sets the final stage", () => {
  const t = computeApprovalTransition({ role: "super_admin", status: "admin_approved" });
  assert.deepEqual(t, { ok: true, setAdminStage: false, setFinalStage: true });
});

test("THE BUG: super_admin approving a still-PENDING claim must set BOTH stages, not fail", () => {
  const t = computeApprovalTransition({ role: "super_admin", status: "pending" });
  assert.deepEqual(t, { ok: true, setAdminStage: true, setFinalStage: true });
});

test("neither role can re-approve an already approved claim", () => {
  assert.equal(computeApprovalTransition({ role: "super_admin", status: "approved" }).ok, false);
  assert.equal(computeApprovalTransition({ role: "admin", status: "approved" }).ok, false);
});

test("neither role can approve a rejected claim", () => {
  assert.equal(computeApprovalTransition({ role: "super_admin", status: "rejected" }).ok, false);
});

test("a fully approved, unpaid claim can be paid", () => {
  assert.deepEqual(canPayExpenseClaim({ status: "approved", paymentVoucher: null }), { ok: true });
});

test("a pending claim cannot be paid", () => {
  const r = canPayExpenseClaim({ status: "pending", paymentVoucher: null });
  assert.equal(r.ok, false);
  assert.match(r.error, /must be fully approved/);
});

test("an admin_approved-only claim cannot be paid yet", () => {
  assert.equal(canPayExpenseClaim({ status: "admin_approved", paymentVoucher: null }).ok, false);
});

test("an already-paid claim cannot be paid again", () => {
  const r = canPayExpenseClaim({ status: "approved", paymentVoucher: "someVoucherId" });
  assert.equal(r.ok, false);
  assert.match(r.error, /already been marked paid/);
});
