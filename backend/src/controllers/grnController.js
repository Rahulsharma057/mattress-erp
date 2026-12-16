const asyncHandler = require("express-async-handler");
const GoodsReceiptNote = require("../models/GoodsReceiptNote");
const PurchaseBill = require("../models/PurchaseBill");
const Ledger = require("../models/Ledger");
const ItemVariant = require("../models/ItemVariant");
const StockTransaction = require("../models/StockTransaction");
const generateBillNumber = require("../utils/generateBillNumber");
const withTransaction = require("../utils/withTransaction");
const paginate = require("../utils/paginate");
const { getOrCreateVariant, applyVariantStockDelta } = require("../services/itemVariants");
const { lineKey, computeAvailability } = require("../utils/quantityBounds");

// Resolves each incoming line's ItemVariant BEFORE saving - identical policy to Purchase
// Direct (purchaseBillController.resolveLineVariants): an explicitly chosen EXISTING variant
// is trusted as-is (never silently re-derived from dimensions), otherwise one is resolved/
// created from whatever dimensions were given. A GRN is exactly like a direct Purchase in
// this respect - it's the receiving side of the exact same goods, just split into its own
// document so verification and billing can happen as two separate real-world events.
const resolveLineVariants = async (items) => Promise.all((items || []).map(async (line) => {
  if (line.variant) {
    const variant = await ItemVariant.findById(line.variant);
    if (!variant || String(variant.item) !== String(line.item)) {
      throw new Error("Selected specification does not belong to this item");
    }
    return { item: line.item, variant: variant._id, quantity: line.quantity, unit: line.unit };
  }
  const variant = await getOrCreateVariant({
    item: line.item, length: line.length, width: line.width,
    thickness: line.thickness, density: line.density, unit: line.unit,
  });
  return { item: line.item, variant: variant._id, quantity: line.quantity, unit: line.unit };
}));

// @desc Create a Goods Receipt Note - goods have physically arrived and been verified, so
//       stock increases immediately (see models/GoodsReceiptNote.js's header comment for why
//       this never waits for the Purchase Bill). Posts NO accounting/ledger entry - no price
//       or GST is confirmed yet, only quantity.
// @route POST /api/grn
// @body { supplier, items: [{item, variant?, quantity, unit?, length?, width?, thickness?, density?}], challanNumber?, vehicleNumber?, remarks?, date? }
const createGRN = asyncHandler(async (req, res) => {
  const { supplier, items, challanNumber, vehicleNumber, remarks, date } = req.body;

  const supplierLedger = await Ledger.findById(supplier);
  if (!supplierLedger) {
    res.status(400);
    throw new Error("Supplier/party not found");
  }

  let resolvedItems;
  try {
    resolvedItems = await resolveLineVariants(items);
  } catch (err) {
    res.status(400);
    throw err;
  }

  const grnNumber = await generateBillNumber(GoodsReceiptNote, "GRN", "grnNumber");

  const grn = await withTransaction(async (session) => {
    const [created] = await GoodsReceiptNote.create([{
      grnNumber, supplier, items: resolvedItems, challanNumber, vehicleNumber, remarks,
      date: date ? new Date(date) : new Date(), receivedBy: req.user._id, createdBy: req.user._id,
    }], { session });

    for (const line of resolvedItems) {
      await applyVariantStockDelta(line.variant, line.item, line.quantity, session);
      await StockTransaction.create([{
        type: "grn_receipt", item: line.item, variant: line.variant, quantity: line.quantity,
        remarks: `Goods received via ${grnNumber}`, createdBy: req.user._id,
      }], { session });
    }

    return created;
  });

  res.status(201).json(grn);
});

