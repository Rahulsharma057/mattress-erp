const asyncHandler = require("express-async-handler");
const SampleMovement = require("../models/SampleMovement");
const ItemVariant = require("../models/ItemVariant");
const Item = require("../models/Item");
const User = require("../models/User");
const StockTransaction = require("../models/StockTransaction");
const generateBillNumber = require("../utils/generateBillNumber");
const { applyVariantStockDelta } = require("../services/itemVariants");
const withTransaction = require("../utils/withTransaction");
const {
  computeHeldQuantities, checkWithinHeldQuantity,
  stockDeltaForReturnCondition, stockTransactionTypeForReturnCondition,
} = require("../utils/sampleCustody");

// Roles that may ISSUE samples, record a RETURN, or arrange a TRANSFER - i.e. anyone who
// handles the physical warehouse side of a custody movement. Deliberately excludes
// "salesman": a salesman is always the SUBJECT of these movements (who samples are issued
// to/returned from/transferred between), never the one who logs them - the warehouse/
// supervisory side must independently record what physically happened (separation of
// duties), not take the salesman's own word for a return or transfer with no check-in.
const ISSUING_ROLES = ["super_admin", "admin", "floor_manager", "dispatch_manager"];

// @desc Minimal salesman name/id list for the Issue/Return/Transfer forms' salesman picker.
//       The full Users module (GET /api/users) is super_admin-only (see userRoutes.js) - this
//       is a deliberately narrow, read-only substitute so the warehouse-side issuing roles
//       can pick a recipient without widening that existing boundary.
// @route GET /api/salesman/sample-movements/salesmen
const listSalesmen = asyncHandler(async (req, res) => {
  const salesmen = await User.find({ role: "salesman" }, "name email").sort({ name: 1 });
  res.json(salesmen);
});

const loadSalesmanOrThrow = async (salesmanId, res) => {
  const user = await User.findById(salesmanId);
  if (!user || user.role !== "salesman") {
    res.status(400);
    throw new Error("The specified salesman was not found or is not a salesman");
  }
  return user;
};

// Shared stock/log helper - mirrors the pattern in creditDebitNoteController.js's
// applyStockDeltaAndLog, so every Sample Movement stock effect is logged the same
// consistent way. Only "issue" (stock leaves) and "return with condition=unused" (stock
// comes back) ever touch ItemVariant.stockQty - see models/StockTransaction.js's comment on
// the three sample_* types for why damaged/missing/retained returns and transfers don't.
const applyStockDeltaAndLog = async (line, type, remarks, userId, qtyDelta, session) => {
  if (qtyDelta !== 0) {
    await applyVariantStockDelta(line.variant, line.item, qtyDelta, session);
  }
  await StockTransaction.create([{
    type, item: line.item, variant: line.variant, quantity: Math.abs(line.quantity), remarks, createdBy: userId,
  }], { session });
};

const validateVariantsBelongToItems = async (items, res) => {
  for (const line of items) {
    const variant = await ItemVariant.findById(line.variant);
    if (!variant || String(variant.item) !== String(line.item)) {
      res.status(400);
      throw new Error("One of the specified specifications does not match its item");
    }
  }
};

// @desc Issue samples to a salesman's custody. Moves stock OUT of available warehouse stock
//       immediately (the goods have physically left the building) - this is a real, auditable
//       stock movement, but NEVER a sale: no GST, no revenue, no ledger/party posting, exactly
//       per the project rule against fabricating accounting entries that don't exist.
// @route POST /api/salesman/sample-movements/issue
// @body { salesman, items: [{item, variant, quantity, unit?}], purpose?, remarks?, date? }
const createIssue = asyncHandler(async (req, res) => {
  const { salesman, items, purpose, remarks, date } = req.body;

  await loadSalesmanOrThrow(salesman, res);
  await validateVariantsBelongToItems(items, res);

  for (const line of items) {
    const variant = await ItemVariant.findById(line.variant);
    if (variant.stockQty < line.quantity) {
      res.status(400);
      throw new Error(`Insufficient stock to issue this specification (${variant.sizeLabel}): available ${variant.stockQty}, requested ${line.quantity}`);
    }
  }

  const movementNumber = await generateBillNumber(SampleMovement, "SMP", "movementNumber");

  const movement = await withTransaction(async (session) => {
    const [created] = await SampleMovement.create([{
      movementNumber, type: "issue", salesman, items, purpose, remarks,
      date: date ? new Date(date) : new Date(), issuedBy: req.user._id, createdBy: req.user._id,
    }], { session });

    for (const line of items) {
      await applyStockDeltaAndLog(line, "sample_issue", `Sample issue ${movementNumber} to salesman`, req.user._id, -line.quantity, session);
    }

    return created;
  });

  res.status(201).json(movement);
});

