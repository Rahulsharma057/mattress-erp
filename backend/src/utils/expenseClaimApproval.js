// Given the claim's CURRENT status and the acting user's role, decides what stage
// transition an "approve" action should perform. A super_admin acting on a still-PENDING
// claim performs BOTH stages in this one decision (stamping themselves as the admin-approver
// too) instead of being stuck with no way to ever satisfy the admin checkpoint themselves -
// see expenseClaimController.reviewExpenseClaim, where this used to unconditionally throw
// "needs Admin approval first" for every super_admin call, no matter who was calling.
const computeApprovalTransition = ({ role, status }) => {
  if (status === "approved" || status === "rejected") {
    return { ok: false, error: `This claim is already '${status}' and cannot be approved again` };
  }
  if (role === "admin") {
    if (status !== "pending") {
      return { ok: false, error: `This claim is at '${status}' stage - only a pending claim can be admin-approved` };
    }
    return { ok: true, setAdminStage: true, setFinalStage: false };
  }
  // role === "super_admin": final stage always; the admin stage too, if nobody's done it yet.
  return { ok: true, setAdminStage: status === "pending", setFinalStage: true };
};

// A claim can only be marked paid once it's fully approved, and only once - paying it a
// second time would double-post the Payment voucher.
const canPayExpenseClaim = ({ status, paymentVoucher }) => {
  if (status !== "approved") {
    return { ok: false, error: `This claim is '${status}' - it must be fully approved before it can be marked paid` };
  }
  if (paymentVoucher) {
    return { ok: false, error: "This claim has already been marked paid" };
  }
  return { ok: true };
};

module.exports = { computeApprovalTransition, canPayExpenseClaim };
