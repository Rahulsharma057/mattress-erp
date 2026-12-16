const asyncHandler = require("express-async-handler");
const PurchaseBill = require("../models/PurchaseBill");
const Voucher = require("../models/Voucher");
const Ledger = require("../models/Ledger");
const StockTransaction = require("../models/StockTransaction");
const { postPurchaseBillAccounting } = require("../services/accountingPostings");
const { computeLineAmounts } = require("../utils/billCalc");
const { resolvePartyState } = require("../utils/gstSplit");
const generateBillNumber = require("../utils/generateBillNumber");
const withTransaction = require("../utils/withTransaction");
const ItemVariant = require("../models/ItemVariant");
const { getOrCreateVariant, applyVariantStockDelta } = require("../services/itemVariants");
const paginate = require("../utils/paginate");
const { readIdempotencyKey, findIdempotentReplay, isIdempotencyKeyConflict } = require("../utils/idempotency");
const GoodsReceiptNote = require("../models/GoodsReceiptNote");
const { resolveLineVariantFromGRN } = require("../utils/grnLines");
const { checkQuantityBound } = require("../utils/quantityBounds");

// Resolves the ItemVariant for every incoming line BEFORE tax/total calculation, so `variant`
// rides along through computeLineAmounts's `{...line, amount}` spread and ends up stored on
// the saved bill. If the line names an EXISTING variant explicitly (the user picked one
// already on file), that one is used as-is - never silently re-derived from dimensions, which
// would ignore the user's choice. Otherwise (no variant id - a brand-new or "unknown for now"
// specification), it's resolved/created from whatever dimensions were given, per
// services/itemVariants - this is the one place Purchase may register a size Sales never can.
const resolveLineVariants = async (items) => Promise.all((items || []).map(async (line) => {
  if (line.variant) {
    const variant = await ItemVariant.findById(line.variant);
    if (!variant || String(variant.item) !== String(line.item)) {
      throw new Error("Selected specification does not belong to this item");
    }
    return { ...line, variant: variant._id };
  }
  const variant = await getOrCreateVariant({
    item: line.item, length: line.length, width: line.width,
    thickness: line.thickness, density: line.density, unit: line.unit,
  });
  return { ...line, variant: variant._id };
}));