// @desc Recipient salesman acknowledges receipt of an issue - separate from, and later than,
//       who authorized/performed the issue (`issuedBy`/`createdBy`). Only the named salesman
//       (or an admin/super_admin override, e.g. if the salesman has no app access) may
//       acknowledge their own issue - no one else's.
// @route PUT /api/salesman/sample-movements/:id/acknowledge
const acknowledgeIssue = asyncHandler(async (req, res) => {
  const movement = await SampleMovement.findById(req.params.id);
  if (!movement || movement.type !== "issue") {
    res.status(404);
    throw new Error("Sample issue not found");
  }

  const isOwnSalesman = req.user.role === "salesman" && String(movement.salesman) === String(req.user._id);
  const isAdminOverride = req.user.role === "admin" || req.user.role === "super_admin";
  if (!isOwnSalesman && !isAdminOverride) {
    res.status(403);
    throw new Error("Only the receiving salesman (or an Admin/Super Admin) can acknowledge this issue");
  }

  if (movement.acknowledgedBy) {
    res.status(400);
    throw new Error("This issue has already been acknowledged");
  }

  movement.acknowledgedBy = req.user._id;
  movement.acknowledgedAt = new Date();
  await movement.save();

  res.json(movement);
});

// Fetches an "issue" movement and everything that has ever drawn down against it (every
// return/transfer whose sourceMovement points to it), for custody-balance netting - see
// utils/sampleCustody.js.
const loadIssueAndDescendants = async (sourceMovementId, res) => {
  const issue = await SampleMovement.findById(sourceMovementId);
  if (!issue || issue.type !== "issue") {
    res.status(400);
    throw new Error("Referenced sample issue not found");
  }
  const related = await SampleMovement.find({ sourceMovement: sourceMovementId });
  return { issue, related };
};

// @desc Record samples coming back from a salesman - unused (goes back into available
//       warehouse stock), or damaged/missing/retained (written off: this codebase has no
//       separate "shrinkage"/"write-off" ledger treatment to apply here, so - per the task's
//       own instruction to flag rather than invent accounting - these are recorded as a
//       zero-stock-effect audit entry only; the quantity already left available stock at
//       issue time and is not added back). Quantity is bounded PER LINE against what this
//       salesman actually currently holds from the referenced issue (see
//       utils/sampleCustody.js) - never more than they were ever issued/transferred, and
//       never double-countable across repeated submissions since each return is its own
//       document netted into the running balance, not a mutation of a shared counter.
// @route POST /api/salesman/sample-movements/return
// @body { sourceMovement, salesman, items: [{item, variant, quantity, condition}], remarks? }
const createReturn = asyncHandler(async (req, res) => {
  const { sourceMovement, salesman, items, remarks } = req.body;

  await loadSalesmanOrThrow(salesman, res);
  await validateVariantsBelongToItems(items, res);
  const { issue, related } = await loadIssueAndDescendants(sourceMovement, res);

  const held = computeHeldQuantities(issue, related, salesman);
  try {
    checkWithinHeldQuantity(held, items);
  } catch (err) {
    res.status(400);
    throw err;
  }

  const movementNumber = await generateBillNumber(SampleMovement, "SMP", "movementNumber");

  const movement = await withTransaction(async (session) => {
    const [created] = await SampleMovement.create([{
      movementNumber, type: "return", salesman, sourceMovement, items, remarks,
      date: new Date(), issuedBy: req.user._id, createdBy: req.user._id,
    }], { session });

    for (const line of items) {
      const type = stockTransactionTypeForReturnCondition(line.condition);
      const delta = stockDeltaForReturnCondition(line.condition, line.quantity);
      const remark = line.condition === "unused"
        ? `Sample return ${movementNumber} - unused, back into stock`
        : `Sample return ${movementNumber} - ${line.condition}, written off (no stock re-entry)`;
      await applyStockDeltaAndLog(line, type, remark, req.user._id, delta, session);
    }

    return created;
  });

  res.status(201).json(movement);
});

