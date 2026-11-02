const mongoose = require("mongoose");

// Single polymorphic collection for the whole Sample Distribution / Salesman Custody
// lifecycle - mirrors the existing Voucher model's pattern (one collection for Receipt/
// Payment/Contra/Journal/Credit Note/Debit Note) rather than inventing a parallel per-type
// structure. Every event - issuing samples to a salesman, a salesman returning some of them
// (unused/damaged/missing/retained), or transferring custody to another salesman - is one
// SampleMovement document, individually auditable and individually reversible-by-reference
// (never by editing a prior document - see controllers/sampleMovementController.js).
//
// Custody balance is NEVER a separately stored, independently-mutable field (that would be a
// second source of truth that can drift) - it is always computed live from these documents,
// the same architectural choice this codebase already makes for Sales Bill outstanding
// amounts (services/outstandingCalc.js) and Dispatch remaining quantities
// (utils/dispatchQuantities.js).
const sampleMovementItemSchema = new mongoose.Schema(
  {
    item: { type: mongoose.Schema.Types.ObjectId, ref: "Item", required: true },
    // Which exact specification/size - see models/ItemVariant.js. Required (not optional)
    // for every movement type here: unlike a Sales Bill line (which can fall back to an
    // item's "Unspecified" bucket), a sample issue/return/transfer must always name the
    // exact variant it resolved to at creation time, so custody balances and quantity-bound
    // checks (see utils/quantityBounds.js) are never ambiguous across sizes.
    variant: { type: mongoose.Schema.Types.ObjectId, ref: "ItemVariant", required: true },
    quantity: { type: Number, required: true, min: 0.0001 },
    unit: { type: String },
    // Only meaningful on a "return" movement - what happened to this specific line.
    //   unused    - physically came back, goes back into available warehouse stock.
    //   damaged   - written off, never returns to sellable stock.
    //   missing   - identified during reconciliation as unaccounted for, written off the
    //               same way as damaged (this codebase has no separate "shrinkage" ledger
    //               treatment to apply - see the controller's comment on this gap).
    //   retained  - consumed/given away as intended (the normal outcome for an actual
    //               "sample"), written off the same way; recorded distinctly from damaged/
    //               missing purely for reporting, not for any different stock/accounting
    //               treatment, since none exists for this case either.
    condition: { type: String, enum: ["unused", "damaged", "missing", "retained"] },
  },
  { _id: false }
);

const sampleMovementSchema = new mongoose.Schema(
  {
    movementNumber: { type: String, required: true, unique: true }, // "SMP-2026-00001"
    type: { type: String, enum: ["issue", "return", "transfer"], required: true },

    // The salesman this movement is about - for a "transfer", this is the SOURCE salesman
    // (custody is leaving them); `toSalesman` below is the destination. For "issue"/"return"
    // this is simply whose custody is affected.
    salesman: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    toSalesman: { type: mongoose.Schema.Types.ObjectId, ref: "User" }, // only for type:"transfer"

    // Which prior "issue" this movement is against - required for "return"/"transfer" (never
    // optional: a return/transfer with no source can't be quantity-bounded against anything,
    // and "the same movement applied twice" can only be prevented by tracing every
    // consumption back to its one real source - see utils/quantityBounds.js). Always an
    // "issue"-type movement, even when returning something that was later transferred - the
    // custody chain is tracked per-salesman from the original issue, not re-pointed at the
    // transfer.
    sourceMovement: { type: mongoose.Schema.Types.ObjectId, ref: "SampleMovement" },

    items: { type: [sampleMovementItemSchema], validate: (v) => v.length > 0 },

    purpose: { type: String }, // free text - why these samples were issued
    remarks: { type: String },

    // Recipient acknowledgement (type:"issue" only) - who actually received the goods, as
    // distinct from who authorized issuing them (`createdBy`/`issuedBy` below). Separation of
    // duties: only the salesman THIS movement is for (or an admin/super_admin override) can
    // acknowledge it - see controllers/sampleMovementController.acknowledgeIssue.
    acknowledgedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    acknowledgedAt: { type: Date },

    issuedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" }, // who authorized/performed this movement
    date: { type: Date, default: Date.now },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  },
  { timestamps: true }
);

module.exports = mongoose.model("SampleMovement", sampleMovementSchema);