// @desc Create a Purchase Bill / Purchase Order. Increases stock for confirmed bills and
//       posts real double-entry accounting (Dr Purchase Account + Dr Input CGST/SGST/IGST,
//       Cr Supplier) - see services/accountingPostings.
//
//       `fromGRN` (optional) bills against an already-received Goods Receipt Note (see
//       models/GoodsReceiptNote.js) instead of a direct purchase: the goods already arrived
//       and their stock was already added at GRN time, so this branch does NOT touch stock
//       again - it only resolves each line to the GRN's own variant (never creates a new
//       one - a GRN-billed line must be something that was actually received), bounds the
//       requested quantity against what's still unbilled on that GRN (see
//       utils/quantityBounds.checkQuantityBound, reused as-is), and posts the accounting.
//       Without `fromGRN`, behavior is exactly as before this feature existed.
const createPurchaseBill = asyncHandler(async (req, res) => {
  const { billType = "purchase_bill", supplier, items, date, fromGRN } = req.body;

  if (!items || items.length === 0) {
    res.status(400);
    throw new Error("At least one item line is required");
  }
  if (fromGRN && billType === "purchase_order") {
    res.status(400);
    throw new Error("A Purchase Order cannot reference a GRN - the goods have already been received, so this must be a real bill, not a draft order");
  }

  // Idempotency: see the matching block + comment in salesBillController.createSalesBill and
  // utils/idempotency.js - identical mechanism, applied here for the payable side.
  const idempotencyKey = readIdempotencyKey(req);
  let idempotencyRequestHash;
  if (idempotencyKey) {
    let check;
    try {
      check = await findIdempotentReplay(PurchaseBill, idempotencyKey, { billType, supplier, items, date, fromGRN });
    } catch (err) {
      if (err.isIdempotencyConflict) { res.status(409); throw err; }
      throw err;
    }
    if (check.existing) {
      res.setHeader("Idempotent-Replay", "true");
      return res.status(200).json(check.existing);
    }
    idempotencyRequestHash = check.requestHash;
  }

  // Needed for the correct GST split (CGST+SGST for intra-state vs IGST for inter-state -
  // see utils/gstSplit; an item's sgst/cgst/igst are alternatives for the same rate, not
  // three taxes to add together).
  const supplierLedger = await Ledger.findById(supplier);
  if (!supplierLedger) {
    res.status(400);
    throw new Error("Supplier/party not found");
  }

  let grn;
  if (fromGRN) {
    grn = await GoodsReceiptNote.findById(fromGRN);
    if (!grn || grn.cancelledAt) {
      res.status(400);
      throw new Error("Referenced GRN not found or cancelled");
    }
    if (String(grn.supplier) !== String(supplier)) {
      res.status(400);
      throw new Error("The referenced GRN does not belong to this supplier");
    }
  }

  // Resolve each line's specification into an ItemVariant BEFORE computing amounts, so
  // `variant` rides through computeLineAmounts and gets saved on the bill. Billing against a
  // GRN resolves against ITS OWN lines only (never invents a new variant - see
  // resolveLineVariantFromGRN); a direct bill (no GRN) may register a brand-new size exactly
  // as before.
  let itemsWithVariant;
  try {
    if (grn) {
      itemsWithVariant = items.map((line) => ({ ...line, variant: resolveLineVariantFromGRN(line, grn.items) }));
      const priorBills = await PurchaseBill.find({ fromGRN: grn._id, status: { $ne: "cancelled" } }).select("items");
      checkQuantityBound(grn.items, priorBills.map((b) => b.items), itemsWithVariant);
    } else {
      itemsWithVariant = await resolveLineVariants(items);
    }
  } catch (err) {
    res.status(400);
    throw err;
  }
  const { computed, totalAmount } = computeLineAmounts(itemsWithVariant, resolvePartyState(supplierLedger));
  const billNumber = await generateBillNumber(PurchaseBill, "PB");

  let bill;
  try {
    bill = await withTransaction(async (session) => {
      let created;
      try {
        [created] = await PurchaseBill.create([{
          billNumber, billType, date, supplier, items: computed, totalAmount, createdBy: req.user._id,
          fromGRN: grn?._id, idempotencyKey, idempotencyRequestHash,
        }], { session });
      } catch (err) {
        if (idempotencyKey && isIdempotencyKeyConflict(err)) {
          throw Object.assign(new Error("IDEMPOTENCY_RACE_LOST"), { isIdempotencyRace: true });
        }
        throw err;
      }

      if (billType !== "purchase_order") {
        // Stock for a GRN-sourced bill was already added when the GRN itself was received -
        // adding it again here would double-count it. A direct bill (no GRN) still moves
        // stock exactly as before.
        if (!grn) {
          for (const line of computed) {
            await applyVariantStockDelta(line.variant, line.item, line.quantity, session);
            await StockTransaction.create([{
              type: "purchase_in", item: line.item, variant: line.variant, quantity: line.quantity,
              remarks: `Purchased via ${billNumber}`, createdBy: req.user._id,
            }], { session });
          }
        }
        await postPurchaseBillAccounting({ partyId: supplier, items: computed, totalAmount }, { session });
      }

      return created;
    });
  } catch (err) {
    if (err.isIdempotencyRace) {
      const winner = await PurchaseBill.findOne({ idempotencyKey });
      if (winner) {
        res.setHeader("Idempotent-Replay", "true");
        return res.status(200).json(winner);
      }
    }
    throw err;
  }

  res.status(201).json(bill);
});

// @desc List Purchase Bills. No `page` param keeps the old plain-array shape (existing
//       callers unaffected); the Purchase screen passes page/limit/search explicitly for a
//       real paginated, server-searched page - same pattern as getSalesBills.
// @route GET /api/purchase?supplier=&paymentStatus=&search=&page=&limit=
const getPurchaseBills = asyncHandler(async (req, res) => {
  const filter = {};
  if (req.query.supplier) filter.supplier = req.query.supplier;
  if (req.query.paymentStatus) filter.paymentStatus = req.query.paymentStatus;

  if (req.query.search) {
    const safe = req.query.search.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const re = new RegExp(safe, "i");
    const matchingSuppliers = await Ledger.find({ name: re }).select("_id");
    filter.$or = [{ billNumber: re }, { supplier: { $in: matchingSuppliers.map((s) => s._id) } }];
  }

  const query = PurchaseBill.find(filter)
    .populate("supplier", "name mobile")
    .populate("items.item", "name unit")
    .populate("items.variant", "sizeLabel")
    .sort({ date: -1 })
    .lean();

  if (!req.query.page) {
    const bills = await query.limit(500);
    return res.json(bills);
  }

  const { data, pagination } = await paginate(query, req.query);
  res.json({ bills: data, pagination });
});