// @desc Transfer custody of samples from one salesman to another - never touches warehouse
//       stock (the goods never came back; only who is accountable for them changes), so no
//       StockTransaction is logged - this SampleMovement document is itself the full audit
//       trail of the transfer. Bounded the same way as a return: never more than the sending
//       salesman currently holds from the referenced issue.
// @route POST /api/salesman/sample-movements/transfer
// @body { sourceMovement, salesman, toSalesman, items: [{item, variant, quantity}], remarks? }
const createTransfer = asyncHandler(async (req, res) => {
  const { sourceMovement, salesman, toSalesman, items, remarks } = req.body;

  if (String(salesman) === String(toSalesman)) {
    res.status(400);
    throw new Error("Cannot transfer custody to the same salesman");
  }
  await loadSalesmanOrThrow(salesman, res);
  await loadSalesmanOrThrow(toSalesman, res);
  await validateVariantsBelongToItems(items, res);
  const { issue, related } = await loadIssueAndDescendants(sourceMovement, res);

  const held = computeHeldQuantities(issue, related, salesman);
  try {
    checkWithinHeldQuantity(held, items);
  } catch (err) {
    res.status(400);
    throw err;
  }

  const movementNumber = await generateBillNumber(SampleMovement, "SMP", "movementNumber");
  const movement = await SampleMovement.create({
    movementNumber, type: "transfer", salesman, toSalesman, sourceMovement, items, remarks,
    date: new Date(), issuedBy: req.user._id, createdBy: req.user._id,
  });

  res.status(201).json(movement);
});

