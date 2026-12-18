const mongoose = require("mongoose");

const salarySlipSchema = new mongoose.Schema(
  {
    employee: { type: mongoose.Schema.Types.ObjectId, ref: "Employee", required: true },
    month: { type: Number, required: true }, // 1-12
    year: { type: Number, required: true },

    basicPay: { type: Number, required: true },
    presentDays: { type: Number, required: true },
    totalDays: { type: Number, required: true },
    overtimeAmount: { type: Number, default: 0 },
    allowances: [{ label: String, amount: Number }],
    deductions: [{ label: String, amount: Number }],

    grossPay: { type: Number, required: true },
    totalDeductions: { type: Number, required: true },
    netPay: { type: Number, required: true },

    // PDF generated and uploaded to Cloudinary
    pdfUrl: { type: String },

    generatedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },

    // Payment is a separate, later step from generation (a generated slip may sit unpaid for
    // days before cash actually changes hands) - set only once an Admin/Super Admin marks it
    // paid via salarySlipController.paySalarySlip, which is what actually posts the Payment
    // voucher (Cash/Bank credited, Salaries & Wages debited). Mirrors ExpenseClaim's
    // paymentVoucher/paidBy/paidAt/paymentRemarks pattern.
    paymentVoucher: { type: mongoose.Schema.Types.ObjectId, ref: "Voucher" },
    paidBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    paidAt: { type: Date },
    paymentRemarks: { type: String },
  },
  { timestamps: true }
);

salarySlipSchema.index({ employee: 1, month: 1, year: 1 }, { unique: true });

// getSalarySlips' unfiltered admin view (every slip, most recent period first) doesn't use
// `employee` as a filter, so it can't use the compound index above (employee isn't a prefix
// match without it) - this is a separate, deliberately low-cardinality collection so low
// priority, but cheap to add.
salarySlipSchema.index({ year: -1, month: -1 });

module.exports = mongoose.model("SalarySlip", salarySlipSchema);