// @desc List GRNs with a quick overall billing status per GRN (unbilled/partially_billed/
//       fully_billed, summed across all lines) - a fast list-level signal, not a per-line
//       breakdown (see getGRNById for that, used by the Purchase Bill creation screen).
// @route GET /api/grn?supplier=&search=&page=&limit=
const getGRNs = asyncHandler(async (req, res) => {
  const filter = { cancelledAt: { $exists: false } };
  if (req.query.supplier) filter.supplier = req.query.supplier;
  if (req.query.search) {
    const safe = req.query.search.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const re = new RegExp(safe, "i");
    const matchingSuppliers = await Ledger.find({ name: re }).select("_id");
    filter.$or = [{ grnNumber: re }, { supplier: { $in: matchingSuppliers.map((s) => s._id) } }];
  }

  const query = GoodsReceiptNote.find(filter)
    .populate("supplier", "name")
    .populate("items.item", "name unit")
    .populate("items.variant", "sizeLabel")
    .sort({ date: -1 })
    .lean();

  const emitWithStatus = async (grns) => {
    const bills = await PurchaseBill.find({ fromGRN: { $in: grns.map((g) => g._id) }, status: { $ne: "cancelled" } }).select("fromGRN items").lean();
    const billsByGRN = new Map();
    for (const b of bills) {
      const key = String(b.fromGRN);
      if (!billsByGRN.has(key)) billsByGRN.set(key, []);
      billsByGRN.get(key).push(...b.items);
    }
    return grns.map((g) => {
      const totalReceived = g.items.reduce((s, l) => s + l.quantity, 0);
      const totalBilled = (billsByGRN.get(String(g._id)) || []).reduce((s, l) => s + l.quantity, 0);
      const status = totalBilled <= 1e-9 ? "unbilled" : totalBilled + 1e-9 < totalReceived ? "partially_billed" : "fully_billed";
      return { ...g, billingStatus: status }; // `g` is already a plain object (query is .lean()), no .toObject() needed
    });
  };

  if (!req.query.page) {
    const grns = await query.limit(500);
    return res.json(await emitWithStatus(grns));
  }

  const { data, pagination } = await paginate(query, req.query);
  res.json({ grns: await emitWithStatus(data), pagination });
});

// @desc One GRN with the EXACT remaining-to-bill quantity per line (item+variant) - what the
//       Purchase Bill creation screen uses to pre-fill and cap a `fromGRN` bill's lines. Never
//       a stored counter - computed live from every non-cancelled Purchase Bill referencing
//       this GRN (see utils/quantityBounds.computeAvailability), so it can never drift.
// @route GET /api/grn/:id
const getGRNById = asyncHandler(async (req, res) => {
  const grn = await GoodsReceiptNote.findById(req.params.id)
    .populate("supplier", "name gstin")
    .populate("items.item", "name unit")
    .populate("items.variant", "sizeLabel")
    .lean();
  if (!grn) {
    res.status(404);
    throw new Error("GRN not found");
  }

  const bills = await PurchaseBill.find({ fromGRN: grn._id, status: { $ne: "cancelled" } }).select("items").lean();
  const { remainingByLine } = computeAvailability(grn.items, bills.map((b) => b.items));

  const itemsWithRemaining = grn.items.map((line) => ({
    ...line, // already a plain object (.lean())
    remainingQty: remainingByLine[lineKey(line)] ?? line.quantity,
  }));

  res.json({ ...grn, items: itemsWithRemaining });
});

// @desc Cancel a GRN - reverses the stock it added. Only allowed while NOTHING has been
//       billed against it yet (checked live, not from a stored flag) - once a Purchase Bill
//       references it, the receipt is no longer just a draft to undo; cancel that bill
//       instead (purchaseBillController.cancelPurchaseBill), which leaves the GRN's own
//       receipt untouched since it never double-counted the stock in the first place.
// @route PUT /api/grn/:id/cancel
const cancelGRN = asyncHandler(async (req, res) => {
  const grn = await GoodsReceiptNote.findById(req.params.id);
  if (!grn) {
    res.status(404);
    throw new Error("GRN not found");
  }
  if (grn.cancelledAt) {
    res.status(400);
    throw new Error("This GRN is already cancelled");
  }

  const anyBilled = await PurchaseBill.exists({ fromGRN: grn._id, status: { $ne: "cancelled" } });
  if (anyBilled) {
    res.status(400);
    throw new Error("Cannot cancel this GRN - a Purchase Bill has already been created against it. Cancel that bill first.");
  }

  await withTransaction(async (session) => {
    for (const line of grn.items) {
      await applyVariantStockDelta(line.variant, line.item, -line.quantity, session);
      await StockTransaction.create([{
        type: "grn_cancelled", item: line.item, variant: line.variant, quantity: line.quantity,
        remarks: `Reversed - cancelled GRN ${grn.grnNumber}`, createdBy: req.user._id,
      }], { session });
    }
    grn.cancelledAt = new Date();
    grn.cancelledBy = req.user._id;
    await grn.save({ session });
  });

  res.json(grn);
});

module.exports = { createGRN, getGRNs, getGRNById, cancelGRN };
