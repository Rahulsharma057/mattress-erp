const asyncHandler = require("express-async-handler");
const ExpenseClaim = require("../models/ExpenseClaim");
const Ledger = require("../models/Ledger");
const Voucher = require("../models/Voucher");
const generateBillNumber = require("../utils/generateBillNumber");
const { applyLedgerDelta } = require("./voucherController");
const withTransaction = require("../utils/withTransaction");
const { computeApprovalTransition, canPayExpenseClaim } = require("../utils/expenseClaimApproval");

// Default ledger names seeded by seedMasters.js - used to post the payment voucher once an
// approved expense claim is marked paid (see payExpenseClaim). If a deployment has renamed
// or removed these ledgers, marking a claim paid fails clearly instead of silently skipping -
// the amount can still be recorded manually via a Payment voucher on the Accounts screen.
const CASH_LEDGER_NAME = "Cash Account";
const EXPENSE_LEDGER_NAME = "Staff & Field Expenses";

const createExpenseClaim = asyncHandler(async (req, res) => {
  const salesman = req.user.role === "salesman" ? req.user._id : req.body.salesman;
  const { date, category, amount, receiptUrl, remarks, party } = req.body;
  if (party) {
    const partyDoc = await Ledger.findById(party);
    if (!partyDoc) {
      res.status(400);
      throw new Error("Party not found");
    }
  }
  const claim = await ExpenseClaim.create({ salesman, date, category, amount, receiptUrl, remarks, party: party || undefined });
  res.status(201).json(claim);
});

const getExpenseClaims = asyncHandler(async (req, res) => {
  const filter = {};
  if (req.user.role === "salesman") filter.salesman = req.user._id;
  else if (req.query.salesman) filter.salesman = req.query.salesman;
  if (req.query.status) filter.status = req.query.status;

  const claims = await ExpenseClaim.find(filter)
    .populate("salesman", "name")
    .populate("party", "name")
    .populate("adminApprovedBy", "name")
    .populate("superAdminApprovedBy", "name")
    .populate("paidBy", "name")
    .sort({ date: -1 })
    .limit(500)
    .lean();
  res.json(claims);
});

// @desc Two-level expense claim approval:
//   1. An Admin must approve first (pending -> admin_approved)
//   2. A Super Admin gives the final approval (admin_approved -> approved)
//   A Super Admin acting on a still-PENDING claim performs BOTH stages in this one call
//   (stamping their own id as the admin-approver too) rather than being stuck - a super_admin
//   outranks admin, so there is no reason they should need a separate admin-role user to
//   touch a claim first before they can act on it themselves.
//   Either stage can reject instead, which ends the flow regardless of the other stage.
//   Approval no longer posts any voucher - that only happens once the claim is separately
//   marked paid (see payExpenseClaim below), since "approved" and "actually paid out" are
//   two different real-world events that can happen days apart.
// @route PUT /api/salesman/expense-claims/:id/review
// @body { status: "approved" | "rejected" }
const reviewExpenseClaim = asyncHandler(async (req, res) => {
  const claim = await ExpenseClaim.findById(req.params.id);
  if (!claim) {
    res.status(404);
    throw new Error("Expense claim not found");
  }

  const { status } = req.body;
  const role = req.user.role; // "admin" or "super_admin" (allowRoles already restricts to these)

  if (status === "rejected") {
    if (claim.status === "approved" || claim.status === "rejected") {
      res.status(400);
      throw new Error(`This claim is already '${claim.status}' and cannot be rejected now`);
    }
    claim.status = "rejected";
    claim.rejectedBy = req.user._id;
    claim.rejectedAt = new Date();
    claim.rejectionStage = role === "super_admin" ? "super_admin" : "admin";
    await claim.save();
    return res.json(claim);
  }

  // status === "approved" - enforce the two-stage sequence
  if (role !== "admin" && role !== "super_admin") {
    res.status(403);
    throw new Error("Only Admin or Super Admin can approve expense claims");
  }

  const transition = computeApprovalTransition({ role, status: claim.status });
  if (!transition.ok) {
    res.status(400);
    throw new Error(transition.error);
  }

  if (transition.setAdminStage) {
    claim.adminApprovedBy = req.user._id;
    claim.adminApprovedAt = new Date();
  }
  if (transition.setFinalStage) {
    claim.status = "approved";
    claim.superAdminApprovedBy = req.user._id;
    claim.superAdminApprovedAt = new Date();
  } else {
    claim.status = "admin_approved";
  }
  await claim.save();

  res.json(claim);
});

// @desc Mark an already-approved expense claim as actually paid out - this is what posts
//       the Payment voucher (debits the expense ledger, credits Cash), separately and
//       possibly days after approval. Mirrors how a salesman's field collection posts a
//       Receipt voucher (see visitController.createVisit / collectionController.
//       reviewCollection) - voucher + both ledger legs + the claim's own paid stamp commit
//       together, so a crash partway through can never leave one without the other.
// @route PUT /api/salesman/expense-claims/:id/pay
// @body { remarks? }
const payExpenseClaim = asyncHandler(async (req, res) => {
  const claim = await ExpenseClaim.findById(req.params.id);
  if (!claim) {
    res.status(404);
    throw new Error("Expense claim not found");
  }
  const eligibility = canPayExpenseClaim({ status: claim.status, paymentVoucher: claim.paymentVoucher });
  if (!eligibility.ok) {
    res.status(400);
    throw new Error(eligibility.error);
  }

  const { remarks } = req.body;
  const [cashLedger, expenseLedger] = await Promise.all([
    Ledger.findOne({ name: CASH_LEDGER_NAME }),
    Ledger.findOne({ name: EXPENSE_LEDGER_NAME }),
  ]);
  if (!cashLedger || !expenseLedger) {
    res.status(500);
    throw new Error(`Cannot record payment: "${CASH_LEDGER_NAME}" or "${EXPENSE_LEDGER_NAME}" ledger is not set up. Run the masters seed or create them under Ledger master first.`);
  }

  await withTransaction(async (session) => {
    const voucherNumber = await generateBillNumber(Voucher, "PAY", "voucherNumber");
    const [voucher] = await Voucher.create([{
      voucherType: "payment",
      voucherNumber,
      date: new Date(),
      ledger: expenseLedger._id,
      amount: claim.amount,
      drCr: "debit",
      counterLedger: cashLedger._id,
      narration: `Expense reimbursement - ${claim.category} claim, paid${remarks ? ` (${remarks})` : ""}`,
      source: "expense_approval",
      createdBy: req.user._id,
    }], { session });
    await applyLedgerDelta(expenseLedger._id, claim.amount, "debit", session);
    await applyLedgerDelta(cashLedger._id, claim.amount, "credit", session);
    claim.paymentVoucher = voucher._id;
    claim.paidBy = req.user._id;
    claim.paidAt = new Date();
    claim.paymentRemarks = remarks || undefined;
    await claim.save({ session });
  });

  res.json(claim);
});

module.exports = { createExpenseClaim, getExpenseClaims, reviewExpenseClaim, payExpenseClaim };
