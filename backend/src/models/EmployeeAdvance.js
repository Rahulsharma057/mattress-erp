const mongoose = require("mongoose");

// A transaction log, not a mutable balance field - matches how every other account-like thing
// in this app (Ledger, Voucher, Ledger.salesmanHistory) keeps its running total as a sum over
// real history rather than a single number nothing can audit. Outstanding balance = sum of
// "advance" amounts minus sum of "recovery" amounts for that employee (see
// utils/employeeAdvanceCalc.computeOutstandingBalance).
const employeeAdvanceSchema = new mongoose.Schema(
  {
    employee: { type: mongoose.Schema.Types.ObjectId, ref: "Employee", required: true },
    type: { type: String, enum: ["advance", "recovery"], required: true },
    amount: { type: Number, required: true, min: 0.01 },
    date: { type: Date, required: true, default: Date.now },
    remarks: { type: String },

    // Only set on a "recovery" doc created automatically by generateSalarySlip - lets a later
    // re-generate of the SAME slip find and replace/remove its own prior recovery instead of
    // creating a second one and double-counting it against the employee (see
    // salarySlipController.generateSalarySlip and employeeAdvanceCalc.computeOutstandingBalance's
    // `excludeRelatedSalarySlip` option).
    relatedSalarySlip: { type: mongoose.Schema.Types.ObjectId, ref: "SalarySlip" },

    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  },
  { timestamps: true }
);

employeeAdvanceSchema.index({ employee: 1, date: -1 });

module.exports = mongoose.model("EmployeeAdvance", employeeAdvanceSchema);