// @desc Mirror of salesBillController.getSalesBillPayments for the payable side - every
//       posted Payment voucher that allocated any amount against THIS purchase bill.
// @route GET /api/purchase/:id/payments
const getPurchaseBillPayments = asyncHandler(async (req, res) => {
  const vouchers = await Voucher.find({ voucherType: "payment", "allocations.purchaseBill": req.params.id })
    .populate("counterLedger", "name")
    .sort({ date: -1 });

  const payments = vouchers.map((v) => {
    const allocation = (v.allocations || []).find((a) => String(a.purchaseBill) === String(req.params.id));
    return {
      _id: v._id,
      voucherNumber: v.voucherNumber,
      date: v.date,
      amount: allocation?.amount || 0,
      paymentMode: v.paymentMode,
      account: v.counterLedger?.name || "-",
      referenceNumber: v.referenceNumber,
    };
  });
  res.json(payments);
});

const updatePaymentStatus = asyncHandler(async (req, res) => {
  const bill = await PurchaseBill.findById(req.params.id);
  if (!bill) {
    res.status(404);
    throw new Error("Purchase bill not found");
  }
  bill.paymentStatus = req.body.paymentStatus;
  await bill.save();
  res.json(bill);
});

// @desc Confirm a Purchase Order into a real Purchase Bill (goods received) - this is what
//       actually increases stock and posts accounting; a Purchase Order on its own is only a
//       draft. Mirrors salesBillController.confirmSalesOrder.
// @route PUT /api/purchase/:id/confirm
const confirmPurchaseOrder = asyncHandler(async (req, res) => {
  const bill = await PurchaseBill.findById(req.params.id);
  if (!bill) {
    res.status(404);
    throw new Error("Purchase bill not found");
  }
  if (bill.billType !== "purchase_order") {
    res.status(400);
    throw new Error(`Only a Purchase Order can be confirmed into a bill - this is already a '${bill.billType}'`);
  }
  if (bill.status === "cancelled") {
    res.status(400);
    throw new Error("This purchase order is cancelled and cannot be confirmed");
  }

  await withTransaction(async (session) => {
    bill.billType = "purchase_bill";
    await bill.save({ session });

    for (const line of bill.items) {
      await applyVariantStockDelta(line.variant, line.item, line.quantity, session);
      await StockTransaction.create([{
        type: "purchase_in", item: line.item, variant: line.variant, quantity: line.quantity,
        remarks: `Purchased via ${bill.billNumber} (confirmed from Purchase Order)`, createdBy: req.user._id,
      }], { session });
    }
    await postPurchaseBillAccounting({ partyId: bill.supplier, items: bill.items, totalAmount: bill.totalAmount }, { session });
  });

  res.json(bill);
});

// @desc Cancel a confirmed Purchase Bill - reverses stock and every ledger leg that was
//       originally posted (Purchase Account, Input taxes, Supplier). Mirrors
//       salesBillController.cancelSalesBill. A purchase_order draft never posted anything,
//       so cancelling one is just a status flip with no reversal needed.
// @route PUT /api/purchase/:id/cancel
const cancelPurchaseBill = asyncHandler(async (req, res) => {
  const bill = await PurchaseBill.findById(req.params.id);
  if (!bill) {
    res.status(404);
    throw new Error("Purchase bill not found");
  }
  if (bill.status === "cancelled") {
    res.status(400);
    throw new Error("Bill is already cancelled");
  }

  await withTransaction(async (session) => {
    if (bill.billType !== "purchase_order") {
      // A GRN-sourced bill never added stock itself (it was already added when the GRN was
      // received - see createPurchaseBill's `fromGRN` branch), so cancelling it must NOT
      // remove stock either - that stock is still real and still physically on hand; only
      // this bill's accounting (the payable/GST posting) is being undone. Cancel the GRN
      // itself (grnController.cancelGRN) if the physical receipt itself needs reversing - that
      // is blocked once any bill like this one exists against it, so reaching this cancel
      // first is the correct order.
      if (!bill.fromGRN) {
        for (const line of bill.items) {
          await applyVariantStockDelta(line.variant, line.item, -line.quantity, session); // remove the stock that came in
          await StockTransaction.create([{
            type: "purchase_return", item: line.item, variant: line.variant, quantity: line.quantity,
            remarks: `Reversed - cancelled bill ${bill.billNumber}`, createdBy: req.user._id,
          }], { session });
        }
      }
      await postPurchaseBillAccounting({ partyId: bill.supplier, items: bill.items, totalAmount: bill.totalAmount }, { reverse: true, session });
    }

    bill.status = "cancelled";
    await bill.save({ session });
  });

  res.json(bill);
});

module.exports = { createPurchaseBill, getPurchaseBills, getPurchaseBillPayments, updatePaymentStatus, confirmPurchaseOrder, cancelPurchaseBill };
