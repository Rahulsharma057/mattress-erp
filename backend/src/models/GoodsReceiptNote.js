const mongoose = require("mongoose");

// Records goods physically arriving and being verified (quantity/quality checked) BEFORE the
// supplier's Purchase Bill (pricing, GST, payable) exists - the standard real-world sequence
// is Goods Receipt -> Bill -> Payment, not Bill-and-stock-together-on-faith. Stock increases
// the moment a GRN is created (see controllers/grnController.createGRN) - these are real,
// physically-verified goods, not a draft - but NO accounting/ledger entry is posted here: no
// price or GST is known/confirmed yet, only quantity. A Purchase Bill later created with
// `fromGRN` set to this document's _id (see purchaseBillController.createPurchaseBill) posts
// the accounting and does NOT touch stock again (already done here) - see that controller's
// comment for the full split.
//
// This is optional, not mandatory: a Purchase Bill can still be created directly (no GRN),
// exactly as before this feature existed - see the `fromGRN`-less branch, unchanged. Direct
// Purchase stays the right choice for small/trusted/instant purchases; GRN-first is for when
// receiving and billing happen as two separate real-world events/people.
//
// How much of a GRN line is "still unbilled" is deliberately NOT a stored, independently
// mutable counter on this document (a second source of truth that could drift) - it's always
// computed live by summing every non-cancelled Purchase Bill that references this GRN (see
// utils/quantityBounds.checkQuantityBound, reused as-is), the same pattern this codebase
// already uses for Dispatch-remaining-against-a-Sales-Bill and Sample custody balances.
const grnItemSchema = new mongoose.Schema(
  {
    item: { type: mongoose.Schema.Types.ObjectId, ref: "Item", required: true },
    variant: { type: mongoose.Schema.Types.ObjectId, ref: "ItemVariant", required: true },
    quantity: { type: Number, required: true, min: 0.0001 },
    unit: { type: String },
  },
  { _id: false }
);

const goodsReceiptNoteSchema = new mongoose.Schema(
  {
    grnNumber: { type: String, required: true, unique: true }, // "GRN-2026-00001"
    supplier: { type: mongoose.Schema.Types.ObjectId, ref: "Ledger", required: true },
    date: { type: Date, default: Date.now },
    items: { type: [grnItemSchema], validate: (v) => v.length > 0 },

    // Supplier's own delivery challan/invoice reference and the vehicle it arrived on -
    // free-text, purely for the receiving record; never generated/validated by this ERP.
    challanNumber: { type: String },
    vehicleNumber: { type: String },
    remarks: { type: String },

    // Separate from createdBy/updatedBy (who worked the screen) - who physically verified the
    // goods, which may be a different person/role on a real warehouse floor.
    receivedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },

    // Set only by cancelGRN - a GRN can only be cancelled while NOTHING has been billed
    // against it yet (see grnController.cancelGRN), so this is a terminal, one-way flag, not
    // a status machine with multiple active states.
    cancelledAt: { type: Date },
    cancelledBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true }
);

// getGRNs' default date-sorted view and its ?supplier= filter - both unindexed collection
// scans before this.
goodsReceiptNoteSchema.index({ date: -1 });
goodsReceiptNoteSchema.index({ supplier: 1, date: -1 });

module.exports = mongoose.model("GoodsReceiptNote", goodsReceiptNoteSchema);
