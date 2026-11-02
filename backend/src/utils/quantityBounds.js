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
//   - a Sales Bill's `items`, or a Sample Issue's `items`).
// @param priorConsumptions - array of arrays of already-applied lines (e.g. every prior
//   Credit Note's `items`, or every prior Sample Return/Transfer's `items`) - each inner
//   array is one prior document's lines.
// @param requestItems - the new lines being requested now, each already carrying a resolved
//   `variant` (never match by item id alone once there's more than one line for that item).
// @throws Error on the first line that would draw down more than remains.
const checkQuantityBound = (sourceItems, priorConsumptions, requestItems) => {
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

  for (const line of requestItems || []) {
    const key = lineKey(line);
    const available = availableByLine[key];
    if (available === undefined) {
      throw new Error("One of the requested items/specifications was never on the source document");
    }
    const consumedSoFar = alreadyConsumed[key] || 0;
    const remaining = available - consumedSoFar;
    if (line.quantity > remaining + 1e-9) {
      throw new Error(`Cannot process ${line.quantity} of this item: only ${remaining} of the ${available} original is still available (${consumedSoFar} already used against this document)`);
    }
  }
};

module.exports = { lineKey, checkQuantityBound };
