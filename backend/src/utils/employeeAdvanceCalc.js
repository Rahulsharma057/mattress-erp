// Pure, DB-free math for Employee Advance outstanding balances and the recovery cap applied
// when a Salary Slip is generated - kept dependency-free so it's trivially unit-testable.

// Sums a list of EmployeeAdvance transactions (type: "advance" | "recovery") into a single
// outstanding balance. Pass `excludeRelatedSalarySlip` (a SalarySlip id) to leave out one
// already-recorded recovery tied to that slip - needed when RE-generating the same slip, so
// its old recovery is first "given back" before the new recovery amount is capped against
// outstanding, instead of double-counting the same slip's recovery twice.
const computeOutstandingBalance = (transactions, { excludeRelatedSalarySlip } = {}) => {
  let balance = 0;
  for (const t of transactions) {
    if (excludeRelatedSalarySlip && t.relatedSalarySlip && String(t.relatedSalarySlip) === String(excludeRelatedSalarySlip)) {
      continue;
    }
    balance += t.type === "advance" ? t.amount : -t.amount;
  }
  return Math.max(0, Math.round(balance));
};

// A requested recovery can never exceed what's actually outstanding, and can never push net
// pay below zero - capped to whichever of those two limits is smaller (and never negative,
// regardless of what was requested).
const capRecoveryAmount = ({ requested, outstanding, preliminaryNetPay }) => {
  const req = Math.max(0, Number(requested) || 0);
  const cap = Math.max(0, Math.min(Number(outstanding) || 0, Number(preliminaryNetPay) || 0));
  return Math.round(Math.min(req, cap));
};

module.exports = { computeOutstandingBalance, capRecoveryAmount };