// @desc List sample movements - a salesman only ever sees their own (as either the subject
//       salesman or a transfer recipient); every other allowed role can see all, optionally
//       filtered. Supports the Issue History / Returns & Damaged / Pending Handovers frontend
//       screens via `type`/`salesman`/`acknowledged` query filters.
// @route GET /api/salesman/sample-movements
const listMovements = asyncHandler(async (req, res) => {
  const filter = {};
  if (req.user.role === "salesman") {
    filter.$or = [{ salesman: req.user._id }, { toSalesman: req.user._id }];
  } else if (req.query.salesman) {
    filter.salesman = req.query.salesman;
  }
  if (req.query.type) filter.type = req.query.type;
  if (req.query.acknowledged === "false") {
    filter.type = "issue";
    filter.acknowledgedBy = { $exists: false };
  }
  if (req.query.acknowledged === "true") {
    filter.type = "issue";
    filter.acknowledgedBy = { $exists: true };
  }

  const page = Math.max(1, parseInt(req.query.page) || 1);
  const limit = Math.min(100, parseInt(req.query.limit) || 25);

  const [movements, total] = await Promise.all([
    SampleMovement.find(filter)
      .populate("salesman", "name")
      .populate("toSalesman", "name")
      .populate("items.item", "name")
      .populate("items.variant", "sizeLabel")
      .populate("issuedBy", "name")
      .populate("acknowledgedBy", "name")
      .sort({ date: -1, createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit),
    SampleMovement.countDocuments(filter),
  ]);

  res.json({ movements, total, page, pages: Math.ceil(total / limit) });
});

// @desc Live-computed custody balance - every salesman's (or one salesman's) current holding
//       per item+variant, net of every return/transfer, never a stored counter. Walks every
//       "issue" in scope and nets its own descendants independently (an issue to A has its
//       own closed set of returns/transfers; a different issue to A is netted separately,
//       then the two are summed per salesman+item+variant for the final balance shown).
// @route GET /api/salesman/sample-movements/custody-balance?salesman=<id>
const getCustodyBalance = asyncHandler(async (req, res) => {
  let salesmanFilter;
  if (req.user.role === "salesman") {
    salesmanFilter = String(req.user._id);
  } else if (req.query.salesman) {
    salesmanFilter = String(req.query.salesman);
  }

  const issues = await SampleMovement.find({ type: "issue" });
  const relevantIssueIds = salesmanFilter
    ? issues.filter((i) => String(i.salesman) === salesmanFilter).map((i) => i._id)
    : issues.map((i) => i._id);
  // Also pull in issues reachable only via a transfer INTO the filtered salesman (they hold
  // custody from an issue that was never theirs to begin with).
  const allDescendants = await SampleMovement.find({ type: { $in: ["return", "transfer"] } })
    .populate("items.item", "name")
    .populate("items.variant", "sizeLabel");
  if (salesmanFilter) {
    for (const mv of allDescendants) {
      if (mv.type === "transfer" && String(mv.toSalesman) === salesmanFilter && !relevantIssueIds.some((id) => String(id) === String(mv.sourceMovement))) {
        relevantIssueIds.push(mv.sourceMovement);
      }
    }
  }

  const descendantsByIssue = {};
  for (const mv of allDescendants) {
    const key = String(mv.sourceMovement);
    (descendantsByIssue[key] = descendantsByIssue[key] || []).push(mv);
  }

  const subjectSalesmen = salesmanFilter ? [salesmanFilter] : [...new Set(issues.map((i) => String(i.salesman)).concat(allDescendants.map((m) => String(m.toSalesman)).filter(Boolean)))];

  const balance = {}; // `${salesman}:${item}:${variant}` -> { salesman, item, variant, sizeLabel, itemName, quantity }
  for (const issueId of relevantIssueIds) {
    const issue = issues.find((i) => String(i._id) === String(issueId));
    if (!issue) continue;
    const related = descendantsByIssue[String(issueId)] || [];
    for (const salesmanId of subjectSalesmen) {
      const held = computeHeldQuantities(issue, related, salesmanId);
      for (const [key, qty] of Object.entries(held)) {
        if (Math.abs(qty) < 1e-9) continue;
        const [itemId, variantId] = key.split(":");
        const balKey = `${salesmanId}:${key}`;
        if (!balance[balKey]) balance[balKey] = { salesman: salesmanId, item: itemId, variant: variantId === "none" ? null : variantId, quantity: 0 };
        balance[balKey].quantity += qty;
      }
    }
  }

  const rows = Object.values(balance).filter((r) => r.quantity > 1e-9);
  // Enrich with display names without a second DB round trip per row.
  const itemIds = [...new Set(rows.map((r) => r.item))];
  const variantIds = [...new Set(rows.map((r) => r.variant).filter(Boolean))];
  const [itemDocs, variantDocs, salesmanDocs] = await Promise.all([
    Item.find({ _id: { $in: itemIds } }, "name"),
    ItemVariant.find({ _id: { $in: variantIds } }, "sizeLabel"),
    User.find({ _id: { $in: rows.map((r) => r.salesman) } }, "name"),
  ]);
  const itemNameOf = (id) => itemDocs.find((d) => String(d._id) === String(id))?.name;
  const variantLabelOf = (id) => variantDocs.find((d) => String(d._id) === String(id))?.sizeLabel;
  const salesmanNameOf = (id) => salesmanDocs.find((d) => String(d._id) === String(id))?.name;

  res.json(rows.map((r) => ({
    ...r,
    itemName: itemNameOf(r.item),
    sizeLabel: variantLabelOf(r.variant),
    salesmanName: salesmanNameOf(r.salesman),
  })));
});

module.exports = { createIssue, acknowledgeIssue, createReturn, createTransfer, listMovements, getCustodyBalance, listSalesmen, ISSUING_ROLES };
