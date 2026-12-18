const asyncHandler = require("express-async-handler");
const Employee = require("../models/Employee");
const Attendance = require("../models/Attendance");
const SalarySlip = require("../models/SalarySlip");
const EmployeeAdvance = require("../models/EmployeeAdvance");
const Ledger = require("../models/Ledger");
const Voucher = require("../models/Voucher");
const generateBillNumber = require("../utils/generateBillNumber");
const { applyLedgerDelta } = require("./voucherController");
const withTransaction = require("../utils/withTransaction");
const { computeSalary } = require("../services/salaryCalc");
const { computeOutstandingBalance, capRecoveryAmount } = require("../utils/employeeAdvanceCalc");
const { generateSalarySlipPDF } = require("../services/pdfGenerator");
const { uploadToCloudinary } = require("../config/cloudinary");
const { resolveEmployeeFilter } = require("../utils/ownershipScope");
const { canPaySalarySlip } = require("../utils/salarySlipPay");

const SALARY_PRIVILEGED_ROLES = ["super_admin", "admin"];

// Same reasoning as expenseClaimController's CASH_LEDGER_NAME/EXPENSE_LEDGER_NAME: a fixed
// pair of ledger names a salary payment always posts against. If a deployment has renamed or
// removed these ledgers, marking a slip paid fails clearly instead of silently skipping - the
// amount can still be recorded manually via a Payment voucher on the Accounts screen.
const CASH_LEDGER_NAME = "Cash Account";
const SALARY_LEDGER_NAME = "Salaries & Wages";

// @desc Generate (or re-generate) a salary slip for one employee for a given month/year
// @route POST /api/salary-slips/generate
// @body { employee, month, year, overtimeRatePerHour, allowances, deductions }
const generateSalarySlip = asyncHandler(async (req, res) => {
  const { employee: employeeId, month, year, overtimeRatePerHour = 0, allowances = [], deductions = [], recoveryAmount = 0 } = req.body;

  const employee = await Employee.findById(employeeId);
  if (!employee) {
    res.status(404);
    throw new Error("Employee not found");
  }

  const start = new Date(year, month - 1, 1);
  const end = new Date(year, month, 0, 23, 59, 59);
  const logs = await Attendance.find({ employee: employeeId, date: { $gte: start, $lte: end } });

  const totalDays = new Date(year, month, 0).getDate(); // days in that month
  const presentDays = logs.reduce((sum, l) => {
    if (l.status === "present") return sum + 1;
    if (l.status === "half_day") return sum + 0.5;
    return sum;
  }, 0);
  const overtimeHours = logs.reduce((sum, l) => sum + (l.overtimeHours || 0), 0);

  // Computed WITHOUT any advance recovery first - the recovery can never push net pay
  // negative, and that cap can only be known once the "normal" net pay is known.
  const preliminaryCalc = computeSalary({
    basicPay: employee.basicPay, totalDays, presentDays, overtimeHours, overtimeRatePerHour, allowances, deductions,
  });

  // If this is a RE-generate of an already-existing slip, exclude its own prior recovery
  // from "outstanding" first - otherwise regenerating the same month would count that
  // earlier recovery against the employee twice before re-applying the new amount.
  const existingSlip = await SalarySlip.findOne({ employee: employeeId, month, year }).select("_id").lean();
  const priorTransactions = await EmployeeAdvance.find({ employee: employeeId }).lean();
  const outstandingBeforeThisSlip = computeOutstandingBalance(priorTransactions, {
    excludeRelatedSalarySlip: existingSlip?._id,
  });

  const appliedRecovery = capRecoveryAmount({
    requested: recoveryAmount, outstanding: outstandingBeforeThisSlip, preliminaryNetPay: preliminaryCalc.netPay,
  });

  const finalDeductions = appliedRecovery > 0
    ? [...deductions, { label: "Advance Recovery", amount: appliedRecovery }]
    : deductions;

  const calc = computeSalary({
    basicPay: employee.basicPay, totalDays, presentDays, overtimeHours, overtimeRatePerHour, allowances, deductions: finalDeductions,
  });

  const slipData = {
    employee: employeeId,
    month,
    year,
    basicPay: employee.basicPay,
    presentDays,
    totalDays,
    overtimeAmount: calc.overtimeAmount,
    allowances,
    deductions: finalDeductions,
    grossPay: calc.grossPay,
    totalDeductions: calc.totalDeductions,
    netPay: calc.netPay,
    generatedBy: req.user._id,
  };

  // Generate PDF and upload to Cloudinary
  const pdfBuffer = await generateSalarySlipPDF(slipData, employee);
  const uploadResult = await uploadToCloudinary(pdfBuffer, "mattress-erp/salary-slips");
  slipData.pdfUrl = uploadResult.secure_url;

  const slip = await SalarySlip.findOneAndUpdate(
    { employee: employeeId, month, year },
    slipData,
    { new: true, upsert: true, runValidators: true }
  );

  // Record (or replace/remove) the recovery transaction tied to THIS exact slip, keyed by
  // relatedSalarySlip so a later re-generate always finds and replaces its own prior recovery
  // instead of creating a second one (see computeOutstandingBalance's exclude option above).
  if (appliedRecovery > 0) {
    await EmployeeAdvance.findOneAndUpdate(
      { employee: employeeId, type: "recovery", relatedSalarySlip: slip._id },
      {
        amount: appliedRecovery, date: new Date(),
        remarks: `Recovered via Salary Slip ${month}/${year}`, createdBy: req.user._id,
      },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );
  } else {
    await EmployeeAdvance.deleteOne({ employee: employeeId, type: "recovery", relatedSalarySlip: slip._id });
  }

  res.status(201).json({
    ...slip.toObject(),
    advanceRecoveryApplied: appliedRecovery,
    advanceOutstandingAfter: Math.max(0, outstandingBeforeThisSlip - appliedRecovery),
  });
});

