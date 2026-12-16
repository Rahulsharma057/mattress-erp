const mongoose = require("mongoose");

// Singleton (exactly one document ever exists - see companySettingsController.getOrCreateSettings)
// holding the company's own profile: used to fill the header and terms sections of printed
// invoices (see services/pdfGenerator.js's generateDispatchInvoicePDF) instead of hardcoding
// them. Every field is optional and blank by default - the invoice PDF omits a section whose
// fields are all blank rather than fabricate a value.
//
// NOTE on history: this briefly had its bank fields removed, on the theory that the
// invoice's "Payment Received In" block should always reflect whichever real Ledger a
// payment actually settled into (see utils/paymentReceivedInfo.js). Reinstated by explicit
// product decision: the printed invoice must show ONE fixed "pay us here" bank account
// (this company's own, configured once here), regardless of which internal ledger a given
// payment is later reconciled against - exactly like a real printed invoice's letterhead
// never changes transaction-to-transaction. `utils/paymentReceivedInfo.js` and its
// ledger-resolution logic are left intact (still useful for computing the real amountPaid),
// but the invoice's bank-details section is now always built from these fields - see
// services/pdfGenerator.js and controllers/dispatchController.js/salesBillController.js.
const companySettingsSchema = new mongoose.Schema(
  {
    name: { type: String, default: "Sunrise Foam Industries" },
    addressLine1: { type: String },
    addressLine2: { type: String },
    gstin: { type: String },
    phone: { type: String },
    email: { type: String },
    website: { type: String },

    // ----- Bank Details ----- the ONE fixed account printed on every invoice as "pay us
    // here", regardless of which real ledger a given payment is later reconciled into.
    bankName: { type: String },
    bankAccountHolderName: { type: String },
    bankAccountNumber: { type: String },
    bankIfscCode: { type: String, uppercase: true, trim: true },
    bankBranch: { type: String },

    // Cloudinary-hosted company logo, printed in the invoice header (see
    // services/pdfGenerator.js). logoPublicId is the ONLY thing ever used to delete/replace
    // the Cloudinary asset (see companySettingsController) - a client-supplied public id is
    // never trusted for deletion, only this persisted value.
    logoUrl: { type: String },
    logoPublicId: { type: String },

    // Printed verbatim as a numbered list on the invoice (payment terms, return policy,
    // jurisdiction, warranty notes, etc. - whatever the admin types, in whatever order).
    termsAndConditions: [{ type: String }],

    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true }
);

module.exports = mongoose.model("CompanySettings", companySettingsSchema);
