// Generic "is this master record still referenced anywhere" check, used before a hard delete
// on Ledger/Item/HsnSac/AccountGroup so deleting one can never silently orphan every document
// that already points to it. `model` only ever needs a `.countDocuments`, so this is testable
// with a plain fake object - no real database required.
//
// @param checks: [{ model, query, label }] - `query` is a complete Mongo filter built by the
//                caller (shape varies per field - a direct ref is `{ field: id }`, an embedded
//                array field is `{ "items.field": id }`).
// @returns blocking reasons, e.g. ["3 Sales Bill(s)", "1 Voucher(s)"] - empty if none.
const findReferenceBlockers = async (checks) => {
  const blockers = [];
  for (const { model, query, label } of checks) {
    const count = await model.countDocuments(query);
    if (count > 0) blockers.push(`${count} ${label}`);
  }
  return blockers;
};

// @returns the standard block message, or null if `blockers` is empty (safe to delete).
const buildDeleteBlockMessage = (entityLabel, blockers) => {
  if (blockers.length === 0) return null;
  return `Cannot delete this ${entityLabel} - it is still referenced by ${blockers.join(", ")}.`;
};

module.exports = { findReferenceBlockers, buildDeleteBlockMessage };