// @desc List salary slips (filter by employee, month, year). A self-scoped caller
//       (employee/salesman) always gets only their OWN slips - identity comes from their
//       own linked Employee profile (req.user.employee), never from ?employee=.
const getSalarySlips = asyncHandler(async (req, res) => {
  const employeeFilter = resolveEmployeeFilter({
    role: req.user.role,
    privilegedRoles: SALARY_PRIVILEGED_ROLES,
    ownEmployeeId: req.user.employee,
    requestedEmployeeId: req.query.employee,
  });
  if (employeeFilter === null) return res.json([]); // self-scoped caller with no Employee profile linked

  const filter = { ...employeeFilter };
  if (req.query.month) filter.month = Number(req.query.month);
  if (req.query.year) filter.year = Number(req.query.year);

  const slips = await SalarySlip.find(filter)
    .populate("employee", "name designation")
    .populate("paidBy", "name")
    .sort({ year: -1, month: -1 })
    .limit(500)
    .lean();
  res.json(slips);
});

// @desc Mark an already-generated salary slip as paid, posting the actual Payment voucher
//       (Dr Salaries & Wages, Cr Cash Account). A slip can only be marked paid once - paying
//       it a second time would double-post the voucher (same guard shape as
//       expenseClaimApproval.canPayExpenseClaim).
// @route PUT /api/salary-slips/:id/pay
// @body { remarks? }
const paySalarySlip = asyncHandler(async (req, res) => {
  const slip = await SalarySlip.findById(req.params.id);
  if (!slip) {
    res.status(404);
    throw new Error("Salary slip not found");
  }
  const eligibility = canPaySalarySlip({ paymentVoucher: slip.paymentVoucher });
  if (!eligibility.ok) {
    res.status(400);
    throw new Error(eligibility.error);
  }

  const { remarks } = req.body;
  const [cashLedger, salaryLedger] = await Promise.all([
    Ledger.findOne({ name: CASH_LEDGER_NAME }),
    Ledger.findOne({ name: SALARY_LEDGER_NAME }),
  ]);
  if (!cashLedger || !salaryLedger) {
    res.status(500);
    throw new Error(`Cannot record payment: "${CASH_LEDGER_NAME}" or "${SALARY_LEDGER_NAME}" ledger is not set up. Run the masters seed or create them under Ledger master first.`);
  }

  await withTransaction(async (session) => {
    const voucherNumber = await generateBillNumber(Voucher, "PAY", "voucherNumber");
    const [voucher] = await Voucher.create([{
      voucherType: "payment",
      voucherNumber,
      date: new Date(),
      ledger: salaryLedger._id,
      amount: slip.netPay,
      drCr: "debit",
      counterLedger: cashLedger._id,
      narration: `Salary payment - ${slip.month}/${slip.year}, paid${remarks ? ` (${remarks})` : ""}`,
      source: "salary_payment",
      createdBy: req.user._id,
    }], { session });
    await applyLedgerDelta(salaryLedger._id, slip.netPay, "debit", session);
    await applyLedgerDelta(cashLedger._id, slip.netPay, "credit", session);
    slip.paymentVoucher = voucher._id;
    slip.paidBy = req.user._id;
    slip.paidAt = new Date();
    slip.paymentRemarks = remarks || undefined;
    await slip.save({ session });
  });

  res.json(slip);
});

module.exports = { generateSalarySlip, getSalarySlips, paySalarySlip };
