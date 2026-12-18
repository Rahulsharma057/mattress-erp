// A salary slip can only be marked paid once - paying it a second time would double-post the
// Payment voucher. Mirrors expenseClaimApproval.canPayExpenseClaim's guard shape.
const canPaySalarySlip = ({ paymentVoucher }) => {
  if (paymentVoucher) {
    return { ok: false, error: "This salary slip has already been marked paid" };
  }
  return { ok: true };
};

module.exports = { canPaySalarySlip };
