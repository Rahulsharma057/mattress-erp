const mongoose = require("mongoose");
const billItemSchema = require("./BillItem");

const purchaseBillSchema = new mongoose.Schema(
  {
    billNumber: { type: String, required: true, unique: true },
    billType: { type: String, enum: ["purchase_bill", "purchase_order"], default: "purchase_bill" },
    date: { type: Date, required: true, default: Date.now },
    supplier: { type: mongoose.Schema.Types.ObjectId, ref: "Ledger", required: true },
    items: [billItemSchema],
    totalAmount: { type: Number, required: true },
    paymentStatus: { type: String, enum: ["pending", "partial", "paid"], default: "pending" },
    // Separate from paymentStatus (which tracks whether the supplier has been paid) - this
    // tracks whether the bill itself is still in effect. See purchaseBillController.cancelPurchaseBill.
    status: { type: String, enum: ["confirmed", "cancelled"], default: "confirmed" },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },

    // Set only when this bill was created against an already-received Goods Receipt Note
    // (see controllers/grnController.js and purchaseBillController.createPurchaseBill's
    // `fromGRN` branch) - stock for THIS bill's lines was already added at GRN receipt time,
    // so createPurchaseBill/cancelPurchaseBill both skip the stock movement they'd otherwise
    // do, whenever this is set. Absent entirely for a direct Purchase Bill (no GRN involved),
    // which behaves exactly as before this feature existed.
    fromGRN: { type: mongoose.Schema.Types.ObjectId, ref: "GoodsReceiptNote" },

    // Server-side duplicate-submission protection - see utils/idempotency.js and
    // purchaseBillController.createPurchaseBill. Mirrors models/SalesBill.js's field exactly;
    // see that file's comment for the full rationale.
    idempotencyKey: { type: String },
    idempotencyRequestHash: { type: String },
  },
  { timestamps: true }
);

purchaseBillSchema.index({ idempotencyKey: 1 }, { unique: true, sparse: true });

// Same rationale as SalesBill's indexes - getPurchaseBills' unfiltered date-sorted view and
// getLedgerTransactions'/the Purchase dashboard's supplier-filtered queries were both
// unindexed collection scans before this.
purchaseBillSchema.index({ date: -1 });
purchaseBillSchema.index({ supplier: 1, date: -1 });

// `fromGRN` is only ever set on GRN-sourced bills (sparse) - filtered on by getGRNs'
// billing-status rollup, getGRNById's live remainingQty calc, cancelGRN's "anything billed
// against this?" check, and createPurchaseBill's over-bill guard (all in grnController.js /
// purchaseBillController.js via utils/quantityBounds.js) - every one an unindexed scan before this.
purchaseBillSchema.index({ fromGRN: 1 }, { sparse: true });

module.exports = mongoose.model("PurchaseBill", purchaseBillSchema);
