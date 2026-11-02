// Pure, DB-free custody-balance math for Sample Distribution - kept separate from
// controllers/sampleMovementController.js so it's directly unit-testable
// (tests/sampleCustody.test.js). See models/SampleMovement.js for the document shapes.
//
// Custody is NEVER a stored, independently-mutable counter (a second source of truth that
// can drift from the actual movement history) - it is always computed live by netting every
// movement that traces back to one original "issue", the same architectural choice this
// codebase already makes for Sales Bill outstanding amounts and Dispatch remaining
// quantities. A salesman's current holding from one issue is:
//   + the issue's own items, if this salesman was the one originally issued to
//   - every "return" they made against this issue (ANY condition - unused/damaged/missing/
//     retained all remove it from their custody; only "unused" also puts it back into
//     warehouse stock, handled separately in the controller)
//   - every "transfer" they sent away referencing this issue
//   + every "transfer" they received referencing this issue
// This correctly supports a multi-hop chain (A issued -> A transfers half to B -> B returns
// some of it) because every return/transfer always references the ORIGINAL issue, never a
// prior transfer - see models/SampleMovement.js's `sourceMovement` field comment.
const { lineKey } = require("./quantityBounds");

// @param issue - the original "issue"-type SampleMovement (plain object or Mongoose doc).
// @param relatedMovements - every OTHER SampleMovement with sourceMovement === issue._id
//   (returns and transfers only; order doesn't matter).
// @param salesmanId - whose current holding to compute.
// @returns map of lineKey -> quantity currently held (never negative in correct data, but not
//   clamped here - a negative value indicates a data problem worth surfacing, not hiding).
const computeHeldQuantities = (issue, relatedMovements, salesmanId) => {
  const held = {};
  const add = (line, delta) => {
    const key = lineKey(line);
    held[key] = (held[key] || 0) + delta;
  };

  if (String(issue.salesman) === String(salesmanId)) {
    for (const line of issue.items) add(line, line.quantity);
  }

  for (const mv of relatedMovements || []) {
    for (const line of mv.items) {
      if (mv.type === "return" && String(mv.salesman) === String(salesmanId)) {
        add(line, -line.quantity);
      } else if (mv.type === "transfer") {
        if (String(mv.salesman) === String(salesmanId)) add(line, -line.quantity);
        if (String(mv.toSalesman) === String(salesmanId)) add(line, line.quantity);
      }
    }
  }
  return held;
};

// Guards a new return/transfer request against what this salesman actually currently holds
// from this one source issue - per line (item+variant), never merged across sizes.
// @throws Error on the first line that would take out more than is currently held.
const checkWithinHeldQuantity = (heldMap, requestItems) => {
  for (const line of requestItems || []) {
    const key = lineKey(line);
    const held = heldMap[key] || 0;
    if (line.quantity > held + 1e-9) {
      throw new Error(`Cannot process ${line.quantity} of this item/specification: this salesman currently holds only ${held} in custody from the referenced issue`);
    }
  }
};

// Only an "unused" return physically comes back into sellable warehouse stock - damaged/
// missing/retained all leave it written off (the quantity already left available stock at
// issue time; see models/StockTransaction.js's comment on the three sample_* types for why
// there's no separate shrinkage/write-off ledger to post this to in this codebase). Pulled
// out as its own tiny pure function so this condition-branching is unit-tested directly
// rather than only indirectly via a live database call in the controller.
const stockDeltaForReturnCondition = (condition, quantity) => (condition === "unused" ? quantity : 0);
const stockTransactionTypeForReturnCondition = (condition) => (condition === "unused" ? "sample_return" : "sample_written_off");

module.exports = {
  computeHeldQuantities, checkWithinHeldQuantity,
  stockDeltaForReturnCondition, stockTransactionTypeForReturnCondition,
};
