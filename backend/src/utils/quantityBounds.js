// Generic "never allow more to be drawn down than a source document actually has left, PER
// LINE (item+variant), never merged across every size of an item" guard - the same real bug
// (merging by item id alone) was found and fixed independently in Dispatch
// (utils/dispatchQuantities.js), Work Order (utils/workOrderProduction.js), and Credit/Debit
// Notes (utils/creditDebitNoteLines.js, which now re-exports this). Reused as-is for Sample
// Issue returns/transfers (controllers/sampleMovementController.js) - "how much of this
// Sample Issue's line is still returnable/transferable" is structurally the identical problem
// as "how much of this Sales Bill's line is still returnable" via a Credit Note.
const idStr = (v) => (v == null ? null : String(v._id ?? v));
const lineKey = (l) => `${idStr(l.item)}:${idStr(l.variant) || "none"}`;

// @param sourceItems - the original document's own line items (what's available to draw down
//   - a Sales Bill's `items`, a Sample Issue's `items`, or a GRN's `items`).
// @param priorConsumptions - array of arrays of already-applied lines (e.g. every prior
//   Credit Note's `items`, every prior Sample Return/Transfer's `items`, or every prior
//   Purchase Bill's `items` billed against a GRN) - each inner array is one prior document's
//   lines.
// @returns { availableByLine, remainingByLine } - both keyed by lineKey. Used directly by
//   callers that need to SHOW the remaining amount (e.g. grnController.getGRNById listing how
//   much of each GRN line is still unbilled), not just reject an over-request.
const computeAvailability = (sourceItems, priorConsumptions) => {
  const alreadyConsumed = {};
  for (const prior of priorConsumptions || []) {
    for (const line of prior) {
      const key = lineKey(line);
      alreadyConsumed[key] = (alreadyConsumed[key] || 0) + line.quantity;
    }
  }

  const availableByLine = {};
  for (const line of sourceItems || []) {
    const key = lineKey(line);
    availableByLine[key] = (availableByLine[key] || 0) + line.quantity;
  }

  const remainingByLine = {};
  for (const key of Object.keys(availableByLine)) {
    remainingByLine[key] = availableByLine[key] - (alreadyConsumed[key] || 0);
  }

  return { availableByLine, remainingByLine };
};

// @param requestItems - the new lines being requested now, each already carrying a resolved
//   `variant` (never match by item id alone once there's more than one line for that item).
// @throws Error on the first line that would draw down more than remains.
const checkQuantityBound = (sourceItems, priorConsumptions, requestItems) => {
  const { availableByLine, remainingByLine } = computeAvailability(sourceItems, priorConsumptions);

  for (const line of requestItems || []) {
    const key = lineKey(line);
    const available = availableByLine[key];
    if (available === undefined) {
      throw new Error("One of the requested items/specifications was never on the source document");
    }
    const remaining = remainingByLine[key];
    if (line.quantity > remaining + 1e-9) {
      throw new Error(`Cannot process ${line.quantity} of this item: only ${remaining} of the ${available} original is still available (${available - remaining} already used against this document)`);
    }
  }
};

module.exports = { lineKey, checkQuantityBound, computeAvailability };
