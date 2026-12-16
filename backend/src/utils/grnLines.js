// Pure line-matching logic for billing a Purchase Bill against a Goods Receipt Note - kept
// DB-free so it's directly unit-testable (tests/grnLines.test.js). See
// controllers/purchaseBillController.createPurchaseBill's `fromGRN` branch.
//
// Deliberately self-contained rather than sharing code with utils/creditDebitNoteLines.js
// (same shape, different document) - an earlier attempt this session to make two such
// matchers delegate to one shared implementation via message-translation turned out fragile
// and was reverted; each small matcher staying independent is the safer, lower-risk choice,
// even at the cost of a little duplication. Quantity-bounding itself (how much of a GRN line
// is still unbilled) is NOT duplicated here - that's utils/quantityBounds.checkQuantityBound,
// reused as-is.

const idStr = (v) => (v == null ? null : String(v._id ?? v));

// Resolves which EXACT GRN line (and therefore which variant) a Purchase Bill request line
// refers to. Never guesses by item id alone once the GRN has more than one line for that item:
//   - If the client named a variant, it must match one of the GRN's own lines for that item.
//   - With no variant named, this is only safe when the GRN has EXACTLY ONE line for that item
//     - otherwise it throws, asking the client to say which size.
// @throws Error (plain, user-facing message) if the item was never on the GRN, if an explicit
//   variant doesn't match, or if the size is ambiguous.
const resolveLineVariantFromGRN = (line, grnItems) => {
  const grnLinesForItem = (grnItems || []).filter((l) => idStr(l.item) === idStr(line.item));
  if (grnLinesForItem.length === 0) {
    throw new Error("One of the billed items was never received on the referenced GRN");
  }
  if (line.variant) {
    const match = grnLinesForItem.find((l) => idStr(l.variant) === idStr(line.variant));
    if (!match) {
      throw new Error("The specified specification does not match this item on the referenced GRN");
    }
    return match.variant;
  }
  if (grnLinesForItem.length === 1) {
    return grnLinesForItem[0].variant;
  }
  throw new Error("This GRN has more than one size of the same item - specify which \"variant\" is being billed");
};

module.exports = { resolveLineVariantFromGRN };
