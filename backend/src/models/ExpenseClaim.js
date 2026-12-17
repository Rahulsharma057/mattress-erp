const mongoose = require("mongoose");

const expenseClaimSchema = new mongoose.Schema(
  {
    salesman: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    // Which dealer this expense was incurred for (e.g. travel to visit them) - optional,
    // since a "food"/"lodging"/"other" claim need not always tie back to one specific dealer.
    party: { type: mongoose.Schema.Types.ObjectId, ref: "Ledger" },
    date: { type: Date, required: true, default: Date.now },
    category: { type: String, enum: ["travel", "food", "lodging", "other"], required: true },
    amount: { type: Number, required: true },
    receiptUrl: { type: String }, // Cloudinary
    remarks: { type: String },

    // Two-level approval: Admin must approve first, then Super Admin gives final approval.
    // "approved" is only reached after BOTH stages pass.
    status: {
      type: String,
      enum: ["pending", "admin_approved", "approved", "rejected"],
      default: "pending",
    },
    adminApprovedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    adminApprovedAt: { type: Date },
    superAdminApprovedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    superAdminApprovedAt: { type: Date },
    rejectedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    rejectedAt: { type: Date },
    rejectionStage: { type: String, enum: ["admin", "super_admin"] },

    // Payment is a separate, later step from approval (an approved claim may sit unpaid for
    // days before cash actually changes hands) - set only once an Admin/Super Admin marks it
    // paid via expenseClaimController.payExpenseClaim, which is what actually posts the
    // Payment voucher (Cash/Bank credited, Staff & Field Expenses debited).
    paymentVoucher: { type: mongoose.Schema.Types.ObjectId, ref: "Voucher" },
    paidBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    paidAt: { type: Date },
    paymentRemarks: { type: String },
  },
  { timestamps: true }
);

// Same approver-sees-all / salesman-sees-own split as Collection - see
// expenseClaimController.getExpenseClaims.
expenseClaimSchema.index({ date: -1 });
expenseClaimSchema.index({ salesman: 1, date: -1 });

module.exports = mongoose.model("ExpenseClaim", expenseClaimSchema);
